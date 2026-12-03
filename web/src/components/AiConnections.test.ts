import type { VNode } from "preact";
import { useRef, useState } from "preact/hooks";
import { expect, it, vi } from "vitest";
import { CommitField } from "./AiConnections";

vi.mock("../hooks/useI18n", () => ({ useI18n: () => ({ lang: "en" }) }));
vi.mock("preact/hooks", async importOriginal => {
  const hooks = await importOriginal<typeof import("preact/hooks")>();
  return { ...hooks, useEffect: vi.fn(), useId: () => "field-error", useRef: vi.fn(), useState: vi.fn() };
});

it("describes the input with its rejected commit message and announces it as an alert", () => {
  vi.useFakeTimers();
  try {
    const message = "Enter a valid base URL.";
    const commit = vi.fn(() => message);
    let error = "";
    const renderField = () => {
      vi.mocked(useRef).mockReturnValueOnce({ current: undefined }).mockReturnValueOnce({ current: false });
      vi.mocked(useState)
        .mockReturnValueOnce(["invalid", vi.fn()])
        .mockReturnValueOnce([error, (value: string) => { error = value; }])
        .mockReturnValueOnce([false, vi.fn()]);
      return CommitField({ label: "Base URL", value: "", commit }).props.children as VNode[];
    };

    const [, input] = renderField();
    expect(input.props["aria-describedby"]).toBeUndefined();
    // Preact's compatibility layer maps onBlur to focusout.
    input.props.onfocusout({ currentTarget: { value: "invalid" } });
    expect(commit).toHaveBeenCalledWith("invalid");

    const [, invalidInput, feedback] = renderField();
    expect(invalidInput.props["aria-invalid"]).toBe(true);
    expect(invalidInput.props["aria-describedby"]).toBeTruthy();
    expect(feedback.props.id).toBe(invalidInput.props["aria-describedby"]);
    expect(feedback.props.role).toBe("alert");
    expect(feedback.props.children).toBe(message);
  } finally {
    vi.useRealTimers();
  }
});
