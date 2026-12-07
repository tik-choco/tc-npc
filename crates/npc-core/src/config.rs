//! Application configuration: a single JSON document (`~/.tc-npc/config.json`
//! by default, overridable with `--config <path>`) with sections mirroring
//! the config each Go agent-* service used to load independently. `.env`
//! (via `dotenvy`) is loaded first, then a small set of environment
//! variables can override the corresponding JSON fields — this matches how
//! the OpenAI-style API key was historically kept out of the checked-in
//! config file.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Top-level configuration document.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Config {
    /// Language every LLM-facing module is told to answer in: `auto`, `ja`,
    /// `en`, or `zh`. `auto` (also empty / anything unrecognized) injects
    /// nothing, leaving each prompt's own wording in charge — that's the
    /// pre-existing behavior, so an old config.json keeps working unchanged.
    /// See [`language_instruction`].
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default)]
    pub api: ApiConfig,
    #[serde(default)]
    pub tts: TtsConfig,
    #[serde(default)]
    pub stt: SttConfig,
    #[serde(default)]
    pub talk: TalkConfig,
    #[serde(default)]
    pub memory: MemoryConfig,
    #[serde(default)]
    pub vision: VisionConfig,
    #[serde(default)]
    pub speech: SpeechConfig,
    #[serde(default)]
    pub action: ActionConfig,
    #[serde(default)]
    pub vrc: VrcConfig,
    #[serde(default)]
    pub scheduler: SchedulerConfig,
    /// Which [`crate::schedule_profile::ScheduleProfile`] is currently
    /// loaded into `scheduler` — a display/UI pointer only.
    #[serde(default)]
    pub schedule_profile: ScheduleProfileState,
    #[serde(default)]
    pub translation: TranslationConfig,
    #[serde(default)]
    pub server: ServerConfig,
    #[serde(default)]
    pub character: CharacterConfig,
    #[serde(default)]
    pub mist: MistConfig,
    /// HTTP and Room connections. Room requests use mistl's local AI serve API.
    #[serde(default)]
    pub providers: Vec<ProviderConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_ref: Option<ModelRef>,
    /// Deserialize-only fields consumed by the load migration.
    #[serde(default, skip_serializing)]
    pub presets: Vec<PresetConfig>,
    #[serde(default, skip_serializing)]
    pub default_preset_id: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ModelRef {
    pub provider_id: String,
    pub model: String,
}

/// An HTTP endpoint or Room, with an optional discovery cache.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct ProviderConfig {
    pub id: String,
    pub label: String,
    pub base_url: String,
    /// SECRET: never log or serialize unredacted to the web UI.
    pub api_key: String,
    pub enabled: bool,
    pub models: Vec<String>,
    pub models_fetched_at: Option<String>,
    pub provide: bool,
    pub shared: Vec<ModelRef>,
}

impl Default for ProviderConfig {
    fn default() -> Self {
        Self {
            id: String::new(),
            label: String::new(),
            base_url: String::new(),
            api_key: String::new(),
            enabled: true,
            models: Vec::new(),
            models_fetched_at: None,
            provide: false,
            shared: Vec::new(),
        }
    }
}

impl ProviderConfig {
    pub fn room(&self) -> Option<&str> {
        self.base_url
            .strip_prefix("mist-network://")
            .filter(|r| !r.trim().is_empty())
    }
}

/// Legacy presets are read only for migration, never used at runtime.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct PresetConfig {
    pub id: String,
    pub label: String,
    pub provider_id: String,
    pub model: String,
    pub reasoning_effort: String,
}

// ---------------------------------------------------------------------
// language
// ---------------------------------------------------------------------

fn default_language() -> String {
    "auto".to_string()
}

/// The one-line instruction appended to (or pushed alongside) every LLM
/// system prompt so replies come back in [`Config::language`].
///
/// `None` for `auto` — and for the empty string `Config::default()` leaves
/// behind, plus any unrecognized value — so an unset or hand-broken language
/// degrades to "prompt decides", never to a hard error.
///
/// Written in English on purpose: instruction-following on a "reply in X"
/// directive is more reliable in English across the small local models this
/// app targets, and the target language is named in both English and its own
/// script so the model can't mistake which one is meant.
pub fn language_instruction(language: &str) -> Option<&'static str> {
    match language.trim().to_ascii_lowercase().as_str() {
        "ja" => Some("Always write your reply in Japanese (日本語)."),
        "en" => Some("Always write your reply in English."),
        "zh" => Some("Always write your reply in Simplified Chinese (简体中文)."),
        _ => None,
    }
}

/// `prompt` with [`language_instruction`] appended on its own line. Used by
/// the modules whose prompt is a single string (vision, memory, action);
/// npc-talk pushes the instruction as a separate system message instead.
pub fn with_language_instruction(prompt: &str, language: &str) -> String {
    match language_instruction(language) {
        Some(instruction) if !prompt.trim().is_empty() => format!("{prompt}\n\n{instruction}"),
        Some(instruction) => instruction.to_string(),
        None => prompt.to_string(),
    }
}

// ---------------------------------------------------------------------
// api
// ---------------------------------------------------------------------

fn default_api_base_url() -> String {
    "http://localhost:11434/v1".to_string()
}
fn default_reasoning_effort() -> String {
    "none".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApiConfig {
    #[serde(default = "default_api_base_url")]
    pub base_url: String,
    /// SECRET: never log or serialize unredacted to the web UI.
    #[serde(default)]
    pub api_key: String,
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub embedding_model: String,
    /// `none` | `minimal` | `low` | `medium` | `high` | `xhigh`, sent on
    /// every chat request — `none` is an explicit value, not "omit the
    /// parameter" (tc-docs/drafts/llm-settings-common-v1.md §2.3). An empty
    /// string is treated as `none` by
    /// `npc_llm::LlmClient::with_reasoning_effort`.
    ///
    /// The value is passed through to the endpoint verbatim and never
    /// validated here, so this list documents what the UI offers rather than
    /// what the type permits: an endpoint with its own extra level works
    /// without a code change, and one that rejects a level answers for
    /// itself.
    #[serde(default = "default_reasoning_effort")]
    pub reasoning_effort: String,
}

impl Default for ApiConfig {
    fn default() -> Self {
        Self {
            base_url: default_api_base_url(),
            api_key: String::new(),
            model: String::new(),
            embedding_model: String::new(),
            reasoning_effort: default_reasoning_effort(),
        }
    }
}

// ---------------------------------------------------------------------
// tts
// ---------------------------------------------------------------------

fn default_tts_voice() -> String {
    "alloy".to_string()
}
fn default_speed() -> f32 {
    1.0
}
fn default_tts_max_len() -> u32 {
    200
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TtsConfig {
    #[serde(default)]
    pub enabled: bool,
    /// Empty falls back to `api.base_url`.
    #[serde(default)]
    pub base_url: String,
    /// Empty falls back to `api.api_key`. SECRET.
    #[serde(default)]
    pub api_key: String,
    #[serde(default)]
    pub model: String,
    #[serde(default = "default_tts_voice")]
    pub voice: String,
    #[serde(default = "default_speed")]
    pub speed: f32,
    #[serde(default = "default_tts_max_len")]
    pub max_len: u32,
    /// Speak a short "this is an AI voice" notice before the first spoken
    /// line, and again after a long silence, so people who only hear the
    /// voice can tell it is an AI. Skipped while `vrc.chatbox` is on, because
    /// every chatbox line already carries the AI label. Turn it off only when
    /// listeners can already tell it is an AI (you use it alone, or the
    /// avatar's name or look says so).
    #[serde(default = "default_true")]
    pub ai_notice: bool,
    /// Unset inherits default_ref. Invalid assignments are preserved.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model_ref: Option<ModelRef>,
    #[serde(default, skip_serializing)]
    pub preset_id: String,
}

impl Default for TtsConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            base_url: String::new(),
            api_key: String::new(),
            model: String::new(),
            voice: default_tts_voice(),
            speed: default_speed(),
            max_len: default_tts_max_len(),
            ai_notice: true,
            model_ref: None,
            preset_id: String::new(),
        }
    }
}

// ---------------------------------------------------------------------
// stt
// ---------------------------------------------------------------------

fn default_stt_model() -> String {
    String::new()
}
fn default_silence_duration() -> f32 {
    1.5
}
fn default_input_threshold() -> f32 {
    0.01
}
/// While TTS is playing, the mic has to clear `input_threshold` times this
/// factor to count as the user talking over the agent. Above 1.0 on purpose:
/// with an open mic and speakers the mic hears the agent's own voice, and a
/// factor of 1.0 would make every reply interrupt itself.
fn default_barge_in_factor() -> f32 {
    2.5
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SttConfig {
    #[serde(default)]
    pub enabled: bool,
    /// Empty falls back to `api.base_url`.
    #[serde(default)]
    pub base_url: String,
    /// Empty falls back to `api.api_key`. SECRET.
    #[serde(default)]
    pub api_key: String,
    #[serde(default = "default_stt_model")]
    pub model: String,
    #[serde(default = "default_silence_duration")]
    pub silence_duration: f32,
    #[serde(default = "default_input_threshold")]
    pub input_threshold: f32,
    /// Let the user talk over a playing TTS reply: the mic stays live during
    /// playback and crossing [`SttConfig::barge_in_factor`] × `input_threshold`
    /// stops the clip so the interruption is heard (ports agent-speech's
    /// `streamVolume` barge-in). Off restores the previous behaviour, where
    /// the mic is muted for the whole clip.
    #[serde(default = "default_true")]
    pub barge_in: bool,
    /// Multiplier on `input_threshold` that mic level must exceed *while TTS
    /// is playing* to trigger barge-in. See [`default_barge_in_factor`].
    #[serde(default = "default_barge_in_factor")]
    pub barge_in_factor: f32,
    /// Unset inherits default_ref. Invalid assignments are preserved.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model_ref: Option<ModelRef>,
    #[serde(default, skip_serializing)]
    pub preset_id: String,
}

impl Default for SttConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            base_url: String::new(),
            api_key: String::new(),
            model: default_stt_model(),
            silence_duration: default_silence_duration(),
            input_threshold: default_input_threshold(),
            barge_in: true,
            barge_in_factor: default_barge_in_factor(),
            model_ref: None,
            preset_id: String::new(),
        }
    }
}

