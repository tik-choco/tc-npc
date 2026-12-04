import { LLM_SETTINGS_MESSAGES, type LlmSettingsLocale } from "@tik-choco/mistai/preact";
import type { Lang } from "./i18n";
export const AI_MESSAGES = {
  en: { fieldSave: "Save", bridge: "Rooms are routed by the server through mistl. Sharing settings are saved here; mistl owns discovery and providing.", serverDefault: "Follow default model", keyRequired: "Enter the API key again before changing the endpoint host.", taskTalk: "Conversation", taskMemory: "Memory", taskEmbedding: "Embedding", taskVision: "Vision", taskAction: "Action", taskTranslation: "Interpretation", taskTts: "Speech synthesis", taskStt: "Speech recognition" },
  ja: { fieldSave: "保存", bridge: "ルームはサーバーから mistl 経由で利用します。提供設定は保存されますが、検出・提供は mistl が管理します。", serverDefault: "既定モデルに従う", keyRequired: "接続先のホストを変更するには API key を入力し直してください。", taskTalk: "対話", taskMemory: "記憶", taskEmbedding: "埋め込み", taskVision: "視覚", taskAction: "行動", taskTranslation: "通訳", taskTts: "音声合成", taskStt: "音声認識" },
  "zh-CN": { fieldSave: "保存", bridge: "服务器通过 mistl 使用房间。此处保存共享设置；发现和共享由 mistl 管理。", serverDefault: "使用默认模型", keyRequired: "更改连接主机前，请重新输入 API 密钥。", taskTalk: "对话", taskMemory: "记忆", taskEmbedding: "嵌入", taskVision: "视觉", taskAction: "行动", taskTranslation: "口译", taskTts: "语音合成", taskStt: "语音识别" },
  "zh-TW": { fieldSave: "儲存", bridge: "伺服器透過 mistl 使用房間。此處儲存分享設定；探索與分享由 mistl 管理。", serverDefault: "使用預設模型", keyRequired: "變更連線主機前，請重新輸入 API 金鑰。", taskTalk: "對話", taskMemory: "記憶", taskEmbedding: "嵌入", taskVision: "視覺", taskAction: "行動", taskTranslation: "口譯", taskTts: "語音合成", taskStt: "語音辨識" },
};
export function aiLocale(lang: Lang): LlmSettingsLocale { return lang === "zh" ? "zh-CN" : lang; }
export const MIST_MESSAGES = {
  en: { bridge: "Rooms and sharing settings are registered with mistl automatically.", syncError: "mistl sync failed: {error}", syncPending: "Applying settings to mistl…", syncWarning: "mistl: {warning}", roomConnected: "Connected", roomSearching: "Connecting", roomOffline: "Offline", roomError: "Connection error", roomPeers: "Peers: {count}", roomProviding: "Providing", sharingApplied: "Applied to mistl", sharingPending: "Awaiting sync" },
  ja: { bridge: "ルームと提供設定は mistl に自動登録されます。", syncError: "mistl の同期に失敗しました: {error}", syncPending: "mistl に設定を適用しています…", syncWarning: "mistl: {warning}", roomConnected: "接続中", roomSearching: "接続待ち", roomOffline: "未接続", roomError: "接続エラー", roomPeers: "ピア数: {count}", roomProviding: "提供中", sharingApplied: "mistl に適用済み", sharingPending: "同期待ち" },
  "zh-CN": { bridge: "房间和共享设置会自动注册到 mistl。", syncError: "mistl 同步失败：{error}", syncPending: "正在向 mistl 应用设置…", syncWarning: "mistl：{warning}", roomConnected: "已连接", roomSearching: "连接中", roomOffline: "未连接", roomError: "连接错误", roomPeers: "节点数：{count}", roomProviding: "共享中", sharingApplied: "已应用到 mistl", sharingPending: "等待同步" },
  "zh-TW": { bridge: "房間與分享設定會自動註冊到 mistl。", syncError: "mistl 同步失敗：{error}", syncPending: "正在向 mistl 套用設定…", syncWarning: "mistl：{warning}", roomConnected: "已連線", roomSearching: "連線中", roomOffline: "未連線", roomError: "連線錯誤", roomPeers: "節點數：{count}", roomProviding: "分享中", sharingApplied: "已套用到 mistl", sharingPending: "等待同步" },
};
const CHAT_SETUP_MESSAGES = {
  en: {
    setupConnect: "Add or enable a connection. For HTTP, enter the base URL and an API key if your provider requires one. For a room, enter its room ID.",
    setupChooseModel: "In Tasks, choose a Conversation model or let Conversation follow the Default model.",
    setupReady: "Ready to try Chat with {model} from {provider}.",
    setupBackToChat: "Back to Chat",
  },
  ja: {
    setupConnect: "接続を追加するか、有効にしてください。HTTP ではベース URL と、接続先が要求する場合は API キーを入力します。ルームの場合はルーム ID を入力します。",
    setupChooseModel: "タスクで対話モデルを選ぶか、対話を既定モデルに従うように設定してください。",
    setupReady: "{provider} の {model} でチャットを試せます。",
    setupBackToChat: "チャットに戻る",
  },
  "zh-CN": {
    setupConnect: "添加或启用一个连接。使用 HTTP 时，请填写基础 URL，并在服务商要求时填写 API 密钥。使用房间时，请填写房间 ID。",
    setupChooseModel: "在任务中选择对话模型，或将对话设为使用默认模型。",
    setupReady: "可以使用 {provider} 的 {model} 试聊了。",
    setupBackToChat: "返回聊天",
  },
  "zh-TW": {
    setupConnect: "新增或啟用一個連線。使用 HTTP 時，請填寫基礎 URL，並在服務供應商要求時填寫 API 金鑰。使用房間時，請填寫房間 ID。",
    setupChooseModel: "在任務中選擇對話模型，或將對話設為使用預設模型。",
    setupReady: "可以使用 {provider} 的 {model} 試聊了。",
    setupBackToChat: "返回聊天",
  },
};
export function aiTranslate(lang: Lang) {
  const locale = aiLocale(lang);
  const messages = { ...LLM_SETTINGS_MESSAGES[locale], ...AI_MESSAGES[locale], ...MIST_MESSAGES[locale], ...CHAT_SETUP_MESSAGES[locale] };
  return (key: keyof typeof messages, params: Record<string, string | number> = {}) =>
    messages[key].replace(/\{(\w+)\}/g, (whole, name: string) => name in params ? String(params[name]) : whole);
}
export type AiTranslate = ReturnType<typeof aiTranslate>;
