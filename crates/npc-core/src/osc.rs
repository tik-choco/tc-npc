//! VRChat chatbox OSC output. Fire-and-forget UDP, matching the original Go
//! `notifier.SendVRCChatbox` behavior.
//!
//! Lives in npc-core because more than one module writes to the chatbox:
//! npc-speech (heard speech / spoken replies, `config.vrc.chatbox`) and
//! npc-translate (subtitles, `config.translation.chatbox`).
//!
//! # AI transparency label
//!
//! Other people in the same VRChat instance cannot tell from the chatbox (or
//! from a synthesized voice) that an AI produced the line. Everything the AI
//! generates therefore goes through [`send_chatbox_labeled`], which puts a
//! short label (default `🤖 AI`) at the front. The label is always kept: when
//! the line is too long it is the *body* that gets truncated. The wording is
//! configurable (`vrc.ai_label`, `vrc.translation_label`) but a blank value
//! falls back to the default, so there is deliberately no way to send AI text
//! unlabeled.
//!
//! The kinds of line are treated differently:
//! - **AI speaking for itself** (spoken replies, announcements, translations
//!   of the NPC's own replies): labeled with `ai_label`.
//! - **Machine translation of the user's own words**: the content is the
//!   person's statement, but the wording is model-generated, so it is labeled
//!   too, with the narrower `translation_label` so nobody reads it as an AI
//!   character talking.
//! - **Heard speech** (STT transcript of what a human said) is the human's own
//!   text and keeps using plain [`send_chatbox`].

use std::net::UdpSocket;

use rosc::{OscMessage, OscPacket, OscType};

/// VRChat's chatbox input text limit.
const CHATBOX_MAX_CHARS: usize = 144;

/// Default label for lines the AI speaks for itself.
pub const DEFAULT_AI_LABEL: &str = "🤖 AI";

/// Default label for machine translations of the user's own words.
pub const DEFAULT_TRANSLATION_LABEL: &str = "🤖 AI translation";

/// Longest label we honour, so a custom wording can't crowd the body out of
/// the 144-char chatbox.
const MAX_LABEL_CHARS: usize = 32;

/// The label that is actually used: `label` trimmed and capped at
/// [`MAX_LABEL_CHARS`], or `default` when it is blank. Blank never means
/// "no label".
pub fn effective_label(label: &str, default: &str) -> String {
    let label = label.trim();
    if label.is_empty() {
        default.to_string()
    } else {
        truncate_chars(label, MAX_LABEL_CHARS)
    }
}

/// `label` followed by `text`, at most 144 chars in total. The label always
/// survives; the body is truncated to what is left. A blank body yields just
/// the label.
pub fn compose_labeled(label: &str, default_label: &str, text: &str) -> String {
    let label = effective_label(label, default_label);
    let text = text.trim();
    if text.is_empty() {
        return label;
    }
    // VRChat counts UTF-16 units, so an emoji in the label costs 2. Count the
    // label that way (conservative) and the body by chars as `send_chatbox`
    // already does.
    let label_cost = label.encode_utf16().count() + 1; // + separator
    let budget = CHATBOX_MAX_CHARS.saturating_sub(label_cost);
    // `label` is capped at 32 chars (64 UTF-16 units), so budget is never 0.
    let separator = if text.contains('\n') { '\n' } else { ' ' };
    format!("{label}{separator}{}", truncate_chars(text, budget))
}

/// Send an AI-generated line: [`compose_labeled`] then [`send_chatbox`].
pub fn send_chatbox_labeled(osc_address: &str, label: &str, default_label: &str, text: &str) {
    send_chatbox(osc_address, &compose_labeled(label, default_label, text));
}

/// Send `text` to the VRChat chatbox at `osc_address` (e.g.
/// `"127.0.0.1:9000"`), truncated to 144 chars. `/chatbox/input` args are
/// `[text, true, false]` (immediately send, no keyboard notification sound).
/// Best-effort: logs and returns on any failure.
pub fn send_chatbox(osc_address: &str, text: &str) {
    let text = truncate_chars(text, CHATBOX_MAX_CHARS);
    let packet = OscPacket::Message(OscMessage {
        addr: "/chatbox/input".to_string(),
        args: vec![OscType::String(text), OscType::Bool(true), OscType::Bool(false)],
    });

    let bytes = match rosc::encoder::encode(&packet) {
        Ok(b) => b,
        Err(err) => {
            tracing::warn!(error = ?err, "osc: failed to encode vrc chatbox message");
            return;
        }
    };

    let socket = match UdpSocket::bind("0.0.0.0:0") {
        Ok(s) => s,
        Err(err) => {
            tracing::warn!(error = %err, "osc: failed to bind socket");
            return;
        }
    };

    if let Err(err) = socket.send_to(&bytes, osc_address) {
        tracing::warn!(error = %err, target = %osc_address, "osc: failed to send vrc chatbox message");
    }
}

fn truncate_chars(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        s.chars().take(max).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn truncates_to_char_count_not_byte_count() {
        let s = "あ".repeat(200);
        let t = truncate_chars(&s, CHATBOX_MAX_CHARS);
        assert_eq!(t.chars().count(), CHATBOX_MAX_CHARS);
    }

    #[test]
    fn label_is_prepended() {
        let t = compose_labeled("🤖 AI", DEFAULT_AI_LABEL, "こんにちは");
        assert_eq!(t, "🤖 AI こんにちは");
    }

    #[test]
    fn multiline_body_starts_on_its_own_line() {
        let t = compose_labeled("🤖 AI", DEFAULT_AI_LABEL, "原文\n訳文");
        assert_eq!(t, "🤖 AI\n原文\n訳文");
    }

    #[test]
    fn long_body_is_cut_but_label_stays_within_limit() {
        let body = "あ".repeat(500);
        let t = compose_labeled("🤖 AI", DEFAULT_AI_LABEL, &body);
        assert!(t.starts_with("🤖 AI "));
        assert!(t.encode_utf16().count() <= CHATBOX_MAX_CHARS);
        assert!(t.chars().count() <= CHATBOX_MAX_CHARS);
        // The body keeps as much as fits.
        assert!(t.ends_with('あ'));
    }

    #[test]
    fn blank_label_falls_back_to_default() {
        assert_eq!(compose_labeled("", DEFAULT_AI_LABEL, "hi"), "🤖 AI hi");
        assert_eq!(compose_labeled("   ", DEFAULT_AI_LABEL, "hi"), "🤖 AI hi");
        assert_eq!(effective_label("", DEFAULT_TRANSLATION_LABEL), DEFAULT_TRANSLATION_LABEL);
    }

    #[test]
    fn oversized_custom_label_is_capped_and_body_still_fits() {
        let label = "X".repeat(300);
        let body = "い".repeat(500);
        let t = compose_labeled(&label, DEFAULT_AI_LABEL, &body);
        assert!(t.starts_with(&"X".repeat(MAX_LABEL_CHARS)));
        assert!(t.encode_utf16().count() <= CHATBOX_MAX_CHARS);
        assert!(t.contains('い'));
    }

    #[test]
    fn empty_body_sends_only_the_label() {
        assert_eq!(compose_labeled("🤖 AI", DEFAULT_AI_LABEL, "  "), "🤖 AI");
    }
}