// ---------------------------------------------------------------------
// talk
// ---------------------------------------------------------------------

fn default_true() -> bool {
    true
}
fn default_history_size() -> u32 {
    20
}

/// A named prompt template. Content may reference `{{session_meta}}`,
/// `{{short_term_memory}}`, `{{long_term_memory}}`, `{{person_memory}}`, and
/// `{{persona}}` placeholders, filled in by npc-talk at request time.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PromptEntry {
    pub name: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TalkConfig {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_history_size")]
    pub history_size: u32,
    #[serde(default)]
    pub prompts: Vec<PromptEntry>,
    #[serde(default)]
    pub filter_prompt_name: String,
    /// Inject npc-talk's built-in spoken-reply rules (no stage directions, no
    /// markdown, short spoken-register sentences — see
    /// `npc_talk::SPOKEN_REPLY_RULES`) on every turn.
    ///
    /// Default on, including for a config written before this field existed:
    /// `prompts` is empty out of the box, so leaving the rules to the config
    /// file means routinely running with none at all — which is what makes
    /// the NPC narrate "（ふっと視線を緩め…）" into a TTS stream. Turn it off
    /// only when `prompts` carries an equivalent set.
    #[serde(default = "default_true")]
    pub style_rules: bool,
    /// Let a turn end with the NPC saying nothing at all — the conversation
    /// is over, the mic caught somebody else's sentence, the utterance wasn't
    /// for the NPC (`npc_talk::is_silence`). Without it every single
    /// utterance gets an answer, which is what makes a conversation
    /// impossible to end.
    ///
    /// Default on. Turn it off for a deployment where the NPC must visibly
    /// respond to everything it hears.
    #[serde(default = "default_true")]
    pub allow_silence: bool,
    #[serde(default)]
    pub affect: AffectConfig,
    /// Unset inherits default_ref. Invalid assignments are preserved.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model_ref: Option<ModelRef>,
    #[serde(default)]
    pub reasoning_effort: String,
    #[serde(default, skip_serializing)]
    pub preset_id: String,
}

impl Default for TalkConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            history_size: default_history_size(),
            prompts: Vec::new(),
            filter_prompt_name: String::new(),
            style_rules: true,
            allow_silence: true,
            affect: AffectConfig::default(),
            model_ref: None,
            reasoning_effort: String::new(),
            preset_id: String::new(),
        }
    }
}

/// Emotion-drive model settings (npc-talk's `AffectState`, ported from
/// tc-assistant2's `ConversationAffectState`). See `npc-talk::affect`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AffectConfig {
    /// Track internal drive state and inject it as a system prompt.
    #[serde(default = "default_true")]
    pub enabled: bool,
    /// When the drive state machine considers the conversation "closing"
    /// (e.g. after a farewell), answer with a fixed short reply instead of
    /// calling the LLM at all.
    #[serde(default = "default_true")]
    pub forced_closure: bool,
    /// How long the conversation partner can stay silent before the NPC
    /// treats them as having walked away: the drives settle back to baseline
    /// and the closing/invite-caution state machine clears, while what the
    /// NPC has learned about that person (familiarity, accumulated turns) is
    /// kept for when they come back. `0` disables the check entirely.
    #[serde(default = "default_absence_timeout_secs")]
    pub absence_timeout_secs: u64,
}

fn default_absence_timeout_secs() -> u64 {
    300
}

impl Default for AffectConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            forced_closure: true,
            absence_timeout_secs: default_absence_timeout_secs(),
        }
    }
}

// ---------------------------------------------------------------------
// memory
// ---------------------------------------------------------------------

fn default_idle_timeout_minutes() -> u32 {
    5
}
fn default_top_k() -> u32 {
    5
}
fn default_threshold() -> f32 {
    0.1
}
fn default_chunk_size() -> u32 {
    512
}
fn default_chunk_overlap() -> u32 {
    64
}
fn default_summarize_prompt() -> String {
    "以下の会話を短く要約してください。".to_string()
}
fn default_consolidate_prompt() -> String {
    "以下の記憶をまとめ、重複を除いて簡潔に整理してください。".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MemoryConfig {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_idle_timeout_minutes")]
    pub idle_timeout_minutes: u32,
    #[serde(default = "default_top_k")]
    pub top_k: u32,
    #[serde(default = "default_threshold")]
    pub threshold: f32,
    #[serde(default = "default_chunk_size")]
    pub chunk_size: u32,
    #[serde(default = "default_chunk_overlap")]
    pub chunk_overlap: u32,
    /// LLM prompt used to summarize a conversation into short-term memory.
    #[serde(default = "default_summarize_prompt")]
    pub summarize_prompt: String,
    /// LLM prompt used to consolidate short-term memories into long-term
    /// memory.
    #[serde(default = "default_consolidate_prompt")]
    pub consolidate_prompt: String,
    /// 人物ごとの記憶。
    #[serde(default)]
    pub people: PersonMemoryConfig,
    /// Unset inherits default_ref. Invalid assignments are preserved.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model_ref: Option<ModelRef>,
    #[serde(default)]
    pub reasoning_effort: String,
    #[serde(default, skip_serializing)]
    pub preset_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub embedding_ref: Option<ModelRef>,
    #[serde(default, skip_serializing)]
    pub embedding_preset_id: String,
}

impl Default for MemoryConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            idle_timeout_minutes: default_idle_timeout_minutes(),
            top_k: default_top_k(),
            threshold: default_threshold(),
            chunk_size: default_chunk_size(),
            chunk_overlap: default_chunk_overlap(),
            summarize_prompt: default_summarize_prompt(),
            consolidate_prompt: default_consolidate_prompt(),
            people: PersonMemoryConfig::default(),
            model_ref: None,
            reasoning_effort: String::new(),
            preset_id: String::new(),
            embedding_ref: None,
            embedding_preset_id: String::new(),
        }
    }
}

fn default_person_max_facts() -> u32 {
    20
}
fn default_person_extract_prompt() -> String {
    "以下の会話から、登場した人物について新たに分かった事実だけを抽出してください。JSON配列で、各要素は {\"name\": \"人物名\", \"facts\": [\"事実1\", \"事実2\"]} の形式にしてください。人物が特定できない、または新しい情報がない場合は空配列 [] を返してください。説明や前置きは不要です。".to_string()
}

/// 人物ごとの記憶設定。会話・視覚から人物レコードを組み立てる `npc-memory`
/// が参照する。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PersonMemoryConfig {
    /// 人物ごとの記録を行うか。既定 true。
    #[serde(default = "default_true")]
    pub enabled: bool,
    /// 会話から人物に関する事実を抽出させるLLMプロンプト。
    #[serde(default = "default_person_extract_prompt")]
    pub extract_prompt: String,
    /// 1人あたりに保持する facts の上限(超えたら古いものから捨てる)。既定 20。
    #[serde(default = "default_person_max_facts")]
    pub max_facts: u32,
    /// npc-vision の person_seen を人物レコードへ取り込むか。既定 true。
    #[serde(default = "default_true")]
    pub link_vision: bool,
}

impl Default for PersonMemoryConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            extract_prompt: default_person_extract_prompt(),
            max_facts: default_person_max_facts(),
            link_vision: true,
        }
    }
}

// ---------------------------------------------------------------------
// vision
// ---------------------------------------------------------------------

fn default_vision_interval() -> f32 {
    5.0
}
fn default_capture_mode() -> String {
    "entire".to_string()
}
fn default_vision_system_prompt() -> String {
    "画面のスクリーンショットを簡潔に日本語で説明してください。".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VisionConfig {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub base_url: String,
    /// SECRET.
    #[serde(default)]
    pub api_key: String,
    #[serde(default)]
    pub model: String,
    #[serde(default = "default_vision_interval")]
    pub interval_seconds: f32,
    #[serde(default = "default_capture_mode")]
    pub capture_mode: String,
    #[serde(default)]
    pub target_window_title: String,
    #[serde(default = "default_vision_system_prompt")]
    pub system_prompt: String,
    #[serde(default)]
    pub debug_save: bool,
    /// 画面に映った人物を検出し、`person_seen` として publish するか。既定 false。
    #[serde(default)]
    pub person_detection: bool,
    /// Unset inherits default_ref. Invalid assignments are preserved.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model_ref: Option<ModelRef>,
    #[serde(default)]
    pub reasoning_effort: String,
    #[serde(default, skip_serializing)]
    pub preset_id: String,
}

impl Default for VisionConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            base_url: String::new(),
            api_key: String::new(),
            model: String::new(),
            interval_seconds: default_vision_interval(),
            capture_mode: default_capture_mode(),
            target_window_title: String::new(),
            system_prompt: default_vision_system_prompt(),
            debug_save: false,
            person_detection: false,
            model_ref: None,
            reasoning_effort: String::new(),
            preset_id: String::new(),
        }
    }
}

// ---------------------------------------------------------------------
// speech
// ---------------------------------------------------------------------

