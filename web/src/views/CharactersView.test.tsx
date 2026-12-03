import { renderToString } from "preact-render-to-string";
import { afterEach, expect, it } from "vitest";
import { getLang, setLang } from "../lib/i18n";
import { CharactersView } from "./CharactersView";

const originalLang = getLang();
afterEach(() => setLang(originalLang));

it.each([
  ["ja", "キャラクターがありません", "tc-town でキャラクターを JSON (.json) としてエクスポート", "「ファイルを選択」からそのファイルをインポート"],
  ["en", "No characters yet", "Export a character from tc-town as a JSON (.json) file", "“Choose file” above to import it"],
  ["zh", "还没有角色", "在 tc-town 中将角色导出为 JSON (.json) 文件", "点击上方的「选择文件」导入"],
] as const)("explains how to import a first character in %s", (lang, title, exportHint, importHint) => {
  setLang(lang);
  const html = renderToString(<CharactersView initialCharacters={[]} />);
  expect(html).toContain(`<div class="empty-state-title">${title}</div>`);
  const description = html.match(/<div class="empty-state-description">([^<]*)<\/div>/)?.[1];
  expect(description).toContain(exportHint);
  expect(description).toContain(importHint);
});
