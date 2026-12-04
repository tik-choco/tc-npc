import type { VNode } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { expect, it, vi } from "vitest";
import type { Lang } from "../lib/i18n";
import { CommitField } from "./AiConnections";

const locale = vi.hoisted(() => ({ lang: "en" as Lang }));
vi.mock("../hooks/useI18n", () => ({ useI18n: () => locale }));
vi.mock("preact/hooks", async importOriginal => {
  const hooks = await importOriginal<typeof import("preact/hooks")>();
  return { ...hooks, useEffect: vi.fn(), useId: () => "field-error", useRef: vi.fn(), useState: vi.fn() };
});

function setup(commit: (value: string) => string | void, lang: Lang = "en") {
  locale.lang = lang;
  let value = "original";
  let edit: { text: string; base: string } | null = null;
  let error = "";
  let saved = false;
  const button = { focus: vi.fn() };
  const saveButton = { current: null as typeof button | null };
  const cancelled = { current: false };

  function renderField() {
    let effect: (() => void) | undefined;
    vi.mocked(useEffect).mockImplementationOnce(callback => { effect = callback; });
    vi.mocked(useRef).mockReturnValueOnce(saveButton).mockReturnValueOnce(cancelled);
    vi.mocked(useState)
      .mockReturnValueOnce([edit, (next: typeof edit) => { edit = next; }])
      .mockReturnValueOnce([error, (next: string) => { error = next; }])
      .mockReturnValueOnce([saved, (next: boolean) => { saved = next; }]);
    const [, input, save, feedback, conflict, load] = CommitField({ label: "Base URL", value, commit }).props.children as
      [VNode, VNode, VNode | false, VNode | false, VNode | false, VNode | false];
    effect?.();
    saveButton.current = save ? button : null;
    return { input, save: save || undefined, feedback: feedback || undefined, conflict, load };
  }

  return {
    renderField,
    receive(next: string) {
      value = next;
      return renderField();
    },
    edit(next: string) {
      renderField().input.props.oninput({ currentTarget: { value: next } });
    },
    activateSave() {
      const { input, save } = renderField();
      // Preact's compatibility layer maps onBlur to focusout.
      button.focus.mockImplementationOnce(() => {
        input.props.onfocusout({ currentTarget: { value: input.props.value }, relatedTarget: button });
      });
      save!.props.onClick({ currentTarget: button });
      expect(button.focus).toHaveBeenCalled();
    },
    keyDown(key: string) {
      const { input } = renderField();
      const currentTarget = {
        value: input.props.value,
        blur: () => input.props.onfocusout({ currentTarget, relatedTarget: null }),
      };
      input.props.onKeyDown({ key, currentTarget, stopPropagation: vi.fn() });
    },
  };
}

it("saves once when activating Save blurs the input and keeps confirmation until the next edit", () => {
  vi.useFakeTimers();
  try {
    const commit = vi.fn();
    const field = setup(commit);
    expect(field.renderField().save).toBeUndefined();
    field.edit("changed");
    expect(field.renderField().save?.props.children).toBe("Save");
    field.activateSave();
    expect(commit).toHaveBeenCalledExactlyOnceWith("changed");
    expect(field.renderField().save).toBeUndefined();
    expect(field.renderField().feedback?.props.role).toBe("status");
    vi.advanceTimersByTime(10_000);
    expect(field.renderField().feedback?.props.role).toBe("status");
    field.edit("another change");
    expect(field.renderField().feedback).toBeUndefined();
    expect(field.renderField().save).toBeDefined();
  } finally {
    vi.useRealTimers();
  }
});

it("retains a rejected draft and describes the input with the field alert", () => {
  const message = "Enter a valid base URL.";
  const commit = vi.fn(() => message);
  const field = setup(commit);
  field.edit("invalid");
  field.activateSave();
  expect(commit).toHaveBeenCalledExactlyOnceWith("invalid");
  const { input, save, feedback } = field.renderField();
  expect(input.props.value).toBe("invalid");
  expect(save).toBeDefined();
  expect(input.props["aria-invalid"]).toBe(true);
  expect(input.props["aria-describedby"]).toBeTruthy();
  expect(feedback?.props.id).toBe(input.props["aria-describedby"]);
  expect(feedback?.props.role).toBe("alert");
  expect(feedback?.props.children).toBe(message);
});

it("commits on blur and Enter and discards the draft on Escape", () => {
  const commit = vi.fn();
  const blurred = setup(commit);
  blurred.edit("blurred");
  blurred.renderField().input.props.onfocusout({ currentTarget: { value: "blurred" }, relatedTarget: null });
  expect(commit).toHaveBeenCalledExactlyOnceWith("blurred");

  commit.mockClear();
  const keyboard = setup(commit);
  keyboard.edit("discarded");
  keyboard.keyDown("Escape");
  expect(commit).not.toHaveBeenCalled();
  expect(keyboard.renderField().input.props.value).toBe("original");
  expect(keyboard.renderField().save).toBeUndefined();
  keyboard.edit("entered");
  keyboard.keyDown("Enter");
  expect(commit).toHaveBeenCalledExactlyOnceWith("entered");
});

it.each([
  ["ja", "保存"],
  ["en", "Save"],
  ["zh", "保存"],
] as const)("renders the Save label in %s", (lang, label) => {
  const field = setup(vi.fn(), lang);
  field.edit("changed");
  expect(field.renderField().save?.props.children).toBe(label);
});

it("keeps the draft across saved updates and writes it only when explicitly saved", () => {
  const commit = vi.fn();
  const field = setup(commit);
  field.edit("my draft");
  const { input, save, conflict } = field.receive("new saved value");
  expect(input.props.value).toBe("my draft");
  expect(save?.props.children).toBe("Save draft");
  expect(conflict && conflict.props.role).toBe("status");
  input.props.onfocusout({ currentTarget: { value: "my draft" }, relatedTarget: null });
  field.keyDown("Enter");
  expect(commit).not.toHaveBeenCalled();
  field.activateSave();
  expect(commit).toHaveBeenCalledExactlyOnceWith("my draft");
  expect(field.renderField().conflict).toBe(false);
});

it("loads the latest saved value without committing and follows later clean updates", () => {
  const commit = vi.fn();
  const field = setup(commit);
  expect(field.receive("clean update").input.props.value).toBe("clean update");
  field.edit("my draft");
  field.receive("first conflict");
  const { load } = field.receive("latest conflict");
  expect(load && load.props.children).toBe("Load latest value");
  if (load) load.props.onClick();
  expect(field.renderField().input.props.value).toBe("latest conflict");
  expect(field.renderField().conflict).toBe(false);
  expect(field.receive("another update").input.props.value).toBe("another update");
  expect(commit).not.toHaveBeenCalled();
});