fn default_input_sample_rate() -> u32 {
    16000
}
fn default_output_sample_rate() -> u32 {
    44100
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpeechConfig {
    #[serde(default)]
    pub input_device: String,
    #[serde(default)]
    pub output_device: String,
    #[serde(default = "default_input_sample_rate")]
    pub input_sample_rate: u32,
    #[serde(default = "default_output_sample_rate")]
    pub output_sample_rate: u32,
}

impl Default for SpeechConfig {
    fn default() -> Self {
        Self {
            input_device: String::new(),
            output_device: String::new(),
            input_sample_rate: default_input_sample_rate(),
            output_sample_rate: default_output_sample_rate(),
        }
    }
}

// ---------------------------------------------------------------------
// action
// ---------------------------------------------------------------------

fn default_osc_address() -> String {
    "127.0.0.1:9000".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocationConfig {
    pub name: String,
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
    #[serde(default)]
    pub heading: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WaypointConfig {
    pub location: String,
    #[serde(default)]
    pub seconds: f64,
    #[serde(default)]
    pub wait: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RouteConfig {
    pub name: String,
    #[serde(rename = "loop", default)]
    pub r#loop: bool,
    #[serde(default)]
    pub waypoints: Vec<WaypointConfig>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActionConfig {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_osc_address")]
    pub osc_address: String,
    #[serde(default)]
    pub locations: Vec<LocationConfig>,
    #[serde(default)]
    pub routes: Vec<RouteConfig>,
    /// Unset inherits default_ref. Invalid assignments are preserved.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model_ref: Option<ModelRef>,
    #[serde(default)]
    pub reasoning_effort: String,
    #[serde(default, skip_serializing)]
    pub preset_id: String,
}

impl Default for ActionConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            osc_address: default_osc_address(),
            locations: Vec::new(),
            routes: Vec::new(),
            model_ref: None,
            reasoning_effort: String::new(),
            preset_id: String::new(),
        }
    }
}

// ---------------------------------------------------------------------
// vrc
// ---------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VrcConfig {
    #[serde(default)]
    pub chatbox: bool,
    #[serde(default = "default_osc_address")]
    pub osc_address: String,
    /// Transparency label put in front of every chatbox line the AI speaks
    /// for itself, so other people in the instance can tell it is an AI.
    /// Wording only: a blank value falls back to the default rather than
    /// turning the label off (see `npc_core::osc`).
    #[serde(default = "default_ai_label")]
    pub ai_label: String,
    /// Label for machine translations of the user's own words
    /// (`translation.chatbox`). Same fallback rule as `ai_label`.
    #[serde(default = "default_translation_label")]
    pub translation_label: String,
}

fn default_ai_label() -> String {
    crate::osc::DEFAULT_AI_LABEL.to_string()
}

fn default_translation_label() -> String {
    crate::osc::DEFAULT_TRANSLATION_LABEL.to_string()
}

impl Default for VrcConfig {
    fn default() -> Self {
        Self {
            chatbox: false,
            osc_address: default_osc_address(),
            ai_label: default_ai_label(),
            translation_label: default_translation_label(),
        }
    }
}

// ---------------------------------------------------------------------
// scheduler
// ---------------------------------------------------------------------

fn default_volume() -> f32 {
    1.0
}

fn default_bgm_volume() -> f32 {
    0.5
}

/// One extra thing an announcement does when it fires, on top of speaking its
/// `text`. Ports Go `agent-scheduler`'s `announcements[].redis_actions`
/// (`{channel, type, payload}` published to Redis) — since every former
/// service now lives in this one process, the common cases are named variants
/// that publish the right bus envelope, with [`ScheduledAction::Raw`] left as
/// the literal `{topic, type, payload}` escape hatch the Go config had.
///
/// Serialized internally tagged on `kind`, e.g.
/// `{"kind": "action", "content": "原点に移動して"}`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ScheduledAction {
    /// An extra spoken line (`agent:interrupt` / `tts`), independent of the
    /// announcement's own `text` — e.g. a second voice line after a chime.
    Speak {
        #[serde(default)]
        content: String,
        #[serde(default)]
        chime_file: String,
    },
    /// Natural-language instruction for npc-action's LLM action flow
    /// (`agent:action` / `action`) — the Go config's
    /// `{channel: "agent:action", type: "action", payload: "原点に移動して"}`.
    Action {
        #[serde(default)]
        content: String,
    },
    /// CLI-style command for npc-action's dispatcher (`agent:action` /
    /// `command`), e.g. `route patrol` or `go home 15`.
    Command {
        #[serde(default)]
        text: String,
    },
    /// Inject text as if it had been heard (`agent:sense` / `speech`), so
    /// npc-talk answers it in character instead of the text being read out
    /// verbatim.
    Chat {
        #[serde(default)]
        content: String,
    },
    /// Pause npc-talk / TTS playback (`agent:interrupt` / `suspend`).
    Suspend,
    /// Undo a `suspend` (`agent:interrupt` / `resume`).
    Resume,
    /// Publish an arbitrary envelope on an arbitrary topic — a direct port of
    /// a Go `redis_actions` entry, for anything the named variants above
    /// don't cover.
    Raw {
        topic: String,
        #[serde(rename = "type")]
        msg_type: String,
        #[serde(default)]
        payload: Value,
    },
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AnnouncementConfig {
    /// "HH:MM" or "HH:MM:SS".
    pub time: String,
    pub text: String,
    #[serde(default)]
    pub chime_file: String,
    /// `0.0` (the zero-value / omitted-in-JSON case) is a sentinel meaning
    /// "use the scheduler-wide default volume" — see
    /// [`AnnouncementConfig::effective_volume`].
    #[serde(default)]
    pub volume: f32,
    /// Path to a background-music wav played simultaneously under the TTS
    /// voice line; empty means no BGM for this entry.
    #[serde(default)]
    pub bgm_file: String,
    /// Linear gain override for this entry's BGM. `0.0` (the zero-value /
    /// omitted-in-JSON case) is a sentinel meaning "use the scheduler-wide
    /// default" — see [`AnnouncementConfig::effective_bgm_volume`].
    #[serde(default)]
    pub bgm_volume: f32,
    /// If `true`, let the BGM play to its own natural end (or to
    /// `bgm_end_time`) even after the TTS line finishes; if `false` (default),
    /// fade the BGM out ~2s after the TTS line finishes.
    #[serde(default)]
    pub bgm_play_full: bool,
    /// `""` (no cutoff) or `"M:SS"` (e.g. `"1:30"`) — once BGM playback
    /// reaches this point, force a fade-out regardless of `bgm_play_full`.
    /// Stored as-is here; parsing happens in the consuming crate.
    #[serde(default)]
    pub bgm_end_time: String,
    /// Extra bus messages published when this announcement fires, in order.
    /// An announcement with an empty `text` and a non-empty `actions` list is
    /// a perfectly good "do something at 17:00" entry — that's exactly what
    /// the Go original's text-less `redis_actions` entries were.
    #[serde(default)]
    pub actions: Vec<ScheduledAction>,
}

impl AnnouncementConfig {
    /// This announcement's chime file, falling back to the scheduler-wide
    /// default when left empty.
    pub fn effective_chime_file<'a>(&'a self, defaults: &'a SchedulerDefaults) -> &'a str {
        if self.chime_file.is_empty() { &defaults.chime_file } else { &self.chime_file }
    }
    /// This announcement's volume, falling back to the scheduler-wide default
    /// when `<= 0.0` (the "unset" sentinel — see the `volume` field doc).
    pub fn effective_volume(&self, defaults: &SchedulerDefaults) -> f32 {
        if self.volume <= 0.0 { defaults.volume } else { self.volume }
    }
    /// Same fallback rule as `effective_volume`, for `bgm_volume`.
    pub fn effective_bgm_volume(&self, defaults: &SchedulerDefaults) -> f32 {
        if self.bgm_volume <= 0.0 { defaults.bgm_volume } else { self.bgm_volume }
    }
}

/// Scheduler-wide fallbacks applied when an [`AnnouncementConfig`] leaves a
/// field at its "unset" sentinel (empty `chime_file`, `volume`/`bgm_volume`
/// `<= 0.0`) — ports Go `agent-scheduler`'s `common_params` defaulting
/// (`if entry.ChimeFile == "" { chime = defaultChime }`, `if annVol <= 0 { annVol = DefaultAnnVolume }`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SchedulerDefaults {
    #[serde(default)]
    pub chime_file: String,
    #[serde(default = "default_volume")]
    pub volume: f32,
    #[serde(default = "default_bgm_volume")]
    pub bgm_volume: f32,
}

impl Default for SchedulerDefaults {
    fn default() -> Self {
        Self {
            chime_file: String::new(),
            volume: default_volume(),
            bgm_volume: default_bgm_volume(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SchedulerConfig {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub announcements: Vec<AnnouncementConfig>,
    #[serde(default)]
    pub defaults: SchedulerDefaults,
}

impl Default for SchedulerConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            announcements: Vec::new(),
            defaults: SchedulerDefaults::default(),
        }
    }
}

// ---------------------------------------------------------------------
// schedule profiles
// ---------------------------------------------------------------------

/// Which [`crate::schedule_profile::ScheduleProfile`] is currently loaded
/// into `Config.scheduler` — a display/UI pointer only; the actual
/// schedule content lives in `scheduler` itself; see
/// `schedule_profile::ScheduleProfile` for why (activation copies content
/// rather than resolving a pointer at read time).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ScheduleProfileState {
    #[serde(default)]
    pub active_id: String,
}

// ---------------------------------------------------------------------
// translation (simultaneous interpretation)
// ---------------------------------------------------------------------

fn default_translation_mode() -> String {
    "off".to_string()
}
fn default_translation_scope() -> String {
    "both".to_string()
}
fn default_source_language() -> String {
    "日本語".to_string()
}
fn default_target_language() -> String {
    "英語".to_string()
}
fn default_context_size() -> u32 {
    3
}

/// What [`TranslationConfig::mode`] resolves to. Anything unrecognized (an
/// old config, a typo) is [`TranslationMode::Off`], so a broken value can
/// never silently swallow the NPC's replies.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TranslationMode {
    /// Nothing is translated.
    Off,
    /// Simultaneous interpretation: heard speech is translated, and npc-talk
    /// does *not* answer it — the NPC is a interpreter, not a conversation
    /// partner. Ports agent-speech's `translation.enabled`.
    Interpret,
    /// Normal conversation plus subtitles: both what was heard and what the
    /// NPC answered get translated. Ports agent-speech's
    /// `translation.agent_enabled`.
    Assist,
}

impl TranslationMode {
    pub fn is_off(self) -> bool {
        self == TranslationMode::Off
    }

    /// The config-file spelling, so logs and the startup banner say the same
    /// word the user typed.
    pub fn as_str(self) -> &'static str {
        match self {
            TranslationMode::Off => "off",
            TranslationMode::Interpret => "interpret",
            TranslationMode::Assist => "assist",
        }
    }
}

impl std::fmt::Display for TranslationMode {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.as_str())
    }
}

