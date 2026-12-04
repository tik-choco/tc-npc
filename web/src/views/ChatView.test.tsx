import { options } from "preact";
import { renderToString } from "preact-render-to-string";
import { expect, it, vi } from "vitest";
import { translate, type Lang, type MessageKey } from "../lib/i18n";
import { settingsTabFromHash } from "../lib/router";
import { NpcSocket } from "../lib/ws";
import { IDLE_SPEAKING_LEVEL } from "../vrm/level";
import { ChatRecoveryNotice, ChatView, type ChatViewProps } from "./ChatView";

let lang: Lang = "en";

vi.mock("../hooks/useI18n", () => ({
  useI18n: () => ({ lang, t: (key: MessageKey) => translate(lang, key) }),
}));
vi.mock("../components/ChatSidebar", () => ({ ChatSidebar: () => null }));
vi.mock("../components/VrmStage", () => ({ VrmStage: () => null }));

function renderChat(overrides: Partial<ChatViewProps> = {}) {
  return renderToString(
    <ChatView
      entries={[]}
      errors={[]}
      hasProviderError={false}
      pending={false}
      connectionState="open"
      onRetryConnection={vi.fn()}
      version={null}
      character={{ id: "character", name: "Mika" }}
      avatar={null}
      modules={{}}
      affect={null}
      volume={0}
      ttsLines={[]}
      translations={[]}
      voiceActive={false}
      ttsSuspended={null}
      speaking={false}
      speakingLevelRef={{ current: IDLE_SPEAKING_LEVEL }}
      sidebarPanel="voice"
      onSidebarPanelChange={vi.fn()}
      layout="chat"
      onLayoutChange={vi.fn()}
      draft=""
      setDraft={vi.fn()}
      onSend={vi.fn(() => true)}
      onInterrupt={vi.fn()}
      onSuspend={vi.fn()}
      onResume={vi.fn()}
      onVoiceStart={vi.fn()}
      onVoiceStop={vi.fn()}
      {...overrides}
    />,
  );
}

it("keeps the draft while the socket is closing and sends it once on retry", () => {
  class FakeWebSocket {
    static OPEN = 1;
    static CLOSING = 2;
    static instances: FakeWebSocket[] = [];
    readyState = 0;
    send = vi.fn();
    onclose: (() => void) | null = null;
    constructor() {
      FakeWebSocket.instances.push(this);
    }
    close() {}
  }
  const events = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal("WebSocket", FakeWebSocket);
  vi.stubGlobal("location", { protocol: "http:", host: "localhost" });
  vi.stubGlobal("window", { ...events, setTimeout: vi.fn(), clearTimeout: vi.fn() });
  vi.stubGlobal("document", events);

  // Server rendering has no DOM events, so capture the composer's handlers.
  const handlers: { click?: () => void; keydown?: (event: object) => void } = {};
  const previousVNodeHook = options.vnode;
  options.vnode = (vnode) => {
    const props = vnode.props as { class?: string; onClick?: () => void; onKeyDown?: (event: object) => void };
    if (props.class === "chat-send") handlers.click = props.onClick;
    if (vnode.type === "textarea") handlers.keydown = props.onKeyDown;
    previousVNodeHook?.(vnode);
  };

  const socket = new NpcSocket({ onMessage: vi.fn(), onStateChange: vi.fn() });
  try {
    socket.connect();
    const first = FakeWebSocket.instances[0];
    first.readyState = FakeWebSocket.CLOSING;

    const setDraft = vi.fn();
    const props: Partial<ChatViewProps> = {
      draft: "hello",
      setDraft,
      onSend: (text, speaker) => socket.send({ type: "input", text, speaker }),
    };
    renderChat(props);
    handlers.click?.();
    const preventDefault = vi.fn();
    handlers.keydown?.({ key: "Enter", shiftKey: false, isComposing: false, preventDefault });
    expect(preventDefault).toHaveBeenCalled();
    expect(first.send).not.toHaveBeenCalled();
    expect(setDraft).not.toHaveBeenCalled();

    first.onclose?.();
    socket.retryNow();
    const second = FakeWebSocket.instances[1];
    second.readyState = FakeWebSocket.OPEN;
    // Reconnecting alone must not resend anything.
    renderChat(props);
    expect(second.send).not.toHaveBeenCalled();

    handlers.click?.();
    expect(second.send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(second.send.mock.calls[0][0] as string)).toEqual({ type: "input", text: "hello" });
    expect(setDraft).toHaveBeenCalledExactlyOnceWith("");
  } finally {
    socket.close();
    options.vnode = previousVNodeHook;
    vi.unstubAllGlobals();
  }
});

