import { useLayoutEffect, useRef } from "preact/hooks";
import { expect, it, vi } from "vitest";
import { useGrowOnChange } from "./ChatView";

vi.mock("preact/hooks", async (importOriginal) => ({
  ...await importOriginal<typeof import("preact/hooks")>(),
  useLayoutEffect: vi.fn(),
  useRef: vi.fn(),
}));

it.each([true, false])("respects the reduced-motion preference (reduce: %s)", (reduce) => {
  const matchMedia = vi.fn(() => ({ matches: reduce }));
  vi.stubGlobal("window", { matchMedia });
  try {
    const animate = vi.fn();
    const bubble = {
      animate,
      closest: () => null,
      getBoundingClientRect: vi.fn()
        .mockReturnValueOnce({ width: 100, height: 30 })
        .mockReturnValueOnce({ width: 120, height: 60 }),
    };
    const lastSize = { current: null };
    for (const signature of ["pending", "translated"]) {
      vi.mocked(useRef).mockReturnValueOnce({ current: bubble }).mockReturnValueOnce(lastSize);
      useGrowOnChange(signature);
      vi.mocked(useLayoutEffect).mock.lastCall?.[0]();
    }
    expect(matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
    expect(animate).toHaveBeenCalledTimes(reduce ? 0 : 1);
  } finally {
    vi.unstubAllGlobals();
  }
});