/// Which half of the conversation gets translated.
///
/// Orthogonal to [`TranslationMode`], which answers a different question:
/// `mode` decides what kind of session this is (does the NPC *reply* at all),
/// `scope` decides which halves of it get subtitled. Splitting them is what
/// makes "subtitle only my own speech" and "subtitle only the NPC's answers"
/// expressible — before this setting, `assist` always did both.
///
/// Anything unrecognized (an old config, a typo) is [`TranslationScope::Both`]
/// rather than an error: that is exactly what every config predating this
/// field behaved as, so an unreadable value can't silently stop translating.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TranslationScope {
    /// Only what the NPC hears (`agent:sense` / `speech`).
    Input,
    /// Only what the NPC answers (`agent:chat` / `chat_response`). Nothing is
    /// translated at all if this is combined with [`TranslationMode::Interpret`],
    /// where npc-talk never answers — the web UI warns about that pairing
    /// rather than forbidding it, since the config is the user's to state.
    Output,
    /// Both halves — the behaviour of every release before this setting existed.
    Both,
}

impl TranslationScope {
    pub fn translates_input(self) -> bool {
        matches!(self, TranslationScope::Input | TranslationScope::Both)
    }

    pub fn translates_output(self) -> bool {
        matches!(self, TranslationScope::Output | TranslationScope::Both)
    }

    /// The config-file spelling, so logs say the same word the user typed.
    pub fn as_str(self) -> &'static str {
        match self {
            TranslationScope::Input => "input",
            TranslationScope::Output => "output",
            TranslationScope::Both => "both",
        }
    }
}

impl std::fmt::Display for TranslationScope {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.as_str())
    }
}

/// Simultaneous interpretation settings, ported from Go `agent-speech`'s
/// `translation` config section (`internal/config/config.go`'s
/// `TranslationConfig` + `internal/app/app.go`'s `handleTranslation`). The Go
/// original's mutually-exclusive `enabled` / `agent_enabled` pair is a single
/// [`mode`](TranslationConfig::mode) here.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranslationConfig {
    /// `off` | `interpret` | `assist` — see [`TranslationMode`].
    #[serde(default = "default_translation_mode")]
    pub mode: String,
    /// `input` | `output` | `both` — see [`TranslationScope`]. Independent of
    /// `mode`: this says which halves of the conversation are subtitled, not
    /// whether the NPC answers.
    #[serde(default = "default_translation_scope")]
    pub scope: String,
    /// The language the speaker is expected to use; the target
    /// `auto_reverse` translates *back* into when someone answers in a
    /// different language.
    #[serde(default = "default_source_language")]
    pub source_language: String,
    /// Primary target language. These are free-form labels handed straight to
    /// the LLM ("英語", "中国語", "台湾華語", "English", …), matching the Go
    /// original's `config.Lang*` constants.
    #[serde(default = "default_target_language")]
    pub target_language: String,
    /// Optional second target language; empty means single-target.
    #[serde(default)]
    pub target_language_2: String,
    /// How many previous utterances are handed to the LLM as context.
    #[serde(default = "default_context_size")]
    pub context_size: u32,
    /// When the detected language of an utterance isn't `source_language`,
    /// translate it back into `source_language` instead of into the targets —
    /// this is what makes a two-way conversation work with one setting.
    #[serde(default = "default_true")]
    pub auto_reverse: bool,
    /// Also send translations to the VRChat chatbox over OSC (uses
    /// `vrc.osc_address`, independent of `vrc.chatbox`).
    #[serde(default)]
    pub chatbox: bool,
    /// Model override for translation requests; empty falls back to
    /// `api.model`.
    #[serde(default)]
    pub model: String,
    /// Unset inherits default_ref. Invalid assignments are preserved.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model_ref: Option<ModelRef>,
    #[serde(default)]
    pub reasoning_effort: String,
    #[serde(default, skip_serializing)]
    pub preset_id: String,
}

impl Default for TranslationConfig {
    fn default() -> Self {
        Self {
            mode: default_translation_mode(),
            scope: default_translation_scope(),
            source_language: default_source_language(),
            target_language: default_target_language(),
            target_language_2: String::new(),
            context_size: default_context_size(),
            auto_reverse: true,
            chatbox: false,
            model: String::new(),
            model_ref: None,
            reasoning_effort: String::new(),
            preset_id: String::new(),
        }
    }
}

impl TranslationConfig {
    pub fn mode(&self) -> TranslationMode {
        match self.mode.trim().to_ascii_lowercase().as_str() {
            "interpret" => TranslationMode::Interpret,
            "assist" => TranslationMode::Assist,
            _ => TranslationMode::Off,
        }
    }

    pub fn scope(&self) -> TranslationScope {
        match self.scope.trim().to_ascii_lowercase().as_str() {
            "input" => TranslationScope::Input,
            "output" => TranslationScope::Output,
            _ => TranslationScope::Both,
        }
    }

    /// Whether npc-talk should stay silent about what it hears (see
    /// [`TranslationMode::Interpret`]). Deliberately not affected by
    /// [`scope`](Self::scope): whether the NPC answers is a property of the
    /// session, not of which halves the user wants subtitled.
    pub fn suppresses_chat(&self) -> bool {
        self.mode() == TranslationMode::Interpret
    }

    /// The configured targets in order, de-duplicated and without blanks.
    /// Ports Go `targetLanguages`.
    pub fn target_languages(&self) -> Vec<String> {
        let mut langs = Vec::new();
        for lang in [&self.target_language, &self.target_language_2] {
            let lang = lang.trim();
            if !lang.is_empty() && !langs.iter().any(|l: &String| l == lang) {
                langs.push(lang.to_string());
            }
        }
        langs
    }
}

// ---------------------------------------------------------------------
// server
// ---------------------------------------------------------------------

fn default_server_addr() -> String {
    "127.0.0.1:47950".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServerConfig {
    #[serde(default = "default_server_addr")]
    pub addr: String,
    #[serde(default = "default_true")]
    pub auto_open: bool,
}

impl Default for ServerConfig {
    fn default() -> Self {
        Self {
            addr: default_server_addr(),
            auto_open: true,
        }
    }
}

// ---------------------------------------------------------------------
// character
// ---------------------------------------------------------------------

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct CharacterConfig {
    #[serde(default)]
    pub active_id: String,
    /// 有効なキャラクターが無い(または有効なキャラクターにアバターが
    /// 設定されていない)ときに表示するVRMモデルのファイル名。
    /// `{data_dir}/vrm/` 内のファイル名で、空なら既定アバターなし。
    ///
    /// キャラクターシートを作らなくてもアバターを出せるようにするための
    /// フィールド。tc-npc はキャラクター未設定でも会話できるので、
    /// アバターを出すためだけに tc-town のエクスポートを取り込ませるのは
    /// 本末転倒だった。
    #[serde(default)]
    pub avatar_file: String,
    /// Live2D の Cubism Core を取得する URL。空なら公式の配布 URL
    /// ([`crate::live2d::DEFAULT_CORE_URL`])。Core は Live2D 社の使用許諾の
    /// もとで配布されるため、tc-npc には同梱せず、ブラウザーが実行時に
    /// ここから読み込む。
    #[serde(default)]
    pub live2d_core_url: String,
    /// Cubism Core の使用許諾に同意済みか。false の間は Core を一切
    /// 取得せず、Live2D の表示面に同意の確認を出す。
    #[serde(default)]
    pub live2d_core_accepted: bool,
}

// ---------------------------------------------------------------------
// mist
// ---------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MistConfig {
    #[serde(default = "default_mist_cli_path")]
    pub cli_path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instance: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub state_dir: Option<PathBuf>,
    /// Local OpenAI-compatible bridge started with `mistl ai serve`.
    #[serde(default = "default_mist_ai_base_url")]
    pub ai_base_url: String,
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub signaling_url: String,
    #[serde(default)]
    pub room_id: String,
}

fn default_mist_ai_base_url() -> String {
    "http://127.0.0.1:6478/v1".to_string()
}

fn default_mist_cli_path() -> String {
    "mistl".to_string()
}

impl Default for MistConfig {
    fn default() -> Self {
        Self {
            ai_base_url: default_mist_ai_base_url(),
            cli_path: default_mist_cli_path(),
            instance: None,
            state_dir: None,
            enabled: false,
            signaling_url: String::new(),
            room_id: String::new(),
        }
    }
}

// ---------------------------------------------------------------------
// llm task resolution (tc-docs/drafts/llm-settings-common-v1.md §2)
// ---------------------------------------------------------------------

/// Which task an LLM connection is being resolved for. Mirrors the task rows
/// described in tc-docs/drafts/llm-settings-common-v1.md §2.3/§3.2.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LlmTask {
    Talk,
    Memory,
    Embedding,
    Vision,
    Action,
    Translation,
    Tts,
    Stt,
}

/// Connection and model resolved without modifying the stored reference.
#[derive(Clone, Debug, Default)]
pub struct ResolvedLlm {
    pub provider_id: String,
    pub base_url: String,
    pub api_key: String,
    pub model: String,
    pub reasoning_effort: String,
}

impl Config {
    /// Look up a provider by id.
    pub fn provider(&self, id: &str) -> Option<&ProviderConfig> {
        self.providers.iter().find(|p| p.id == id)
    }

    /// The stored assignment, without rewriting disabled or missing references.
    pub fn task_ref(&self, task: LlmTask) -> Option<&ModelRef> {
        match task {
            LlmTask::Talk => self.talk.model_ref.as_ref(),
            LlmTask::Memory => self.memory.model_ref.as_ref(),
            LlmTask::Embedding => self.memory.embedding_ref.as_ref(),
            LlmTask::Vision => self.vision.model_ref.as_ref(),
            LlmTask::Action => self.action.model_ref.as_ref(),
            LlmTask::Translation => self.translation.model_ref.as_ref(),
            LlmTask::Tts => self.tts.model_ref.as_ref(),
            LlmTask::Stt => self.stt.model_ref.as_ref(),
        }
    }

    fn task_effort(&self, task: LlmTask) -> &str {
        let effort = match task {
            LlmTask::Talk => &self.talk.reasoning_effort,
            LlmTask::Memory => &self.memory.reasoning_effort,
            LlmTask::Vision => &self.vision.reasoning_effort,
            LlmTask::Action => &self.action.reasoning_effort,
            LlmTask::Translation => &self.translation.reasoning_effort,
            _ => &self.api.reasoning_effort,
        };
        if effort.is_empty() {
            &self.api.reasoning_effort
        } else {
            effort
        }
    }

