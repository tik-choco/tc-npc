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

const affect = {
  ts: 0,
  familiarity: 0.5,
  closing: false,
  inviteCaution: false,
  partner: "Alex",
  partnerKnown: false,
  partnerSwitched: false,
  partnerAway: false,
  drives: [{ key: "dopamine", level: 0.6, base: 0.3 }],
} satisfies NonNullable<StatusPanelProps["affect"]>;

it.each([
  [
    "ja",
    "話しかけると、最初の返事のあとに相手への親しみや気分がここに表示されます。",
    "キャラクターが会話相手にどれだけ慣れているかを示します。",
    "普段の状態から大きく変化し、いまの返事に影響している気分の要素です。",
  ],
  [
    "en",
    "Start a conversation to see how familiar the character feels with you and what mood they’re in after their first reply.",
    "How familiar the character feels with their conversation partner.",
    "Mood changes that are large enough to shape the reply appear here.",
  ],
  [
    "zh",
    "和角色聊聊天，收到第一条回复后，这里会显示角色对你的熟悉程度和当时的心情。",
    "表示角色对当前聊天对象的熟悉程度。",
    "这里显示与平时相比变化较大、正在影响回复的情绪因素。",
  ],
] as const)("shows the guidance and populated readings in %s", (lang, message, familiarity, mood) => {
  setLang(lang);
  const empty = renderToString(<StatusPanel {...props} affect={null} />);
  expect(empty).toContain(message);
  expect(empty).not.toContain(familiarity);
  expect(empty).not.toContain(mood);

  const html = renderToString(<StatusPanel {...props} affect={affect} />);
  expect(html).not.toContain(message);
  expect(html).toContain(familiarity);
  expect(html).toContain(mood);
  expect(html).toContain("50%");
  expect(html).toContain("+30%");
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
