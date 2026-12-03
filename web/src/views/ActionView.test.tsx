import { renderToString } from "preact-render-to-string";
import { expect, it, vi } from "vitest";
import type { ActionSection } from "../lib/config-types";
import { translate, type Lang, type Translate } from "../lib/i18n";
import { ActionView } from "./ActionView";

let action: ActionSection;
let lang: Lang;

vi.mock("../hooks/useConfigDoc", () => ({
  useConfigDoc: () => ({ config: { action }, saveState: "idle", saveError: null, mutate: vi.fn() }),
}));

vi.mock("../hooks/useI18n", () => ({
  useI18n: () => ({ t: ((key, params) => translate(lang, key, params)) satisfies Translate }),
}));

function renderAction() {
  return renderToString(<ActionView position={null} actionLogEntries={[]} onCommand={vi.fn()} />);
}

it.each([
  ["ja", "VRChatのOSC制御はオフです", "「行動 (action)」をオン", "設定"],
  ["en", "VRChat OSC control is off", "turn on Action (action)", "Settings"],
  ["zh", "VRChat 的 OSC 控制已关闭", "开启「行动 (action)」", "设置"],
] as const)("explains how to enable OSC control in %s", (language, title, instruction, settings) => {
  lang = language;
  action = { enabled: false, locations: [], routes: [] };

  const html = renderAction();
  expect(html).toContain(title);
  expect(html).toContain(instruction);
  expect(html).toContain(`href="#/settings/modules">${settings}</a>`);
});

it.each([
  { locations: [{ name: "Lobby", x: 0, y: 0, heading: 0 }] },
  { routes: [{ name: "Lobby" }] },
] satisfies ActionSection[])("shows saved Action data when OSC control is off (%j)", (data) => {
  lang = "en";
  action = { enabled: false, ...data };

  const html = renderAction();
  expect(html).toContain("Lobby");
  expect(html).not.toContain('href="#/settings/modules"');
});

it("shows the map when OSC control is enabled", () => {
  lang = "en";
  action = { enabled: true };

  const html = renderAction();
  expect(html).toContain('class="action-map-card"');
  expect(html).not.toContain('href="#/settings/modules"');
});
