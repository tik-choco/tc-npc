// Unit tests for lib/live2d-placement.ts: the stored size/position of a
// Live2D model, and the layout math that turns it into pixels.
import { describe, expect, it } from "vitest";
import {
  computeLayout,
  DEFAULT_PLACEMENT,
  MAX_OFFSET,
  MAX_SCALE,
  MIN_SCALE,
  nextAnchor,
  parsePlacement,
  placementStorageKey,
} from "./live2d-placement";

describe("parsePlacement", () => {
  it("round-trips a stored placement", () => {
    expect(parsePlacement(JSON.stringify({ scale: 1.5, x: 0.1, y: -0.2 }))).toEqual({ scale: 1.5, x: 0.1, y: -0.2 });
  });

  // The window is set up once and left running: a bad stored value must
  // never leave it with a model it can't show or drag back.
  it("falls back to the default for anything that isn't a placement", () => {
    for (const raw of [null, "", "not json", "42", "null", "[]"]) {
      expect(parsePlacement(raw)).toEqual(DEFAULT_PLACEMENT);
    }
  });

  it("clamps out-of-range and fills in missing or mistyped fields", () => {
    expect(parsePlacement(JSON.stringify({ scale: 1000, x: -99, y: 99 }))).toEqual({
      scale: MAX_SCALE,
      x: -MAX_OFFSET,
      y: MAX_OFFSET,
    });
    expect(parsePlacement(JSON.stringify({ scale: 0 }))).toEqual({ scale: MIN_SCALE, x: 0, y: 0 });
    expect(parsePlacement(JSON.stringify({ scale: "2", x: 0.3 }))).toEqual({ scale: 1, x: 0.3, y: 0 });
  });
});

describe("placementStorageKey", () => {
  // Like the VRM camera (per model and framing), an offset tuned for one
  // anchor means something else under another.
  it("is separate per model and per anchor", () => {
    expect(placementStorageKey("rin", "bottom")).not.toBe(placementStorageKey("rin", "top"));
    expect(placementStorageKey("rin", "bottom")).not.toBe(placementStorageKey("mao", "bottom"));
  });
});

describe("nextAnchor", () => {
  it("cycles through every anchor and back", () => {
    expect(nextAnchor("bottom")).toBe("center");
    expect(nextAnchor("center")).toBe("top");
    expect(nextAnchor("top")).toBe("bottom");
  });
});

describe("computeLayout", () => {
  it("fits the whole model and stands it on the floor by default", () => {
    const layout = computeLayout(800, 600, 1000, 2000, "bottom", DEFAULT_PLACEMENT);
    // Height is the tighter fit: 600 / 2000, less the margin.
    expect(layout.scale).toBeCloseTo(0.3 * 0.96);
    expect(layout.x).toBe(400);
    expect(layout.y).toBe(600);
    expect(layout.anchorX).toBe(0.5);
    expect(layout.anchorY).toBe(1);
  });

  it("pins the top or centre for the other anchors", () => {
    const top = computeLayout(800, 600, 1000, 2000, "top", DEFAULT_PLACEMENT);
    expect(top.y).toBe(0);
    expect(top.anchorY).toBe(0);
    const center = computeLayout(800, 600, 1000, 2000, "center", DEFAULT_PLACEMENT);
    expect(center.y).toBe(300);
    expect(center.anchorY).toBe(0.5);
  });

  it("applies the placement's scale and offset on top of the fit", () => {
    const layout = computeLayout(800, 600, 1000, 2000, "bottom", { scale: 2, x: 0.25, y: -0.5 });
    expect(layout.scale).toBeCloseTo(0.3 * 0.96 * 2);
    expect(layout.x).toBe(400 + 200);
    expect(layout.y).toBe(600 - 300);
  });

  it("does not divide by zero before the model or stage has a size", () => {
    const layout = computeLayout(0, 0, 0, 0, "bottom", DEFAULT_PLACEMENT);
    expect(Number.isFinite(layout.scale)).toBe(true);
  });
});