    /// Pre-provider model selection, used only by the direct-field migration.
    fn legacy_model(&self, task: LlmTask) -> String {
        match task {
            LlmTask::Talk | LlmTask::Memory | LlmTask::Action => self.api.model.clone(),
            LlmTask::Embedding => self.api.embedding_model.clone(),
            LlmTask::Vision => {
                if !self.vision.model.is_empty() {
                    self.vision.model.clone()
                } else {
                    self.api.model.clone()
                }
            }
            LlmTask::Translation => {
                if !self.translation.model.is_empty() {
                    self.translation.model.clone()
                } else {
                    self.api.model.clone()
                }
            }
            // Legacy TTS inherited the chat model when its own was empty.
            LlmTask::Tts => {
                if !self.tts.model.is_empty() {
                    self.tts.model.clone()
                } else {
                    self.api.model.clone()
                }
            }
            // Legacy STT used its own model without inheriting api.model.
            LlmTask::Stt => self.stt.model.clone(),
        }
    }

    /// Pre-provider endpoint/credentials, used only by the load migration.
    fn legacy_llm(&self, task: LlmTask) -> ResolvedLlm {
        let (base_url, api_key) = match task {
            LlmTask::Talk
            | LlmTask::Memory
            | LlmTask::Embedding
            | LlmTask::Action
            | LlmTask::Translation => (self.api.base_url.clone(), self.api.api_key.clone()),
            LlmTask::Vision => (
                if !self.vision.base_url.is_empty() {
                    self.vision.base_url.clone()
                } else {
                    self.api.base_url.clone()
                },
                if !self.vision.api_key.is_empty() {
                    self.vision.api_key.clone()
                } else {
                    self.api.api_key.clone()
                },
            ),
            LlmTask::Tts => (
                if !self.tts.base_url.is_empty() {
                    self.tts.base_url.clone()
                } else {
                    self.api.base_url.clone()
                },
                if !self.tts.api_key.is_empty() {
                    self.tts.api_key.clone()
                } else {
                    self.api.api_key.clone()
                },
            ),
            LlmTask::Stt => (
                if !self.stt.base_url.is_empty() {
                    self.stt.base_url.clone()
                } else {
                    self.api.base_url.clone()
                },
                if !self.stt.api_key.is_empty() {
                    self.stt.api_key.clone()
                } else {
                    self.api.api_key.clone()
                },
            ),
        };
        ResolvedLlm {
            provider_id: String::new(),
            base_url,
            api_key,
            model: self.legacy_model(task),
            reasoning_effort: self.api.reasoning_effort.clone(),
        }
    }

    /// Resolve exactly, or use the configured default when the task's provider
    /// is disabled. Missing providers/models are errors, as in mistl.
    pub fn resolve_llm(&self, task: LlmTask) -> anyhow::Result<ResolvedLlm> {
        let mut reference = self
            .task_ref(task)
            .or(self.default_ref.as_ref())
            .ok_or_else(|| anyhow::anyhow!("{task:?}: no model reference configured"))?;
        let mut provider = self.provider(&reference.provider_id).ok_or_else(|| {
            anyhow::anyhow!("{task:?}: provider {:?} is missing", reference.provider_id)
        })?;
        if !provider.enabled {
            reference = self.default_ref.as_ref().ok_or_else(|| {
                anyhow::anyhow!("{task:?}: provider is disabled and no default is configured")
            })?;
            provider = self
                .provider(&reference.provider_id)
                .ok_or_else(|| anyhow::anyhow!("{task:?}: default provider is missing"))?;
        }
        anyhow::ensure!(provider.enabled, "{task:?}: default provider is disabled");
        anyhow::ensure!(
            !reference.model.trim().is_empty(),
            "{task:?}: model is empty"
        );
        anyhow::ensure!(
            !provider.base_url.trim().is_empty(),
            "{task:?}: provider URL is empty"
        );
        let is_room = provider.base_url.starts_with("mist-network://");
        if is_room {
            anyhow::ensure!(provider.room().is_some(), "{task:?}: room ID is empty");
            anyhow::ensure!(
                !self.mist.ai_base_url.trim().is_empty(),
                "{task:?}: mistl AI serve URL is empty"
            );
        }
        Ok(ResolvedLlm {
            provider_id: provider.id.clone(),
            base_url: if is_room {
                crate::mist::room_base_url(&self.mist.ai_base_url, provider.room().unwrap())
            } else {
                provider.base_url.clone()
            },
            api_key: if is_room {
                String::new()
            } else {
                provider.api_key.clone()
            },
            model: reference.model.clone(),
            reasoning_effort: self.task_effort(task).to_string(),
        })
    }
}

// ---------------------------------------------------------------------
// loading
// ---------------------------------------------------------------------

impl Config {
    /// Resolve the config path: the explicit `--config` path if given,
    /// otherwise `~/.tc-npc/config.json`.
    pub fn resolve_path(explicit: Option<&Path>) -> PathBuf {
        explicit
            .map(Path::to_path_buf)
            .unwrap_or_else(|| data_dir().join("config.json"))
    }

    /// Load configuration from `path` (or `~/.tc-npc/config.json` if `path`
    /// is `None`). A missing file is not an error — it just yields defaults.
    /// `.env` is loaded first (via `dotenvy`), then a fixed set of
    /// environment variables override the corresponding JSON fields.
    ///
    /// When `path` is `None` (i.e. no explicit `--config`), a one-time
    /// migration also runs: if nothing exists yet at the new default but a
    /// `./config.json` exists (the pre-`~/.tc-npc/` default), it's copied
    /// over so existing settings survive the upgrade. See
    /// [`migrate_legacy_config`]. An explicit `--config <path>` is always
    /// used exactly as given, with no path migration or redirection. Legacy
    /// LLM settings migrate at either location before environment overrides.
    pub fn load(path: Option<&Path>) -> anyhow::Result<Config> {
        // Best-effort: a missing .env file is fine.
        let _ = dotenvy::dotenv();

        let resolved = Self::resolve_path(path);
        if path.is_none() {
            // The legacy default was "./config.json", relative to the launch
            // directory. A failure here (e.g. permissions) shouldn't crash
            // startup — it just falls through to "no config found" (defaults).
            let _ = migrate_legacy_config(&resolved, Path::new("config.json"));
        }
        let mut config = if resolved.exists() {
            let data = std::fs::read_to_string(&resolved).map_err(|e| {
                anyhow::anyhow!("failed to read config file {}: {e}", resolved.display())
            })?;
            serde_json::from_str::<Config>(&data).map_err(|e| {
                anyhow::anyhow!("failed to parse config file {}: {e}", resolved.display())
            })?
        } else {
            Config::default()
        };

        if config.migrate_llm_config() && resolved.exists() {
            std::fs::write(&resolved, serde_json::to_string_pretty(&config)?)?;
        }
        config.apply_env_overrides();
        Ok(config)
    }

    /// One-time preset/direct-field migration. New refs and efforts win.
    /// Returns whether the canonical config or legacy fields changed.
    pub fn migrate_llm_config(&mut self) -> bool {
        let before = serde_json::to_value(&*self).expect("config serializes");
        let presets = std::mem::take(&mut self.presets);
        let default_id = std::mem::take(&mut self.default_preset_id);
        let mut changed = !presets.is_empty() || !default_id.is_empty();
        let from_preset = |id: &str| -> Option<ModelRef> {
            if id.is_empty() {
                return None;
            }
            Some(
                presets
                    .iter()
                    .find(|p| p.id == id)
                    .map(|p| ModelRef {
                        provider_id: p.provider_id.clone(),
                        model: p.model.clone(),
                    })
                    .unwrap_or_else(|| ModelRef {
                        provider_id: String::new(),
                        model: id.to_string(),
                    }),
            )
        };
        let direct = self.providers.is_empty()
            && self.default_ref.is_none()
            && presets.is_empty()
            && default_id.is_empty()
            && [
                LlmTask::Talk,
                LlmTask::Memory,
                LlmTask::Embedding,
                LlmTask::Vision,
                LlmTask::Action,
                LlmTask::Translation,
                LlmTask::Tts,
                LlmTask::Stt,
            ]
            .iter()
            .all(|task| self.task_ref(*task).is_none());
        if direct {
            self.providers.push(ProviderConfig {
                id: "default".into(),
                label: "Default".into(),
                base_url: self.api.base_url.clone(),
                api_key: self.api.api_key.clone(),
                ..Default::default()
            });
            if !self.api.model.is_empty() {
                self.default_ref = Some(ModelRef {
                    provider_id: "default".into(),
                    model: self.api.model.clone(),
                });
            }
            for task in [
                LlmTask::Embedding,
                LlmTask::Vision,
                LlmTask::Tts,
                LlmTask::Stt,
                LlmTask::Translation,
            ] {
                let has_override = match task {
                    LlmTask::Embedding => !self.api.embedding_model.is_empty(),
                    LlmTask::Vision => {
                        !self.vision.model.is_empty()
                            || !self.vision.base_url.is_empty()
                            || !self.vision.api_key.is_empty()
                    }
                    LlmTask::Tts => {
                        !self.tts.model.is_empty()
                            || !self.tts.base_url.is_empty()
                            || !self.tts.api_key.is_empty()
                    }
                    LlmTask::Stt => {
                        !self.stt.model.is_empty()
                            || !self.stt.base_url.is_empty()
                            || !self.stt.api_key.is_empty()
                    }
                    LlmTask::Translation => !self.translation.model.is_empty(),
                    _ => false,
                };
                if !has_override {
                    continue;
                }
                let old = self.legacy_llm(task);
                let distinct = old.base_url != self.api.base_url || old.api_key != self.api.api_key;
                if old.model.is_empty() && !distinct {
                    continue;
                }
                let provider_id = self
                    .providers
                    .iter()
                    .find(|p| p.base_url == old.base_url && p.api_key == old.api_key)
                    .map(|p| p.id.clone())
                    .unwrap_or_else(|| {
                        let id = format!("{task:?}").to_ascii_lowercase();
                        self.providers.push(ProviderConfig {
                            id: id.clone(),
                            label: format!("{task:?}"),
                            base_url: old.base_url,
                            api_key: old.api_key,
                            ..Default::default()
                        });
                        id
                    });
                let reference = Some(ModelRef {
                    provider_id,
                    model: old.model,
                });
                match task {
                    LlmTask::Embedding => self.memory.embedding_ref = reference,
                    LlmTask::Vision => self.vision.model_ref = reference,
                    LlmTask::Tts => self.tts.model_ref = reference,
                    LlmTask::Stt => self.stt.model_ref = reference,
                    LlmTask::Translation => self.translation.model_ref = reference,
                    _ => unreachable!(),
                }
            }
        }
        if self.default_ref.is_none() {
            self.default_ref = from_preset(&default_id);
        }
        for (reference, id, effort) in [
            (
                &mut self.talk.model_ref,
                &mut self.talk.preset_id,
                Some(&mut self.talk.reasoning_effort),
            ),
            (
                &mut self.memory.model_ref,
                &mut self.memory.preset_id,
                Some(&mut self.memory.reasoning_effort),
            ),
            (
                &mut self.memory.embedding_ref,
                &mut self.memory.embedding_preset_id,
                None,
            ),
            (
                &mut self.vision.model_ref,
                &mut self.vision.preset_id,
                Some(&mut self.vision.reasoning_effort),
            ),
            (
                &mut self.action.model_ref,
                &mut self.action.preset_id,
                Some(&mut self.action.reasoning_effort),
            ),
            (
                &mut self.translation.model_ref,
                &mut self.translation.preset_id,
                Some(&mut self.translation.reasoning_effort),
            ),
            (&mut self.tts.model_ref, &mut self.tts.preset_id, None),
            (&mut self.stt.model_ref, &mut self.stt.preset_id, None),
        ] {
            changed |= !id.is_empty();
            if reference.is_none() {
                *reference = from_preset(id);
            }
            if let Some(effort) = effort {
                let inherited = if id.is_empty() { &default_id } else { &*id };
                if effort.is_empty() {
                    if let Some(preset) = presets.iter().find(|p| &p.id == inherited) {
                        *effort = preset.reasoning_effort.clone();
                    }
                }
            }
            id.clear();
        }
        for preset in &presets {
            if let Some(provider) = self
                .providers
                .iter_mut()
                .find(|p| p.id == preset.provider_id)
            {
                if provider.room().is_none()
                    && !preset.model.is_empty()
                    && !provider.models.contains(&preset.model)
                {
                    provider.models.push(preset.model.clone());
                }
            }
        }
        if direct {
            for reference in self.default_ref.iter().chain(
                [
                    self.talk.model_ref.as_ref(),
                    self.memory.model_ref.as_ref(),
                    self.memory.embedding_ref.as_ref(),
                    self.vision.model_ref.as_ref(),
                    self.action.model_ref.as_ref(),
                    self.translation.model_ref.as_ref(),
                    self.tts.model_ref.as_ref(),
                    self.stt.model_ref.as_ref(),
                ]
                .into_iter()
                .flatten(),
            ) {
                if let Some(provider) = self
                    .providers
                    .iter_mut()
                    .find(|p| p.id == reference.provider_id)
                {
                    if provider.room().is_none()
                        && !reference.model.is_empty()
                        && !provider.models.contains(&reference.model)
                    {
                        provider.models.push(reference.model.clone());
                    }
                }
            }
        }
        changed || before != serde_json::to_value(&*self).expect("config serializes")
    }

