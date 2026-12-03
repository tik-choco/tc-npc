// Where a Live2D model sits in its stage, and how big it is.
//
// The Live2D counterpart of the VRM stage's camera memory (see VrmStage's
// "Camera memory" section): the `#/avatar` window is set up once and left
// running — a second monitor, a capture source — so the size and position
// the operator dragged the model to must survive a reload. Kept
// dependency-free so the decisions (parsing a stored value, laying a model
// out) can be tested without pixi or a DOM.
//
// Two layers, mirroring VRM's framing + orbit:
// - The **anchor** is the coarse choice made from the window's controls:
//   which edge of the model is pinned to which edge of the stage. `bottom`
//   stands the model on the stage's floor (the usual full-body look), `top`
//   hangs it from the ceiling so a tall model's face fills the frame, and
//   `center` centres it.
// - The **placement** is the fine adjustment made by dragging and scrolling
//   over the model: a scale multiplier and an offset. It is stored per model
//   *and* anchor, because an offset tuned for a model standing on the floor
//   means something different for one hanging from the top.

export type Live2dAnchor = "bottom" | "center" | "top";

export const LIVE2D_ANCHORS: readonly Live2dAnchor[] = ["bottom", "center", "top"];

export interface Live2dPlacement {
  /** Multiplier on the fitted size; 1 = the model fits the stage. */
  scale: number;
  /** Offset as a fraction of the stage's width (+ is right). */
  x: number;
  /** Offset as a fraction of the stage's height (+ is down). */
  y: number;
}

export const DEFAULT_PLACEMENT: Live2dPlacement = { scale: 1, x: 0, y: 0 };

/** Bounds a stored or dragged value is clamped into, so a bad value (old
 *  build, hand edit, a runaway drag) can never put the model somewhere it
 *  can't be dragged back from. */
export const MIN_SCALE = 0.2;
export const MAX_SCALE = 8;
export const MAX_OFFSET = 1.5;

export function isLive2dAnchor(value: unknown): value is Live2dAnchor {
  return value === "bottom" || value === "center" || value === "top";
}

export function nextAnchor(anchor: Live2dAnchor): Live2dAnchor {
  return anchor === "bottom" ? "center" : anchor === "center" ? "top" : "bottom";
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** Clamp every field into range; a non-finite field falls back to its default. */
export function clampPlacement(placement: Live2dPlacement): Live2dPlacement {
  const finite = (value: number, fallback: number) => (Number.isFinite(value) ? value : fallback);
  return {
    scale: clamp(finite(placement.scale, DEFAULT_PLACEMENT.scale), MIN_SCALE, MAX_SCALE),
    x: clamp(finite(placement.x, 0), -MAX_OFFSET, MAX_OFFSET),
    y: clamp(finite(placement.y, 0), -MAX_OFFSET, MAX_OFFSET),
  };
}

/**
 * Read a stored placement. Anything that isn't the expected shape — absent,
 * not JSON, from a different build — yields the default rather than an
 * error, and a well-shaped but out-of-range value is clamped.
 */
export function parsePlacement(raw: string | null): Live2dPlacement {
  if (!raw) return { ...DEFAULT_PLACEMENT };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return { ...DEFAULT_PLACEMENT };
    const record = parsed as Record<string, unknown>;
    const num = (value: unknown, fallback: number) => (typeof value === "number" ? value : fallback);
    return clampPlacement({
      scale: num(record.scale, DEFAULT_PLACEMENT.scale),
      x: num(record.x, DEFAULT_PLACEMENT.x),
      y: num(record.y, DEFAULT_PLACEMENT.y),
    });
  } catch {
    return { ...DEFAULT_PLACEMENT };
  }
}

const PLACEMENT_STORAGE_PREFIX = "tc-npc:live2d-placement:";

export function placementStorageKey(model: string, anchor: Live2dAnchor): string {
  return `${PLACEMENT_STORAGE_PREFIX}${model}:${anchor}`;
}

/** Defensive the same way the other window settings are: localStorage can
 *  throw (private browsing), in which case the default is used. */
export function loadPlacement(model: string, anchor: Live2dAnchor): Live2dPlacement {
  try {
    return parsePlacement(localStorage.getItem(placementStorageKey(model, anchor)));
  } catch {
    return { ...DEFAULT_PLACEMENT };
  }
}

export function savePlacement(model: string, anchor: Live2dAnchor, placement: Live2dPlacement): void {
  try {
    localStorage.setItem(placementStorageKey(model, anchor), JSON.stringify(clampPlacement(placement)));
  } catch {
    // Non-fatal — the placement just won't be remembered next time.
  }
}

/** Where to draw the model: its pixel scale, the point its anchor sits at,
 *  and which point of the model is the anchor (pixi's 0..1 anchor). */
export interface Live2dLayout {
  scale: number;
  x: number;
  y: number;
  anchorX: number;
  anchorY: number;
}

/** Fraction of the stage the fitted model may fill, leaving a small margin. */
const FIT_MARGIN = 0.96;

/**
 * Lay a model of natural size `modelWidth`×`modelHeight` out in a stage of
 * `stageWidth`×`stageHeight`. The model is first fitted (whole model visible,
 * aspect kept), then the placement's scale and offset are applied on top.
 */
export function computeLayout(
  stageWidth: number,
  stageHeight: number,
  modelWidth: number,
  modelHeight: number,
  anchor: Live2dAnchor,
  placement: Live2dPlacement,
): Live2dLayout {
  const safe = clampPlacement(placement);
  const fit =
    modelWidth > 0 && modelHeight > 0 && stageWidth > 0 && stageHeight > 0
      ? Math.min(stageWidth / modelWidth, stageHeight / modelHeight) * FIT_MARGIN
      : 1;
  const anchorY = anchor === "bottom" ? 1 : anchor === "top" ? 0 : 0.5;
  const baseY = anchor === "bottom" ? stageHeight : anchor === "top" ? 0 : stageHeight / 2;
  return {
    scale: fit * safe.scale,
    x: stageWidth / 2 + safe.x * stageWidth,
    y: baseY + safe.y * stageHeight,
    anchorX: 0.5,
    anchorY,
  };
}
