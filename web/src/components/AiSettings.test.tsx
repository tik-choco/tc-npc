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

function renderSettings(config: ConfigDocument, initialTab: "connection" | "tasks" = "connection") {
  return renderToString(<AiSettings config={config} mutate={() => {}} initialTab={initialTab} />);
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
  expect(renderSettings(overridden)).toContain("In Tasks, choose a Conversation model");
  expect(renderSettings({ ...ready, providers: [{ ...provider, enabled: false }] }))
    .toContain("Add or enable a connection");
});

it.each([
  ["en", "Inherited default: ", "Task assignment: ", "Default fallback (assigned provider disabled): ", "No model resolves for this task."],
  ["ja", "既定モデルを使用：", "タスクに指定したモデルを使用：", "指定した接続が無効のため既定モデルを使用：", "このタスクで使用できるモデルを解決できません。"],
  ["zh", "继承默认模型：", "使用任务指定的模型：", "指定的连接已停用，改用默认模型：", "无法解析此任务的模型。"],
] as const)("shows effective task assignments in %s", (lang, inherited, explicit, fallback, unresolved) => {
  setLang(lang);
  const config = {
    ...ready,
    providers: [
      provider,
      { ...provider, id: "other", label: "Other endpoint" },
      { ...provider, id: "disabled", enabled: false },
    ],
    memory: {
      model_ref: { provider_id: "other", model: "memory-model" },
      embedding_ref: { provider_id: "missing", model: "embedding-model" },
    },
    vision: { model_ref: { provider_id: "other", model: "" } },
    translation: { model_ref: { provider_id: "disabled", model: "translation-model" } },
  };
  const summaries = (doc: ConfigDocument) => Array.from(
    renderSettings(doc, "tasks").matchAll(/<p class="ai-task-assignment[^"]*">([^<]*)<\/p>/g),
    match => match[1],
  );
  const defaultTarget = "default-model · Local endpoint";
  expect(summaries(config)).toEqual([
    inherited + defaultTarget,
    explicit + "memory-model · Other endpoint",
    unresolved,
    unresolved,
    inherited + defaultTarget,
    fallback + defaultTarget,
    inherited + defaultTarget,
    inherited + defaultTarget,
  ]);
  const disabledDefault = { ...config, default_ref: { provider_id: "disabled", model: "default-model" } };
  const states = summaries(disabledDefault);
  expect(states[0]).toBe(unresolved);
  expect(states[5]).toBe(unresolved);
});
