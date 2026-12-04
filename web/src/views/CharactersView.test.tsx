import { renderToString } from "preact-render-to-string";
import { afterEach, describe, expect, it } from "vitest";
import { getLang, setLang } from "../lib/i18n";
import { checkTcTownExport } from "../lib/tc-town-export";
import { CharactersView, ImportProblemAlert } from "./CharactersView";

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

it("shows no import alert before anything was dropped", () => {
  const html = renderToString(<CharactersView initialCharacters={[]} />);
  expect(html).not.toContain('role="alert"');
});

// Import failures: each common wrong-file case is classified before the file
// reaches the server, and explained inline (role="alert") with a link to the
// quickstart's tc-town steps in the README for the current language.
const VALID_EXPORT = JSON.stringify({
  app: "tc-town",
  version: 1,
  kind: "character",
  characters: [{ id: "c1", sheet: { name: "Mika", persona: "A shopkeeper." } }],
});

const BAD_FILES = {
  notJson: '{"app": "tc-town", "version": 1, "characters": [',
  wrongShape: JSON.stringify({ name: "Mika", persona: "A shopkeeper." }),
  unsupportedVersion: JSON.stringify({ app: "tc-town", version: 3, kind: "character", characters: [] }),
} as const;

describe("checkTcTownExport", () => {
  it("accepts a version 1 tc-town character export", () => {
    const checked = checkTcTownExport(VALID_EXPORT);
    expect(checked).toEqual({ ok: true, data: JSON.parse(VALID_EXPORT) });
  });

  it("rejects text that is not JSON", () => {
    expect(checkTcTownExport(BAD_FILES.notJson)).toEqual({ ok: false, reason: "notJson" });
  });

  it.each([
    ["a bare persona object", BAD_FILES.wrongShape],
    ["another app's export", JSON.stringify({ app: "other", version: 1, characters: [{ sheet: {} }] })],
    ["a non-character tc-town export", JSON.stringify({ app: "tc-town", version: 1, kind: "world", characters: [] })],
    ["characters without a persona sheet", JSON.stringify({ app: "tc-town", version: 1, characters: [{ id: "c1" }] })],
    ["an empty character list", JSON.stringify({ app: "tc-town", version: 1, characters: [] })],
    ["a JSON array", "[]"],
  ])("rejects %s as the wrong shape", (_label, text) => {
    expect(checkTcTownExport(text)).toEqual({ ok: false, reason: "wrongShape" });
  });

  it("reports an unknown export version", () => {
    expect(checkTcTownExport(BAD_FILES.unsupportedVersion)).toEqual({
      ok: false,
      reason: "unsupportedVersion",
      version: "3",
    });
  });
});

describe.each([
  [
    "ja",
    "https://github.com/tik-choco/tc-npc/blob/main/README.ja.md#tc-town-からキャラクターを取り込む",
    "有効なエクスポートの作り方",
    {
      notJson: "JSON として読み込めませんでした",
      wrongShape: "キャラクターエクスポートではありません",
      unsupportedVersion: "バージョン 3 ですが、この tc-npc が読めるのはバージョン 1 です",
    },
  ],
  [
    "en",
    "https://github.com/tik-choco/tc-npc#bring-a-character-from-tc-town",
    "How to make a valid export",
    {
      notJson: "could not be read as JSON",
      wrongShape: "not a tc-town character export",
      unsupportedVersion: "This export is version 3, but this tc-npc reads version 1",
    },
  ],
  [
    "zh",
    "https://github.com/tik-choco/tc-npc/blob/main/README.zh.md#从-tc-town-导入角色",
    "如何生成有效的导出文件",
    {
      notJson: "无法将此文件解析为 JSON",
      wrongShape: "不是 tc-town 角色导出文件",
      unsupportedVersion: "版本为 3，而当前 tc-npc 只能读取版本 1",
    },
  ],
] as const)("import failure alert in %s", (lang, helpUrl, helpLabel, messages) => {
  it.each(Object.keys(BAD_FILES) as Array<keyof typeof BAD_FILES>)(
    "explains %s inline with a quickstart link",
    (reason) => {
      setLang(lang);
      const checked = checkTcTownExport(BAD_FILES[reason]);
      if (checked.ok) throw new Error("expected the file to be rejected");
      expect(checked.reason).toBe(reason);
      const html = renderToString(<ImportProblemAlert problem={checked} />);
      expect(html).toContain('role="alert"');
      expect(html).toContain(messages[reason]);
      expect(html).toContain(`<a href="${helpUrl}" target="_blank" rel="noreferrer">${helpLabel}</a>`);
    },
  );
});
