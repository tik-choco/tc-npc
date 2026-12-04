//! In-process publish/subscribe bus replacing the Redis pub/sub layer used by
//! the original Go agent-* services. The JSON envelope shape (`{"type":
//! ..., "payload": ...}`) and the topic/type string constants are kept
//! identical to the Go originals (see agent-common/pkg/bus) so that ported
//! logic and documentation stay recognizable.

use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tokio::sync::broadcast;
use tokio_util::sync::CancellationToken;

/// Default capacity of the underlying broadcast channel.
const CHANNEL_CAPACITY: usize = 256;

/// The envelope every module publishes/subscribes with:
/// `{"type": "...", "payload": ...}`.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Envelope {
    pub r#type: String,
    pub payload: serde_json::Value,
}

/// A message as delivered to subscribers, tagged with the topic it was
/// published on (subscribers receive every topic and filter as needed).
#[derive(Clone, Debug)]
pub struct BusMessage {
    pub topic: String,
    pub env: Envelope,
    /// Captured at publication, even if the receiving module is behind.
    pub reply_token: CancellationToken,
}

/// In-process broadcast bus. Cheaply cloneable; all clones share the same
/// underlying channel.
#[derive(Clone)]
pub struct Bus {
    tx: broadcast::Sender<BusMessage>,
    reply_token: Arc<Mutex<CancellationToken>>,
}

impl Bus {
    pub fn new() -> Self {
        let (tx, _rx) = broadcast::channel(CHANNEL_CAPACITY);
        Self { tx, reply_token: Arc::default() }
    }

    /// Publish `payload` (any `Serialize`) as `msg_type` on `topic`. Errors
    /// serializing the payload are logged and swallowed, matching the
    /// fire-and-forget semantics of the Go bus client's `Publish`.
    pub fn publish(&self, topic: &str, msg_type: &str, payload: impl Serialize) {
        self.publish_inner(topic, msg_type, payload, None);
    }

    /// Publish a reply only if its input has not been interrupted. The check
    /// and send share the same lock as stop/suspend publication.
    pub fn publish_reply(
        &self,
        reply_token: &CancellationToken,
        topic: &str,
        msg_type: &str,
        payload: impl Serialize,
    ) -> bool {
        self.publish_inner(topic, msg_type, payload, Some(reply_token))
    }

    fn publish_inner(
        &self,
        topic: &str,
        msg_type: &str,
        payload: impl Serialize,
        reply_token: Option<&CancellationToken>,
    ) -> bool {
        let value = match serde_json::to_value(payload) {
            Ok(v) => v,
            Err(err) => {
                tracing::warn!(topic, msg_type, error = %err, "bus: failed to serialize payload");
                return false;
            }
        };
        let mut current = self.reply_token.lock().unwrap();
        if reply_token.is_some_and(CancellationToken::is_cancelled) {
            return false;
        }
        if cancels_replies(topic, msg_type, &value) {
            std::mem::take(&mut *current).cancel();
        }
        let msg = BusMessage {
            topic: topic.to_string(),
            env: Envelope {
                r#type: msg_type.to_string(),
                payload: value,
            },
            reply_token: current.clone(),
        };
        // A send error just means there are currently no subscribers; that's
        // fine for a fire-and-forget bus.
        let _ = self.tx.send(msg);
        true
    }

    pub fn cancel_replies(&self) {
        std::mem::take(&mut *self.reply_token.lock().unwrap()).cancel();
    }

    /// Capture the token for a model request started without a bus input.
    pub fn reply_token(&self) -> CancellationToken {
        self.reply_token.lock().unwrap().clone()
    }

    pub fn subscribe(&self) -> broadcast::Receiver<BusMessage> {
        self.tx.subscribe()
    }
}

fn cancels_replies(topic: &str, msg_type: &str, payload: &serde_json::Value) -> bool {
    match (topic, msg_type) {
        (topic::INTERRUPT, msg::SUSPEND | msg::INTERRUPT | msg::VOICE_STOP) => true,
        (topic::ACTION, msg::COMMAND) => payload["text"]
            .as_str()
            .and_then(|text| text.split_whitespace().next())
            .is_some_and(|command| command.eq_ignore_ascii_case("stop")),
        _ => false,
    }
}

impl Default for Bus {
    fn default() -> Self {
        Self::new()
    }
}

/// Canonical channel names shared across the former agent-* services.
pub mod topic {
    pub const CHAT: &str = "agent:chat";
    pub const MEM: &str = "agent:mem";
    pub const SENSE: &str = "agent:sense";
    pub const INTERRUPT: &str = "agent:interrupt";
    pub const ACTION: &str = "agent:action";
    /// Internal-only (no Go equivalent): carries [`super::msg::CONFIG_UPDATED`]
    /// after `PUT /api/config` persists a new config, so modules that can
    /// hot-reload (scheduler, action map data) pick it up without a restart.
    /// Payload is the complete new `Config` serialized to JSON, unredacted —
    /// this topic must never be forwarded to WS clients.
    pub const CONFIG: &str = "npc:config";
    /// Used by other modules (npc-talk, npc-action, npc-vision, npc-speech,
    /// npc-translate, ...) to push UI-only updates that don't fit the
    /// existing `agent:*` topics (e.g. avatar position, current TTS
    /// playback line, a raw action log line, the affect/drive snapshot).
    /// Consumed only by npc-server's `bus_forward`, which forwards
    /// recognized envelopes on to connected WS clients.
    pub const UI: &str = "npc:ui";
}