it.each([
  ["ja", "アバター主体","有効なキャラクターにVRMが設定されていません。", "3Dアバターを表示するには、キャラ画面で .vrm ファイルを追加または割り当ててください。"],
  ["en", "Avatar-led", "The active character has no VRM assigned.", "Add or assign a .vrm file in Characters to show a 3D avatar."],
  ["zh", "以头像为主", "当前启用的角色未设置 VRM。", "前往角色页面添加或分配 .vrm 文件，即可显示 3D 头像。"],
] as const)("explains the disabled avatar layout in %s and links to Characters", (locale, label, reason, action) => {
  lang = locale;
  try {
    const avatarOption = (html: string) =>
      html.match(/<button\b[^>]*>[^]*?<\/button>/g)?.find((button) => button.endsWith(`${label}</button>`));

    const html = renderChat();
    const option = avatarOption(html);
    expect(option).toMatch(/\sdisabled(?:\s|>)/);
    expect(option).toContain(`title="${reason}"`);
    const hintId = option?.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(hintId).toBeTruthy();

    const hint = html.match(/<p class="chat-layout-hint" id="([^"]+)">([^]*?)<\/p>/);
    expect(hint?.[1]).toBe(hintId);
    expect(hint?.[2]).toContain(reason);
    expect(hint?.[2]).toContain(`<a href="#/characters">${action}</a>`);

    const withVrm = renderChat({ avatar: { kind: "vrm", file: "mika.vrm" } });
    const enabledOption = avatarOption(withVrm);
    expect(enabledOption).toBeDefined();
    expect(enabledOption).not.toMatch(/\sdisabled(?:\s|>)/);
    expect(enabledOption).not.toContain("aria-describedby");
    expect(withVrm).not.toContain("chat-layout-hint");
  } finally {
    lang = "en";
  }
});

it.each([
  ["ja", "音声モジュールが無効です", "設定で有効にする"],
  ["en", "Speech module is off", "Enable in Settings"],
  ["zh", "语音模块已关闭", "前往设置启用"],
] as const)("explains the disabled voice toggle in %s and links to module settings", (locale, reason, action) => {
  lang = locale;
  try {
    const voiceButton = (html: string) => html.match(/<button\b[^>]*class="chat-voice"[^>]*>/)?.[0];
    const html = renderChat({ modules: { speech: false } });
    const button = voiceButton(html);
    expect(button).toMatch(/\sdisabled(?:\s|>)/);
    const hint = html.match(/<p class="chat-voice-hint" id="([^"]+)">([^]*?)<\/p>/);
    expect(hint?.[1]).toBeTruthy();
    expect(button).toContain(`aria-describedby="${hint?.[1]}"`);
    expect(hint?.[2]).toContain(reason);
    expect(hint?.[2]).toContain(`<a href="#/settings/modules">${action}</a>`);

    const enabled = renderChat({ modules: { speech: true } });
    expect(voiceButton(enabled)).toBeDefined();
    expect(voiceButton(enabled)).not.toMatch(/\sdisabled(?:\s|>)/);
    expect(voiceButton(enabled)).not.toContain("aria-describedby");
    expect(enabled).not.toContain("chat-voice-hint");
  } finally {
    lang = "en";
  }
});

it("includes translated replies in the polite transcript log", () => {
  const text = "Good morning";
  const ts = 1_800_000_000_000;
  const html = renderChat({
    entries: [{ id: 1, kind: "chat", role: "assistant", text, ts }],
    translations: [{
      id: "greeting",
      seq: 2,
      source: "agent",
      original: text,
      translations: { ja: "おはよう", fr: "Bonjour" },
      reversed: false,
      ts,
    }],
  });

  const transcript = html.match(
    /<div class="chat-transcript-wrap">(<div class="chat-transcript"[^>]*>)([\s\S]*?)<\/div><\/div><div class="chat-composer">/,
  );
  expect(transcript?.[1]).toContain('role="log"');
  expect(transcript?.[1]).toContain('aria-live="polite"');
  expect(transcript?.[1]).toContain('aria-relevant="additions"');
  expect(transcript?.[2]).toContain(text);
  expect(transcript?.[2]).toContain('class="chat-translation-text">おはよう</span>');
  expect(transcript?.[2]).toContain('class="chat-translation-text">Bonjour</span>');
});

