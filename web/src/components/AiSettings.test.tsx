import { renderToString } from "preact-render-to-string";
import { afterEach, expect, it } from "vitest";
import { getLang, setLang } from "../lib/i18n";
import type { ConfigDocument } from "../lib/types";
import { AiSettings } from "./AiSettings";

const initialLang = getLang();
afterEach(() => setLang(initialLang));

const provider = { id: "http", label: "Local endpoint", base_url: "https://example.test/v1" };
const connected = { providers: [provider] };
const ready = { ...connected, default_ref: { provider_id: provider.id, model: "default-model" } };

function renderSettings(config: ConfigDocument) {
  return renderToString(<AiSettings config={config} mutate={() => {}} initialTab="connection" />);
}

it.each([
  ["en", "Add or enable a connection", "In Tasks, choose a Conversation model", "Ready to try Chat with default-model from Local endpoint.", "Back to Chat"],
  ["ja", "接続を追加するか、有効にしてください", "タスクで対話モデルを選ぶ", "Local endpoint の default-model でチャットを試せます。", "チャットに戻る"],
  ["zh", "添加或启用一个连接", "在任务中选择对话模型", "可以使用 Local endpoint 的 default-model 试聊了。", "返回聊天"],
] as const)("guides Chat setup in %s", (lang, connect, choose, complete, back) => {
  setLang(lang);

  const empty = renderSettings({ providers: [] });
  expect(empty).toContain(connect);
  expect(empty).not.toContain('href="#/chat"');

  const unselected = renderSettings(connected);
  expect(unselected).toContain(choose);
  expect(unselected).not.toContain('href="#/chat"');

  const configured = renderSettings(ready);
  expect(configured).toContain(complete);
  const href = configured.match(new RegExp('<a [^>]*href="([^"]+)"[^>]*>' + back + '</a>'))?.[1];
  expect(href).toBe("#/chat");
});

it("shows the effective Conversation model and follows Chat's disabled-provider fallback", () => {
  setLang("en");
  const overridden = {
    ...ready,
    talk: { model_ref: { provider_id: "override", model: "conversation-model" } },
  };
  const override = { ...provider, id: "override" };
  expect(renderSettings({ ...overridden, providers: [provider, override] }))
    .toContain("Ready to try Chat with conversation-model");
  expect(renderSettings({ ...overridden, providers: [provider, { ...override, enabled: false }] }))
    .toContain("Ready to try Chat with default-model");
  expect(renderSettings({ ...ready, providers: [{ ...provider, enabled: false }] }))
    .toContain("Add or enable a connection");
});
