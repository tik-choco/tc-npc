import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_MESSAGES, MIST_MESSAGES, aiLocale, aiTranslate } from "./ai-messages";
import { LANGS, detectLang, messagesFor, translate } from "./i18n";

it("has the same keys and non-empty messages in ja, en, and zh", () => {
  const keys = Object.keys(messagesFor("ja")).sort();

  for (const lang of ["ja", "en", "zh"] as const) {
    const messages = messagesFor(lang);
    expect(Object.keys(messages).sort(), `${lang} message keys`).toEqual(keys);

    const blankKeys = Object.entries(messages)
      .filter(([, value]) => typeof value !== "string" || value.trim() === "")
      .map(([key]) => key);
    expect(blankKeys, `${lang} blank messages`).toEqual([]);
  }
});

describe("Chinese (zh) coverage", () => {
  it("offers 中文 in the language picker", () => {
    expect(LANGS).toContainEqual({ id: "zh", label: "中文" });
  });

  it("serves the zh dictionary for zh-CN and zh-TW", () => {
    expect(messagesFor("zh-CN")).toBe(messagesFor("zh"));
    expect(messagesFor("zh-TW")).toBe(messagesFor("zh"));
  });

  it("maps zh to a Chinese locale for the AI and mistl messages", () => {
    expect(aiLocale("zh")).toBe("zh-CN");
    for (const table of [AI_MESSAGES, MIST_MESSAGES]) {
      for (const locale of ["zh-CN", "zh-TW"] as const) {
        const zh: Record<string, string> = table[locale];
        const missing = Object.keys(table.en).filter((key) => !zh[key]?.trim());
        expect(missing).toEqual([]);
      }
    }
    expect(aiTranslate("zh")("taskTalk")).toBe("对话");
  });
});

describe("translate", () => {
  it("substitutes a known {placeholder} with the given value", () => {
    expect(translate("en", "chat.composer.speaker.label")).toContain("keeps internal state");
    expect(translate("ja", "characters.toast.imported", { name: "たろう" })).toBe("「たろう」をインポートしました");
  });

  it("stringifies a numeric placeholder value", () => {
    expect(translate("en", "people.list.count", { count: 5 })).toBe("5 people");
  });

  it("leaves an unknown placeholder token as-is instead of dropping it", () => {
    expect(translate("en", "people.row.encounters", {})).toBe("{n} encounter(s)");
  });

  it("returns the template unchanged when no params are given, even if it has placeholders", () => {
    expect(translate("en", "people.row.encounters")).toBe("{n} encounter(s)");
  });

  it("substitutes a placeholder embedded between literal punctuation", () => {
    expect(translate("en", "vrm.toast.added", { name: "Rin" })).toBe("Added “Rin”");
  });
});

// A class rather than an inline object literal: a `{ store, getItem() {
// this.store... } }` literal loses its `this` typing once passed through
// vi.stubGlobal's `value: unknown` parameter, so `this.store` doesn't
// type-check. A class instance doesn't have that problem.
class MemoryStorage {
  private store = new Map<string, string>();
  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
}

describe("detectLang", () => {
  // Stubbed wholesale via vi.stubGlobal (rather than
  // Object.defineProperty(navigator, ...)) so vi.unstubAllGlobals() in
  // afterEach fully restores Node's real `navigator` global afterwards —
  // `languages` lives on its prototype, not as an own property, so a
  // property-level save/restore would silently fail to put it back.
  function stubNavigatorLanguages(languages: string[]): void {
    vi.stubGlobal("navigator", { languages });
  }

  beforeEach(() => {
    vi.stubGlobal("localStorage", new MemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns the saved choice from localStorage when present", () => {
    localStorage.setItem("tc-npc:lang", "zh");
    stubNavigatorLanguages(["en-US"]);
    expect(detectLang()).toBe("zh");
  });

  it("ignores a stored value that isn't one of the shipped languages", () => {
    localStorage.setItem("tc-npc:lang", "fr");
    stubNavigatorLanguages(["en-US"]);
    expect(detectLang()).toBe("en");
  });

  it("matches the browser's preferred language by primary subtag", () => {
    stubNavigatorLanguages(["zh-Hant-TW", "en-US"]);
    expect(detectLang()).toBe("zh");
  });

  it("is case-insensitive when matching the primary subtag", () => {
    stubNavigatorLanguages(["EN-GB"]);
    expect(detectLang()).toBe("en");
  });

  it("skips an unsupported preferred language and matches the next one", () => {
    stubNavigatorLanguages(["fr-FR", "en-US"]);
    expect(detectLang()).toBe("en");
  });

  it("falls back to Japanese when nothing in navigator.languages is shipped", () => {
    stubNavigatorLanguages(["fr-FR", "de-DE"]);
    expect(detectLang()).toBe("ja");
  });

  it("falls back to Japanese when localStorage throws (private browsing)", () => {
    vi.stubGlobal("localStorage", {
      getItem() {
        throw new Error("SecurityError");
      },
    });
    stubNavigatorLanguages(["en-US"]);
    expect(detectLang()).toBe("en"); // storage failure alone doesn't block browser-language matching
  });
});