    fn apply_env_overrides(&mut self) {
        if let Ok(v) = std::env::var("OPENAI_API_KEY") {
            self.api.api_key = v;
        }
        if let Ok(v) = std::env::var("OPENAI_API_BASE_URL") {
            self.api.base_url = v;
        }
        if let Ok(v) = std::env::var("OPENAI_MODEL") {
            self.api.model = v;
        }
        if let Ok(v) = std::env::var("OPENAI_EMBEDDING_MODEL") {
            self.api.embedding_model = v;
        }
        if let Ok(v) = std::env::var("OPENAI_REASONING_EFFORT") {
            self.api.reasoning_effort = v;
        }
        if let Ok(v) = std::env::var("TTS_BASE_URL") {
            self.tts.base_url = v;
        }
        if let Ok(v) = std::env::var("TTS_API_KEY") {
            self.tts.api_key = v;
        }
        if let Ok(v) = std::env::var("STT_BASE_URL") {
            self.stt.base_url = v;
        }
        if let Ok(v) = std::env::var("STT_API_KEY") {
            self.stt.api_key = v;
        }
        if let Ok(model) = std::env::var("OPENAI_MODEL") {
            let reference = self.default_ref.get_or_insert_with(|| ModelRef {
                provider_id: "default".into(),
                model: String::new(),
            });
            reference.model = model;
        }
        if let Ok(model) = std::env::var("OPENAI_EMBEDDING_MODEL") {
            let reference = self
                .memory
                .embedding_ref
                .get_or_insert_with(|| self.default_ref.clone().unwrap_or_default());
            reference.model = model;
        }
        if let Some(reference) = self.default_ref.clone() {
            self.override_provider_env(&reference, "OPENAI_API_BASE_URL", "OPENAI_API_KEY");
        }
        for (task, url, key) in [
            (LlmTask::Tts, "TTS_BASE_URL", "TTS_API_KEY"),
            (LlmTask::Stt, "STT_BASE_URL", "STT_API_KEY"),
        ] {
            if std::env::var_os(url).is_some() || std::env::var_os(key).is_some() {
                // Voice overrides must not change the default/chat provider.
                let source = self.task_ref(task).or(self.default_ref.as_ref()).cloned();
                if let Some(mut reference) = source {
                    if let Some(mut provider) = self.provider(&reference.provider_id).cloned() {
                        let mut id = format!("env-{task:?}").to_ascii_lowercase();
                        while self.provider(&id).is_some() {
                            id.push('-');
                        }
                        provider.id = id.clone();
                        reference.provider_id = id;
                        self.providers.push(provider);
                        self.override_provider_env(&reference, url, key);
                        match task {
                            LlmTask::Tts => self.tts.model_ref = Some(reference),
                            LlmTask::Stt => self.stt.model_ref = Some(reference),
                            _ => unreachable!(),
                        }
                    }
                }
            }
        }
    }

    fn override_provider_env(&mut self, reference: &ModelRef, url: &str, key: &str) {
        if let Some(provider) = self
            .providers
            .iter_mut()
            .find(|p| p.id == reference.provider_id)
        {
            if provider.room().is_some() {
                if let Ok(value) = std::env::var(url) {
                    self.mist.ai_base_url = value;
                }
            } else {
                if let Ok(value) = std::env::var(url) {
                    provider.base_url = value;
                }
                if let Ok(value) = std::env::var(key) {
                    provider.api_key = value;
                }
            }
        }
    }

    /// Serialize this config to JSON with every `api_key` field masked, for
    /// safe display in the web UI.
    pub fn redacted_json(&self) -> anyhow::Result<Value> {
        let mut value = serde_json::to_value(self)?;
        redact_api_keys(&mut value);
        Ok(value)
    }
}

/// One-time migration for users upgrading from the pre-`~/.tc-npc/config.json`
/// default: if nothing exists yet at `target` but a config file exists at
/// `legacy`, copy it to `target` so existing settings survive the new
/// default location. No-op if `target` already exists (never overwrites) or
/// `legacy` doesn't exist.
fn migrate_legacy_config(target: &Path, legacy: &Path) -> anyhow::Result<()> {
    if target.exists() || !legacy.exists() {
        return Ok(());
    }
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::copy(legacy, target)?;
    tracing::info!(from = %legacy.display(), to = %target.display(), "migrated legacy config.json to the new default location");
    Ok(())
}

/// Restore `"***"`-masked `providers[].api_key` entries in an incoming
/// (about-to-be-saved) config document, matching them to `current` by
/// provider `id` rather than array position — a provider added, removed, or
/// reordered in the same edit still round-trips every other provider's real
/// key. Mirrors the `"***"` sentinel and walk-and-restore approach of
/// `npc-server/src/rest.rs`'s `restore_masked_secrets` (which already
/// restores everything else generically); this is the one spot that needs
/// id-based matching instead of positional matching, because the web UI's
/// provider list can be reordered independently of `current`.
pub fn unmask_provider_keys(incoming: &mut Value, current: &Config) {
    let Some(providers) = incoming.get_mut("providers").and_then(Value::as_array_mut) else {
        return;
    };
    for provider in providers.iter_mut() {
        let Some(obj) = provider.as_object_mut() else {
            continue;
        };
        let is_masked = matches!(obj.get("api_key"), Some(Value::String(s)) if s == "***");
        if !is_masked {
            continue;
        }
        let id = obj.get("id").and_then(Value::as_str).unwrap_or("").to_string();
        if let Some(real) = current.providers.iter().find(|p| p.id == id) {
            obj.insert("api_key".to_string(), Value::String(real.api_key.clone()));
        }
    }
}

fn redact_api_keys(value: &mut Value) {
    match value {
        Value::Object(map) => {
            for (key, v) in map.iter_mut() {
                if key == "api_key" {
                    if let Value::String(s) = v {
                        if !s.is_empty() {
                            *s = "***".to_string();
                        }
                    }
                } else {
                    redact_api_keys(v);
                }
            }
        }
        Value::Array(arr) => {
            for v in arr.iter_mut() {
                redact_api_keys(v);
            }
        }
        _ => {}
    }
}