it.each([
  ["ja", "チャットに再接続しています…", "再試行"],
  ["en", "Reconnecting to chat…", "Retry"],
  ["zh", "正在重新连接聊天…", "重试"],
] as const)("shows the reconnect banner in %s while offline", (locale, notice, retry) => {
  lang = locale;
  try {
    for (const connectionState of ["closed", "connecting"] as const) {
      const html = renderChat({ connectionState });
      const banner = html.match(/<div class="chat-connection-banner" role="status">([^]*?)<\/div>/)?.[1];
      expect(banner).toContain(notice);
      const button = banner?.match(/<button type="button"[^>]*>[^]*?<\/button>/)?.[0];
      expect(button).toContain(`>${retry}</button>`);
      expect(button?.includes(" disabled")).toBe(connectionState === "connecting");
      expect(html).toMatch(/<textarea\b[^>]*\bdisabled\b/);
    }
    expect(renderChat()).not.toContain("chat-connection-banner");
  } finally {
    lang = "en";
  }
});

it.each([
  ["ja", "接続先とチャット用モデルを確認してください。", "AI接続を開く"],
  ["en", "Check the provider connection and selected chat model.", "Open AI connection"],
  ["zh", "请检查服务连接和所选的聊天模型。", "打开 AI 连接"],
] as const)("shows provider recovery in %s while connected", (locale, advice, action) => {
  lang = locale;
  try {
    const error = { id: 1, message: "api error (401): unauthorized", ts: 100 };
    const errors = [error];
    const html = renderChat({ errors, hasProviderError: true });
    const notice = html.match(/<div class="chat-composer-notice" role="status">([^]*?)<\/div>/)?.[1];
    expect(notice).toContain(advice);
    const link = notice?.match(/<a [^>]*href="([^"]+)">([^<]+)<\/a>/);
    expect(link?.[2]).toBe(action);
    expect(settingsTabFromHash(link?.[1] ?? "")).toBe("connection");
    expect(html).not.toContain("chat-connection-banner");

    expect(renderChat({ errors })).not.toContain(advice);
    const disconnected = renderChat({ errors, hasProviderError: true, connectionState: "closed" });
    expect(disconnected).toContain("chat-connection-banner");
    expect(disconnected).not.toContain(advice);
  } finally {
    lang = "en";
  }
});

it.each([
  ["ja", "AI接続を開く", "タスク設定を開く"],
  ["en", "Open AI connection", "Open task settings"],
  ["zh", "打开 AI 连接", "打开任务设置"],
] as const)("keeps one recovery action per problem in %s", (locale, connectionAction, tasksAction) => {
  lang = locale;
  try {
    const noticesIn = (html: string) => html.match(/<div class="chat-composer-notice" role="status">[^]*?<\/div>/g) ?? [];
    const recoveryLink = (notice: string) => notice.match(/<a [^>]*href="([^"]+)">([^<]+)<\/a>/);

    const disabled = noticesIn(renderToString(<ChatRecoveryNotice modelIssue="disabled" providerError />));
    expect(disabled).toHaveLength(1);
    expect(disabled[0]).toContain(translate(locale, "chat.model.disabled"));
    expect(disabled[0]).not.toContain(translate(locale, "chat.model.providerError"));
    expect(recoveryLink(disabled[0])?.slice(1)).toEqual(["#/settings/connection", connectionAction]);

    const unlisted = noticesIn(renderToString(<ChatRecoveryNotice modelIssue="unlisted" providerError />));
    expect(unlisted).toHaveLength(1);
    expect(unlisted[0]).toContain(translate(locale, "chat.model.unlisted"));
    expect(unlisted[0]).not.toContain(translate(locale, "chat.model.providerError"));
    expect(recoveryLink(unlisted[0])?.slice(1)).toEqual(["#/settings/connection/tasks", tasksAction]);

    const providerOnly = noticesIn(renderToString(<ChatRecoveryNotice providerError />));
    expect(providerOnly).toHaveLength(1);
    expect(providerOnly[0]).toContain(translate(locale, "chat.model.providerError"));
    expect(recoveryLink(providerOnly[0])?.slice(1)).toEqual(["#/settings/connection", connectionAction]);

    expect(renderToString(<ChatRecoveryNotice providerError={false} />)).toBe("");
  } finally {
    lang = "en";
  }
});
