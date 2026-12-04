import { renderToString } from "preact-render-to-string";
import { afterEach, expect, it } from "vitest";
import { getLang, setLang } from "../lib/i18n";
import type { MemoryDocument } from "../lib/types";
import { BrainView } from "./BrainView";

const originalLang = getLang();
const emptyMemory: MemoryDocument = { shortTerm: "", longTerm: [] };
afterEach(() => setLang(originalLang));

function renderBrain(memory = emptyMemory, peopleCount = 0) {
  return renderToString(
    <BrainView
      affect={null}
      affectHistory={[]}
      memoryVersion={0}
      peopleVersion={0}
      initialData={{ memory, peopleCount }}
    />,
  );
}

it.each([
  ["ja", "まだ記憶や人物の記録がありません", "まずはチャットで話しかけてみましょう。", "人物の記録は「人物」タブに表示されます。"],
  ["en", "No memories or people records yet", "Start chatting with your character.", "people records will appear in the People tab."],
  ["zh", "还没有记忆或人物记录", "先和角色聊聊天吧。", "人物记录会显示在「人物」标签页。"],
] as const)("explains how memories and people records appear in %s", (lang, title, hint, people) => {
  setLang(lang);
  const html = renderBrain();
  expect(html).toContain(title);
  expect(html).toContain(hint);
  expect(html).toContain(people);
});

it.each([
  { memory: { ...emptyMemory, shortTerm: "A saved summary" }, peopleCount: 0 },
  {
    memory: {
      ...emptyMemory,
      longTerm: [{ docId: "1", text: "A saved memory", createdAt: "2026-01-01", personId: "" }],
    },
    peopleCount: 0,
  },
  { memory: emptyMemory, peopleCount: 1 },
])("hides the chat hint when a record exists (%j)", ({ memory, peopleCount }) => {
  setLang("en");
  const html = renderBrain(memory, peopleCount);
  expect(html).not.toContain("No memories or people records yet");
  expect(html).not.toContain("Start chatting with your character.");
});