/// The app's data directory, `~/.tc-npc/`. Created on demand by callers that
/// need it to exist.
pub fn data_dir() -> PathBuf {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".tc-npc")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_round_trip() {
        let config = Config::default();
        assert_eq!(config.api.base_url, "http://localhost:11434/v1");
        assert!(config.talk.enabled);
        assert_eq!(config.server.addr, "127.0.0.1:47950");
    }

    #[test]
    fn affect_config_defaults_to_enabled_for_an_old_config() {
        // A config.json written before `talk.affect` existed.
        let config: Config = serde_json::from_str(r#"{"talk": {"enabled": true}}"#).unwrap();
        // Same treatment for the built-in reply rules: an old config predates
        // the field and must still get them.
        assert!(config.talk.style_rules);
        assert!(Config::default().talk.style_rules);
        assert!(config.talk.allow_silence);
        assert!(Config::default().talk.allow_silence);
        assert!(config.talk.affect.enabled);
        assert!(config.talk.affect.forced_closure);
        assert!(Config::default().talk.affect.enabled);
        assert!(Config::default().talk.affect.forced_closure);
    }

    #[test]
    fn ai_labels_default_on_for_new_and_old_configs() {
        assert_eq!(Config::default().vrc.ai_label, "🤖 AI");
        assert_eq!(Config::default().vrc.translation_label, "🤖 AI translation");
        // A config.json written before the labels existed, and one that
        // blanks them, both still resolve to a non-empty label.
        let old: Config = serde_json::from_str(r#"{"vrc": {"chatbox": true}}"#).unwrap();
        assert_eq!(old.vrc.ai_label, "🤖 AI");
        let blank: Config = serde_json::from_str(r#"{"vrc": {"ai_label": ""}}"#).unwrap();
        assert_eq!(
            crate::osc::compose_labeled(&blank.vrc.ai_label, crate::osc::DEFAULT_AI_LABEL, "hi"),
            "🤖 AI hi"
        );
    }

    #[test]
    fn parses_partial_json() {
        let json = r#"{"api": {"model": "gpt-4o-mini"}}"#;
        let config: Config = serde_json::from_str(json).unwrap();
        assert_eq!(config.api.model, "gpt-4o-mini");
        // Untouched field falls back to its default.
        assert_eq!(config.api.base_url, "http://localhost:11434/v1");
        assert_eq!(config.api.reasoning_effort, "none");
    }

    #[test]
    fn language_defaults_to_auto_and_injects_nothing() {
        // A config file written before `language` existed.
        let config: Config = serde_json::from_str(r#"{"api": {"model": "m"}}"#).unwrap();
        assert_eq!(config.language, "auto");
        assert_eq!(language_instruction(&config.language), None);
        // `Config::default()` leaves an empty string (derived Default doesn't
        // run serde's `default_language`); it must behave like `auto` too.
        assert_eq!(language_instruction(&Config::default().language), None);
    }

    #[test]
    fn language_instruction_covers_the_three_supported_languages() {
        assert!(language_instruction("ja").unwrap().contains("Japanese"));
        assert!(language_instruction("EN").unwrap().contains("English"));
        assert!(language_instruction(" zh ").unwrap().contains("Chinese"));
        assert_eq!(language_instruction("klingon"), None);
    }

    #[test]
    fn with_language_instruction_appends_or_passes_through() {
        assert_eq!(with_language_instruction("Describe it.", "auto"), "Describe it.");
        assert_eq!(
            with_language_instruction("Describe it.", "en"),
            "Describe it.\n\nAlways write your reply in English."
        );
        // An empty prompt becomes the instruction alone, not a blank-line prefix.
        assert_eq!(
            with_language_instruction("  ", "en"),
            "Always write your reply in English."
        );
    }

    #[test]
    fn announcement_actions_default_to_empty_and_parse_by_kind() {
        // An announcement written before `actions` existed still loads.
        let ann: AnnouncementConfig =
            serde_json::from_str(r#"{"time": "09:00", "text": "hi"}"#).unwrap();
        assert!(ann.actions.is_empty());

        let ann: AnnouncementConfig = serde_json::from_str(
            r#"{
                "time": "17:00",
                "text": "",
                "actions": [
                    {"kind": "action", "content": "原点に移動して"},
                    {"kind": "command", "text": "route patrol"},
                    {"kind": "chat", "content": "今日の予定は?"},
                    {"kind": "speak", "content": "こんにちは", "chime_file": "c.wav"},
                    {"kind": "suspend"},
                    {"kind": "resume"},
                    {"kind": "raw", "topic": "agent:interrupt", "type": "resume", "payload": {}}
                ]
            }"#,
        )
        .unwrap();
        assert_eq!(ann.actions.len(), 7);
        assert_eq!(
            ann.actions[0],
            ScheduledAction::Action {
                content: "原点に移動して".to_string()
            }
        );
        assert_eq!(ann.actions[5], ScheduledAction::Resume);
        assert_eq!(
            ann.actions[6],
            ScheduledAction::Raw {
                topic: "agent:interrupt".to_string(),
                msg_type: "resume".to_string(),
                payload: serde_json::json!({}),
            }
        );
    }

    #[test]
    fn scheduled_action_round_trips_through_json() {
        let action = ScheduledAction::Command {
            text: "go home".to_string(),
        };
        let json = serde_json::to_value(&action).unwrap();
        assert_eq!(json["kind"], "command");
        assert_eq!(json["text"], "go home");
        assert_eq!(serde_json::from_value::<ScheduledAction>(json).unwrap(), action);
    }

    #[test]
    fn translation_defaults_to_off_for_an_old_config() {
        let config: Config = serde_json::from_str(r#"{"api": {"model": "m"}}"#).unwrap();
        assert_eq!(config.translation.mode(), TranslationMode::Off);
        assert!(!config.translation.suppresses_chat());
        // `Config::default()`'s derived Default leaves `mode` empty, which
        // must behave like "off" too.
        assert_eq!(Config::default().translation.mode(), TranslationMode::Off);
    }

    #[test]
    fn translation_mode_parses_leniently() {
        let mut translation = TranslationConfig::default();
        translation.mode = " Interpret ".to_string();
        assert_eq!(translation.mode(), TranslationMode::Interpret);
        assert!(translation.suppresses_chat());
        translation.mode = "assist".to_string();
        assert_eq!(translation.mode(), TranslationMode::Assist);
        assert!(!translation.suppresses_chat());
        translation.mode = "nonsense".to_string();
        assert_eq!(translation.mode(), TranslationMode::Off);
    }

    #[test]
    fn translation_scope_defaults_to_both_for_a_config_predating_it() {
        // Every release before `scope` existed subtitled both halves, so a
        // config that never heard of the field has to keep doing that.
        let config: Config = serde_json::from_str(r#"{"translation": {"mode": "assist"}}"#).unwrap();
        assert_eq!(config.translation.scope(), TranslationScope::Both);
        assert!(config.translation.scope().translates_input());
        assert!(config.translation.scope().translates_output());
        // The derived Default leaves `scope` empty, which must read the same.
        assert_eq!(Config::default().translation.scope(), TranslationScope::Both);
    }

    #[test]
    fn translation_scope_parses_leniently_and_gates_one_half_each() {
        let mut translation = TranslationConfig::default();
        translation.scope = " Input ".to_string();
        assert_eq!(translation.scope(), TranslationScope::Input);
        assert!(translation.scope().translates_input());
        assert!(!translation.scope().translates_output());

        translation.scope = "output".to_string();
        assert_eq!(translation.scope(), TranslationScope::Output);
        assert!(!translation.scope().translates_input());
        assert!(translation.scope().translates_output());

        // Unrecognized falls back to "both" — the pre-existing behaviour, so
        // a typo can't quietly switch translation off.
        translation.scope = "nonsense".to_string();
        assert_eq!(translation.scope(), TranslationScope::Both);
    }

    #[test]
    fn translation_scope_does_not_decide_whether_npc_talk_answers() {
        // `interpret` silences npc-talk because of what kind of session it
        // is; asking for output-only subtitles must not turn the NPC back
        // into a conversation partner.
        let mut translation = TranslationConfig::default();
        translation.mode = "interpret".to_string();
        for scope in ["input", "output", "both"] {
            translation.scope = scope.to_string();
            assert!(translation.suppresses_chat(), "scope={scope}");
        }
    }

    #[test]
    fn target_languages_drop_blanks_and_duplicates() {
        let mut translation = TranslationConfig::default();
        translation.target_language = "英語".to_string();
        translation.target_language_2 = String::new();
        assert_eq!(translation.target_languages(), vec!["英語".to_string()]);

        translation.target_language_2 = "中国語".to_string();
        assert_eq!(
            translation.target_languages(),
            vec!["英語".to_string(), "中国語".to_string()]
        );

        translation.target_language_2 = " 英語 ".to_string();
        assert_eq!(translation.target_languages(), vec!["英語".to_string()]);
    }

    #[test]
    fn redacts_api_keys() {
        let mut config = Config::default();
        config.api.api_key = "sk-secret".to_string();
        let redacted = config.redacted_json().unwrap();
        assert_eq!(redacted["api"]["api_key"], "***");
    }

    #[test]
    fn redacts_provider_api_keys_too() {
        let mut config = Config::default();
        config.providers.push(ProviderConfig {
            id: "p1".to_string(),
            label: "P1".to_string(),
            base_url: "http://x".to_string(),
            api_key: "sk-provider-secret".to_string(),
            ..Default::default()
        });
        let redacted = config.redacted_json().unwrap();
        assert_eq!(redacted["providers"][0]["api_key"], "***");
    }

    fn model_ref(provider: &str, model: &str) -> ModelRef {
        ModelRef {
            provider_id: provider.into(),
            model: model.into(),
        }
    }

    fn model_config() -> Config {
        Config {
            providers: vec![
                ProviderConfig {
                    id: "http".into(),
                    base_url: "http://endpoint/v1".into(),
                    ..Default::default()
                },
                ProviderConfig {
                    id: "room".into(),
                    base_url: "mist-network://team".into(),
                    ..Default::default()
                },
            ],
            default_ref: Some(model_ref("http", "default-model")),
            ..Default::default()
        }
    }

    #[test]
    fn disabled_provider_falls_back_without_rewriting_assignment() {
        let mut config = model_config();
        config.translation.model_ref = Some(model_ref("room", "room-model"));
        config.translation.reasoning_effort = "high".into();
        config.providers[1].enabled = false;
        let stored = serde_json::to_value(&config).unwrap();
        let resolved = config.resolve_llm(LlmTask::Translation).unwrap();
        assert_eq!(resolved.provider_id, "http");
        assert_eq!(resolved.model, "default-model");
        assert_eq!(resolved.reasoning_effort, "high");
        assert_eq!(serde_json::to_value(&config).unwrap(), stored);
        config.providers[0].enabled = false;
        assert!(config.resolve_llm(LlmTask::Translation).is_err());
    }

    #[test]
    fn missing_or_blank_refs_error_and_never_borrow_legacy_credentials() {
        let mut config = model_config();
        config.api.api_key = "legacy-secret".into();
        assert!(config
            .resolve_llm(LlmTask::Talk)
            .unwrap()
            .api_key
            .is_empty());
        config.talk.model_ref = Some(model_ref("missing", "m"));
        assert!(config.resolve_llm(LlmTask::Talk).is_err());
        config.talk.model_ref = Some(model_ref("http", " "));
        assert!(config.resolve_llm(LlmTask::Talk).is_err());
        config.talk.model_ref = None;
        config.default_ref = None;
        assert!(config.resolve_llm(LlmTask::Talk).is_err());
        assert!(Config::default().resolve_llm(LlmTask::Talk).is_err());
    }

    #[test]
    fn room_refs_use_mistl_bridge_and_raw_model_for_every_use() {
        let mut config = model_config();
        config.default_ref = Some(model_ref("room", "raw-model"));
        config.mist.ai_base_url = "http://127.0.0.1:16478/v1".into();
        config.providers[1].api_key = "must-not-leak".into();
        for task in [
            LlmTask::Talk,
            LlmTask::Memory,
            LlmTask::Embedding,
            LlmTask::Vision,
            LlmTask::Action,
            LlmTask::Translation,
            LlmTask::Tts,
            LlmTask::Stt,
        ] {
            let resolved = config.resolve_llm(task).unwrap();
            assert_eq!(resolved.provider_id, "room");
            assert_eq!(resolved.base_url, format!("{}/rooms/team", config.mist.ai_base_url));
            assert_eq!(resolved.model, "raw-model");
            assert!(resolved.api_key.is_empty());
        }
        config.tts.model_ref = Some(model_ref("room", "network-auto"));
        assert_eq!(
            config.resolve_llm(LlmTask::Tts).unwrap().model,
            "network-auto"
        );
    }

    #[test]
    fn migration_preserves_all_uses_effort_cache_and_new_assignments() {
        let mut config: Config = serde_json::from_value(serde_json::json!({
            "providers": [
                { "id": "http", "base_url": "http://endpoint", "models": ["cached"] },
                { "id": "room", "base_url": "mist-network://team", "enabled": false }
            ],
            "presets": [
                { "id": "old", "provider_id": "http", "model": "manual-model", "reasoning_effort": "high", "temperature": 0.7 },
                { "id": "remote", "provider_id": "room", "model": "raw-model" }
            ],
            "default_preset_id": "old",
            "talk": { "preset_id": "old", "reasoning_effort": "low" },
            "memory": { "preset_id": "old", "embedding_preset_id": "old" },
            "vision": { "preset_id": "old", "model_ref": { "provider_id": "room", "model": "selected" } },
            "action": { "preset_id": "old" },
            "translation": { "preset_id": "old" },
            "tts": { "preset_id": "remote" },
            "stt": { "preset_id": "old" }
        })).unwrap();
        assert!(config.migrate_llm_config());
        assert_eq!(config.default_ref, Some(model_ref("http", "manual-model")));
        assert_eq!(config.memory.embedding_ref, config.default_ref);
        assert_eq!(config.talk.reasoning_effort, "low");
        assert_eq!(config.memory.reasoning_effort, "high");
        assert_eq!(config.translation.reasoning_effort, "high");
        assert_eq!(config.vision.model_ref, Some(model_ref("room", "selected")));
        assert_eq!(config.tts.model_ref, Some(model_ref("room", "raw-model")));
        assert_eq!(config.providers[0].models, ["cached", "manual-model"]);
        assert!(config.providers[1].models.is_empty());
        assert!(!config.providers[1].enabled);
        let serialized = serde_json::to_string(&config).unwrap();
        assert!(!serialized.contains("preset"));
        assert!(!serialized.contains("temperature"));
        assert!(!config.migrate_llm_config());
        let round_trip: Config = serde_json::from_str(&serialized).unwrap();
        assert_eq!(round_trip.providers[0].models, config.providers[0].models);
        assert_eq!(round_trip.default_ref, config.default_ref);
    }

    #[test]
    fn legacy_direct_fields_migrate_with_distinct_credentials() {
        let mut config = Config::default();
        config.api.model = "chat-model".into();
        config.api.api_key = "chat-key".into();
        config.api.embedding_model = "embedding-model".into();
        config.tts.model = "speech-model".into();
        config.tts.api_key = "voice-key".into();
        config.vision.base_url = "http://vision/v1".into();
        config.vision.model = "vision-model".into();
        assert!(config.migrate_llm_config());
        assert_eq!(
            config.resolve_llm(LlmTask::Talk).unwrap().model,
            "chat-model"
        );
        assert_eq!(
            config.resolve_llm(LlmTask::Embedding).unwrap().model,
            "embedding-model"
        );
        let tts = config.resolve_llm(LlmTask::Tts).unwrap();
        assert_eq!(tts.api_key, "voice-key");
        assert_eq!(tts.base_url, config.api.base_url);
        assert_eq!(
            config.resolve_llm(LlmTask::Vision).unwrap().base_url,
            "http://vision/v1"
        );
        assert!(!config.migrate_llm_config());
    }

    #[test]
    fn unresolved_legacy_preset_and_new_default_survive_migration() {
        let mut config = model_config();
        config.default_preset_id = "unknown-default".into();
        config.talk.preset_id = "unknown-task".into();
        assert!(config.migrate_llm_config());
        assert_eq!(config.default_ref, Some(model_ref("http", "default-model")));
        assert_eq!(config.talk.model_ref, Some(model_ref("", "unknown-task")));
        assert!(config.resolve_llm(LlmTask::Talk).is_err());
        assert!(!config.migrate_llm_config());
    }

    #[test]
    fn load_persists_migration_once_and_example_uses_current_schema() {
        let path = std::env::temp_dir().join(format!("npc-refs-{}.json", uuid::Uuid::new_v4()));
        std::fs::write(
            &path,
            r#"{
            "providers": [{"id":"http","base_url":"http://endpoint"}],
            "presets": [{"id":"old","provider_id":"http","model":"raw"}],
            "default_preset_id":"old"
        }"#,
        )
        .unwrap();
        let config = Config::load(Some(&path)).unwrap();
        assert_eq!(config.resolve_llm(LlmTask::Talk).unwrap().model, "raw");
        let saved = std::fs::read_to_string(&path).unwrap();
        assert!(!saved.contains("preset"));
        Config::load(Some(&path)).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), saved);
        std::fs::remove_file(path).unwrap();
        let mut example: Config =
            serde_json::from_str(include_str!("../../../config.example.json")).unwrap();
        assert!(!example.migrate_llm_config());
        for task in [
            LlmTask::Talk,
            LlmTask::Memory,
            LlmTask::Embedding,
            LlmTask::Vision,
            LlmTask::Action,
            LlmTask::Translation,
            LlmTask::Tts,
            LlmTask::Stt,
        ] {
            assert!(!example.resolve_llm(task).unwrap().model.is_empty());
        }
    }

    #[test]
    fn unmask_provider_keys_restores_by_id_not_position() {
        let mut current = Config::default();
        current.providers.push(ProviderConfig {
            id: "p1".to_string(),
            label: "P1".to_string(),
            base_url: "http://p1".to_string(),
            api_key: "real-p1-key".to_string(),
            ..Default::default()
        });
        current.providers.push(ProviderConfig {
            id: "p2".to_string(),
            label: "P2".to_string(),
            base_url: "http://p2".to_string(),
            api_key: "real-p2-key".to_string(),
            ..Default::default()
        });

        // Incoming reorders p2 before p1 and masks both keys; positional
        // matching would swap the restored secrets, id-based matching must not.
        let mut incoming = serde_json::json!({
            "providers": [
                { "id": "p2", "label": "P2", "base_url": "http://p2", "api_key": "***" },
                { "id": "p1", "label": "P1", "base_url": "http://p1", "api_key": "***" }
            ]
        });

        unmask_provider_keys(&mut incoming, &current);

        assert_eq!(incoming["providers"][0]["api_key"], "real-p2-key");
        assert_eq!(incoming["providers"][1]["api_key"], "real-p1-key");
    }

    #[test]
    fn unmask_provider_keys_leaves_unmasked_keys_untouched() {
        let current = Config::default();
        let mut incoming = serde_json::json!({
            "providers": [
                { "id": "new", "label": "New", "base_url": "http://new", "api_key": "freshly-typed-key" }
            ]
        });
        unmask_provider_keys(&mut incoming, &current);
        assert_eq!(incoming["providers"][0]["api_key"], "freshly-typed-key");
    }

    #[test]
    fn migrate_legacy_config_copies_when_target_missing() {
        let dir = std::env::temp_dir().join(format!("npc-core-migrate-{}", uuid::Uuid::new_v4()));
        let legacy = dir.join("legacy").join("config.json");
        let target = dir.join("target").join("config.json");
        std::fs::create_dir_all(legacy.parent().unwrap()).unwrap();
        std::fs::write(&legacy, r#"{"api":{"model":"legacy-model"}}"#).unwrap();

        migrate_legacy_config(&target, &legacy).unwrap();

        assert!(target.exists());
        let copied = std::fs::read_to_string(&target).unwrap();
        assert_eq!(copied, r#"{"api":{"model":"legacy-model"}}"#);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn migrate_legacy_config_never_overwrites_an_existing_target() {
        let dir = std::env::temp_dir().join(format!("npc-core-migrate-{}", uuid::Uuid::new_v4()));
        let legacy = dir.join("legacy").join("config.json");
        let target = dir.join("target").join("config.json");
        std::fs::create_dir_all(legacy.parent().unwrap()).unwrap();
        std::fs::create_dir_all(target.parent().unwrap()).unwrap();
        std::fs::write(&legacy, r#"{"api":{"model":"legacy-model"}}"#).unwrap();
        std::fs::write(&target, r#"{"api":{"model":"already-here"}}"#).unwrap();

        migrate_legacy_config(&target, &legacy).unwrap();

        let untouched = std::fs::read_to_string(&target).unwrap();
        assert_eq!(untouched, r#"{"api":{"model":"already-here"}}"#);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn migrate_legacy_config_is_a_noop_when_neither_file_exists() {
        let dir = std::env::temp_dir().join(format!("npc-core-migrate-{}", uuid::Uuid::new_v4()));
        let legacy = dir.join("legacy").join("config.json");
        let target = dir.join("target").join("config.json");

        migrate_legacy_config(&target, &legacy).unwrap();

        assert!(!target.exists());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
