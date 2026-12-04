import { renderToString } from "preact-render-to-string";
import { describe, expect, it, vi } from "vitest";
import { aiTranslate } from "../lib/ai-messages";
import { handleComboboxKey, ModelPickerPanel } from "./RefPicker";

const t = aiTranslate("en");
const provider = { id: "http", label: "Local endpoint", base_url: "https://example.test/v1", models: ["alpha", "beta", "gamma"] };

function renderPanel(value = { providerId: provider.id, model: "beta" }) {
  return renderToString(<ModelPickerPanel providers={[provider]} value={value} recent={[]} label="Conversation"
    t={t} choose={() => {}} close={() => {}} />);
}

function attrs(html: string, tag: RegExp) {
  return [...html.matchAll(tag)].map(match => Object.fromEntries(
    [...match[0].matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value])));
}

function key(name: string, isComposing = false) {
  return { key: name, isComposing, preventDefault: vi.fn(), stopPropagation: vi.fn() };
}

describe("model picker combobox", () => {
  it("exposes the search box as a combobox controlling the model listbox", () => {
    const html = renderPanel();
    const [input] = attrs(html, /<input[^>]*>/g);
    expect(input.role).toBe("combobox");
    expect(input["aria-expanded"]).toBe("true");
    expect(input["aria-autocomplete"]).toBe("list");
    const [list] = attrs(html, /<div[^>]*data-pane="models"[^>]*>/g);
    expect(list.role).toBe("listbox");
    expect(input["aria-controls"]).toBe(list.id);

    const options = attrs(html, /<button[^>]*id="[^"]*-option-\d+"[^>]*>/g);
    expect(options.map(option => option.role)).toEqual(["option", "option", "option"]);
    expect(options.map(option => option["aria-selected"])).toEqual(["false", "true", "false"]);
    // The chosen model starts as the active option.
    expect(input["aria-activedescendant"]).toBe(options[1].id);
    expect(options[1].class).toContain("ai-active");
  });

  it("points at the first model when nothing is chosen yet", () => {
    const html = renderToString(<ModelPickerPanel providers={[provider]} recent={[]} label="Conversation"
      t={t} choose={() => {}} close={() => {}} />);
    const [input] = attrs(html, /<input[^>]*>/g);
    const options = attrs(html, /<button[^>]*id="[^"]*-option-\d+"[^>]*>/g);
    expect(input["aria-activedescendant"]).toBe(options[0].id);
  });

  it("moves the active option with ArrowDown and ArrowUp, staying inside the list", () => {
    const setActive = vi.fn(), commit = vi.fn(), close = vi.fn();
    const down = key("ArrowDown");
    handleComboboxKey(down, { active: 0, count: 3, setActive, commit, close });
    expect(setActive).toHaveBeenLastCalledWith(1);
    expect(down.preventDefault).toHaveBeenCalled();
    handleComboboxKey(key("ArrowDown"), { active: 2, count: 3, setActive, commit, close });
    expect(setActive).toHaveBeenLastCalledWith(2);
    handleComboboxKey(key("ArrowUp"), { active: 2, count: 3, setActive, commit, close });
    expect(setActive).toHaveBeenLastCalledWith(1);
    handleComboboxKey(key("ArrowUp"), { active: 0, count: 3, setActive, commit, close });
    expect(setActive).toHaveBeenLastCalledWith(0);
    expect(commit).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  it("commits the active option with Enter", () => {
    const setActive = vi.fn(), commit = vi.fn(), close = vi.fn();
    const enter = key("Enter");
    handleComboboxKey(enter, { active: 2, count: 3, setActive, commit, close });
    expect(commit).toHaveBeenCalledWith(2);
    expect(enter.preventDefault).toHaveBeenCalled();
    commit.mockClear();
    handleComboboxKey(key("Enter"), { active: -1, count: 0, setActive, commit, close });
    expect(commit).not.toHaveBeenCalled();
  });

  it("leaves Enter to the input method while it is composing", () => {
    const setActive = vi.fn(), commit = vi.fn(), close = vi.fn();
    const enter = key("Enter", true);
    handleComboboxKey(enter, { active: 1, count: 3, setActive, commit, close });
    expect(commit).not.toHaveBeenCalled();
    expect(enter.preventDefault).not.toHaveBeenCalled();
  });

  it("closes with Escape without changing the chosen model", () => {
    const setActive = vi.fn(), commit = vi.fn(), close = vi.fn();
    const escape = key("Escape");
    handleComboboxKey(escape, { active: 1, count: 3, setActive, commit, close });
    expect(close).toHaveBeenCalledTimes(1);
    expect(commit).not.toHaveBeenCalled();
    expect(setActive).not.toHaveBeenCalled();
    expect(escape.stopPropagation).toHaveBeenCalled();
  });
});
