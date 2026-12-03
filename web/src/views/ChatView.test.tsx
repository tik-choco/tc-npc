import { renderToString } from "preact-render-to-string";
import { expect, it, vi } from "vitest";
import { translate, type MessageKey } from "../lib/i18n";
import { IDLE_SPEAKING_LEVEL } from "../vrm/level";
import { ChatView } from "./ChatView";

vi.mock("../hooks/useI18n", () => ({
  useI18n: () => ({ lang: "en", t: (key: MessageKey) => translate("en", key) }),
}));
vi.mock("../components/ChatSidebar", () => ({ ChatSidebar: () => null }));
vi.mock("../components/VrmStage", () => ({ VrmStage: () => null }));

it("explains the disabled avatar layout and links to Characters", () => {
  const html = renderToString(
    <ChatView
      entries={[]}
      errors={[]}
      pending={false}
      connectionState="open"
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
    />,
  );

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
