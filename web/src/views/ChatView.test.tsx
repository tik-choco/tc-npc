import { renderToString } from "preact-render-to-string";
import { expect, it, vi } from "vitest";
import { translate, type Lang, type MessageKey } from "../lib/i18n";
import { settingsTabFromHash } from "../lib/router";
import { IDLE_SPEAKING_LEVEL } from "../vrm/level";
import { ChatView, type ChatViewProps } from "./ChatView";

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
      onSend={vi.fn()}
      onInterrupt={vi.fn()}
      onSuspend={vi.fn()}
      onResume={vi.fn()}
      onVoiceStart={vi.fn()}
      onVoiceStop={vi.fn()}
      {...overrides}
    />,
  );
}

it("explains the disabled avatar layout and links to Characters", () => {
  const html = renderChat();
  const avatarOption = html.match(/<button\b[^>]*>(?:(?!<\/button>)[\s\S])*Avatar-led<\/button>/)?.[0];
  expect(avatarOption).toMatch(/\sdisabled(?:\s|>)/);
  expect(avatarOption).toContain('title="The active character has no VRM assigned."');
  const hintId = avatarOption?.match(/aria-describedby="([^"]+)"/)?.[1];
  expect(hintId).toBeTruthy();

  const hint = html.match(/<p class="chat-layout-hint" id="([^"]+)">([^]*?)<\/p>/);
  expect(hint?.[1]).toBe(hintId);
  expect(hint?.[2]).toContain("The active character has no VRM assigned.");
  expect(hint?.[2]).toContain("Add a .vrm file or assign an existing one");
  expect(hint?.[2]).toContain('<a href="#/characters">Characters</a>');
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