/// Canonical envelope `type` values carried inside [`Envelope::r#type`].
pub mod msg {
    pub const CHAT_RESPONSE: &str = "chat_response";
    /// npc-talk answered a turn by *not* speaking (see
    /// `npc_talk::style::is_silence`): the conversation is over, or the
    /// utterance wasn't for the NPC. Published on
    /// [`super::topic::CHAT`] instead of [`CHAT_RESPONSE`], so nothing is
    /// spoken and no bubble is drawn — payload `{"reason": "...", "input":
    /// "..."}`. npc-server forwards it so the web UI can drop its typing
    /// indicator and show that the turn was deliberately left unanswered.
    pub const CHAT_SILENT: &str = "chat_silent";
    /// A chat turn failed outright — the LLM call errored, a tool call blew
    /// up — so neither [`CHAT_RESPONSE`] nor [`CHAT_SILENT`] is coming.
    /// Published on [`super::topic::CHAT`] with payload `{"request_id":
    /// "...", "message": "..."}`.
    ///
    /// It exists for the *requester*, not for the transcript: npc-server
    /// turns it into a `response` frame with `status: "error"` so a client
    /// that sent an `input` is released instead of waiting forever on a
    /// reply that will never arrive. Published only when the turn actually
    /// had a requester — a failed self-initiated turn has nobody to tell.
    pub const CHAT_ERROR: &str = "chat_error";
    pub const CHAT_LOG: &str = "chat_log";
    pub const SHORT_TERM_MEMORY: &str = "short_term_memory";
    pub const LONG_TERM_MEMORY: &str = "long_term_memory";
    pub const SPEECH: &str = "speech";
    pub const VISION: &str = "vision";
    pub const ACTION: &str = "action";
    pub const COMMAND: &str = "command";
    pub const TTS: &str = "tts";
    pub const SUSPEND: &str = "suspend";
    pub const RESUME: &str = "resume";
    /// Cut the turn that is in flight right now. Published on
    /// [`super::topic::INTERRUPT`] by npc-server when the web UI's 割り込み
    /// button is pressed, and by npc-speech when the mic hears the user
    /// talking over a playing reply (barge-in). Unlike [`SUSPEND`] it carries
    /// no notion of staying off — it is a one-shot "stop what you're doing".
    pub const INTERRUPT: &str = "interrupt";
    /// Turn the cascade voice loop (mic -> VAD/STT -> talk -> TTS) back on.
    /// Published on [`super::topic::INTERRUPT`] by npc-server when the web
    /// UI's voice toggle is switched on. Distinct from [`RESUME`], which only
    /// un-pauses TTS playback and auto-expires after a timeout: the voice
    /// gate is an explicit operator switch that also controls whether the mic
    /// is listened to at all, and it stays where it's put.
    pub const VOICE_START: &str = "voice_start";
    /// Turn the cascade voice loop off — the mic stops feeding the VAD/STT
    /// pipeline and `chat_response` replies stop being spoken. See
    /// [`VOICE_START`].
    pub const VOICE_STOP: &str = "voice_stop";
    /// See [`super::topic::CONFIG`].
    pub const CONFIG_UPDATED: &str = "config_updated";
    /// Published on [`super::topic::UI`] by npc-talk after every
    /// `AffectState::update`, carrying an `AffectSnapshot` (see
    /// `npc_talk::affect`) so the web UI can render the NPC's internal drive
    /// state in real time.
    pub const AFFECT_STATE: &str = "affect_state";
    /// npc-vision が捉えた人物の観察。`topic::SENSE` に publish され、
    /// npc-memory が人物レコードへマージする。
    pub const PERSON_SEEN: &str = "person_seen";
    /// npc-memory が想起した人物プロフィール。`topic::MEM` に publish され、
    /// npc-talk が `{{person_memory}}` として差し込む。
    pub const PERSON_MEMORY: &str = "person_memory";
    /// 人物レコードの新規作成/更新。`topic::UI` に publish され、
    /// npc-server が WS の `person` フレームとして転送する。
    pub const PERSON_UPDATED: &str = "person_updated";
    /// 人物レコードの削除。`topic::UI`。payload は `{"id": "..."}`。
    pub const PERSON_DELETED: &str = "person_deleted";
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn publish_subscribe_roundtrip() {
        let bus = Bus::new();
        let mut rx = bus.subscribe();
        bus.publish(topic::CHAT, msg::CHAT_RESPONSE, serde_json::json!({"text": "hi"}));
        let received = rx.recv().await.unwrap();
        assert_eq!(received.topic, topic::CHAT);
        assert_eq!(received.env.r#type, msg::CHAT_RESPONSE);
        assert_eq!(received.env.payload["text"], "hi");
    }

    #[test]
    fn stop_invalidates_even_unread_inputs() {
        let bus = Bus::new();
        let mut rx = bus.subscribe();
        bus.publish(topic::SENSE, msg::SPEECH, "old");
        bus.publish(topic::ACTION, msg::COMMAND, serde_json::json!({ "text": " STOP " }));
        bus.publish(topic::SENSE, msg::SPEECH, "new");

        let old = rx.try_recv().unwrap();
        rx.try_recv().unwrap(); // stop command
        let new = rx.try_recv().unwrap();
        assert!(!bus.publish_reply(&old.reply_token, topic::CHAT, msg::CHAT_RESPONSE, "stale"));
        assert!(bus.publish_reply(&new.reply_token, topic::CHAT, msg::CHAT_RESPONSE, "current"));
        assert_eq!(rx.try_recv().unwrap().env.payload, "current");
    }
}
