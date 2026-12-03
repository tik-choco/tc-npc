import { renderToString } from "preact-render-to-string";
import { afterEach, expect, it } from "vitest";
import { getLang, setLang } from "../lib/i18n";
import { StatusPanel, type StatusPanelProps } from "./StatusPanel";

const initialLang = getLang();
afterEach(() => setLang(initialLang));

const props = {
  connectionState: "open",
  version: null,
  character: null,
  modules: {},
} satisfies Omit<StatusPanelProps, "affect">;

it.each([
  ["ja", "話しかけると、最初の返事のあとに相手への親しみや気分がここに表示されます。"],
  ["en", "Start a conversation to see how familiar the character feels with you and what mood they’re in after their first reply."],
  ["zh", "和角色聊聊天，收到第一条回复后，这里会显示角色对你的熟悉程度和当时的心情。"],
] as const)("shows the %s empty state only before the first reading", (lang, message) => {
  setLang(lang);
  expect(renderToString(<StatusPanel {...props} affect={null} />)).toContain(message);

  const html = renderToString(
    <StatusPanel
      {...props}
      affect={{
        ts: 0,
        familiarity: 0.5,
        closing: false,
        inviteCaution: false,
        partner: null,
        partnerKnown: false,
        partnerSwitched: false,
        partnerAway: false,
        drives: [],
      }}
    />,
  );

  expect(html).not.toContain(message);
  expect(html).toContain("50%");
});

it.each([
  ["ja", "マイクの音声認識と返答の読み上げ。", "設定で有効にする"],
  ["en", "Transcribes microphone input and reads replies aloud.", "Enable in Settings"],
  ["zh", "识别麦克风输入并朗读回复。", "前往设置启用"],
] as const)("shows a disabled module's hint and Settings link in %s", (lang, hint, link) => {
  setLang(lang);
  const html = renderToString(<StatusPanel {...props} modules={{ speech: false }} affect={null} />);

  expect(html).toContain(hint);
  expect(html).toContain(`<a href="#/settings">${link}</a>`);
});

it("omits the hint and Settings link for an enabled module", () => {
  const html = renderToString(<StatusPanel {...props} modules={{ speech: true }} affect={null} />);

  expect(html).toContain('class="status-module-dot is-on"');
  expect(html).not.toContain("status-module-hint");
  expect(html).not.toContain('href="#/settings"');
});

it("keeps the empty state when no modules are reported", () => {
  setLang("en");
  const html = renderToString(<StatusPanel {...props} affect={null} />);

  expect(html).toContain("No module info received yet");
  expect(html).not.toContain('href="#/settings"');
});
