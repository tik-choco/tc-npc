// Imperative "put a Live2D model on this element" entry point.
//
// The Live2D counterpart of vrm/mount.ts, and the same kind of code-splitting
// boundary: pixi.js and pixi-live2d-display are imported statically here and
// nowhere else, and this module is reached only through a dynamic `import()`
// from components/Live2dStage.tsx — so a session that never shows a Live2D
// avatar never downloads either library.
//
// Must not be imported before the Cubism Core is on the page (see
// live2d/core.ts): pixi-live2d-display's Cubism 4 build checks for the Core
// as soon as it is evaluated.
//
// What the model does on its own is left to the model: its `Idle` motion
// group loops whenever nothing else is playing, and blinking and breathing
// come from the parameters its settings name (pixi-live2d-display drives all
// three from the `.model3.json`). This module adds only what tc-npc knows
// and the model can't: the mouth follows the NPC's voice loudness, and the
// face wears an expression matching the NPC's current emotion.
import { Application, Ticker, type DisplayObject } from "pixi.js";
import { Live2DModel } from "pixi-live2d-display/cubism4";
import type { EmotionName } from "../vrm/animation";
import type { SpeakingLevelReading } from "../vrm/level";
import { createMouthFollower } from "../lib/mouth";
import { pickExpressionForEmotion } from "../lib/live2d-expression";
import { computeLayout, type Live2dAnchor, type Live2dPlacement } from "../lib/live2d-placement";

/** Same cap as the VRM canvas: detail past 2x isn't visible on a face. */
const MAX_PIXEL_RATIO = 2;

/** Mouth parameter used when the model doesn't declare a LipSync group. */
const DEFAULT_MOUTH_PARAMETER = "ParamMouthOpenY";

let tickerRegistered = false;

export interface MountLive2dOptions {
  /** URL of the model's `.model3.json`; everything else resolves from it. */
  url: string;
  anchor: Live2dAnchor;
  placement: Live2dPlacement;
  /** Read every frame — true while the NPC's voice is audible. */
  getSpeaking: () => boolean;
  /** Read every frame — the latest loudness reading. */
  getSpeakingLevel: () => SpeakingLevelReading;
  /** Read every frame — the emotion to show. */
  getEmotion: () => EmotionName | null;
}

export interface MountedLive2d {
  /** Re-lay the model out after the anchor or placement changed. */
  setLayout(anchor: Live2dAnchor, placement: Live2dPlacement): void;
  /** The model's expression names, for diagnostics. */
  expressionNames: readonly string[];
  /** Stop rendering and free the model, the renderer and the canvas. */
  dispose(): void;
}

// The slice of pixi-live2d-display's internals this module touches, typed
// locally and read defensively: these are not all part of its documented
// API, and a model that lacks one of them should lose that one feature
// rather than fail to load.
interface CoreModelLike {
  setParameterValueById?(id: string, value: number, weight?: number): void;
}
interface ExpressionManagerLike {
  definitions?: ReadonlyArray<{ Name?: string; name?: string }>;
  resetExpression?(): void;
}
interface InternalModelLike {
  coreModel?: CoreModelLike;
  settings?: { groups?: ReadonlyArray<{ Name?: string; Ids?: readonly string[] }> };
  motionManager?: { expressionManager?: ExpressionManagerLike };
  on?(event: string, listener: () => void): void;
  off?(event: string, listener: () => void): void;
}

function mouthParameters(internal: InternalModelLike): string[] {
  const lipSync = internal.settings?.groups?.find((group) => group.Name === "LipSync");
  const ids = (lipSync?.Ids ?? []).filter((id) => typeof id === "string" && id.length > 0);
  return ids.length > 0 ? [...ids] : [DEFAULT_MOUTH_PARAMETER];
}

function expressionNamesOf(internal: InternalModelLike): string[] {
  const definitions = internal.motionManager?.expressionManager?.definitions ?? [];
  return definitions
    .map((definition) => definition.Name ?? definition.name ?? "")
    .filter((name) => name.length > 0);
}

/**
 * Load the model at `options.url` and draw it into `container` until the
 * returned handle is disposed. Rejects if the model can't be loaded; nothing
 * is left in `container` in that case.
 */
export async function mountLive2d(container: HTMLElement, options: MountLive2dOptions): Promise<MountedLive2d> {
  if (!tickerRegistered) {
    Live2DModel.registerTicker(Ticker);
    tickerRegistered = true;
  }

  // `autoInteract: false`: the stage's own pointer gestures move and scale
  // the model, so it must not also turn to follow (or react to) the cursor.
  const model = await Live2DModel.from(options.url, { autoInteract: false });

  const width = Math.max(1, container.clientWidth);
  const height = Math.max(1, container.clientHeight);
  // A transparent canvas, like the VRM stage's, so the page or a chroma-key
  // backdrop shows through around the model.
  const app = new Application({
    width,
    height,
    backgroundAlpha: 0,
    antialias: true,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO),
  });
  const canvas = app.view as HTMLCanvasElement;
  canvas.className = "live2d-stage-canvas";
  container.appendChild(canvas);
  app.stage.addChild(model as unknown as DisplayObject);

  // Natural size, read while the model is still at scale 1.
  const naturalWidth = model.width || 1;
  const naturalHeight = model.height || 1;
  let anchor = options.anchor;
  let placement = options.placement;
  const layout = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w === 0 || h === 0) return;
    const l = computeLayout(w, h, naturalWidth, naturalHeight, anchor, placement);
    model.anchor.set(l.anchorX, l.anchorY);
    model.scale.set(l.scale);
    model.position.set(l.x, l.y);
  };
  layout();

  const observer = new ResizeObserver(() => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w === 0 || h === 0) return;
    app.renderer.resize(w, h);
    layout();
  });
  observer.observe(container);

  const internal = model.internalModel as unknown as InternalModelLike;
  const mouthIds = mouthParameters(internal);
  const expressionNames = expressionNamesOf(internal);

  // The mouth is written after the model's own motions and expressions have
  // been applied for the frame, and before the parameters are committed —
  // otherwise an idle motion that animates the mouth would overwrite it.
  const mouth = createMouthFollower();
  let lastMouthTime = performance.now();
  const applyMouth = () => {
    const now = performance.now();
    const delta = Math.min(0.25, Math.max(0, (now - lastMouthTime) / 1000));
    lastMouthTime = now;
    const openness = mouth.update(delta, options.getSpeaking(), options.getSpeakingLevel());
    for (const id of mouthIds) internal.coreModel?.setParameterValueById?.(id, openness);
  };
  internal.on?.("beforeModelUpdate", applyMouth);

  // The expression is only touched when the emotion actually changes, so a
  // model's own expression handling (fades, defaults) isn't fought every
  // frame.
  let shownEmotion: EmotionName | null | undefined = undefined;
  const applyEmotion = () => {
    const emotion = options.getEmotion();
    if (emotion === shownEmotion) return;
    shownEmotion = emotion;
    const name = pickExpressionForEmotion(emotion, expressionNames);
    if (name) {
      void model.expression(name);
    } else {
      internal.motionManager?.expressionManager?.resetExpression?.();
    }
  };
  app.ticker.add(applyEmotion);

  let disposed = false;
  return {
    expressionNames,
    setLayout(nextAnchor, nextPlacement) {
      anchor = nextAnchor;
      placement = nextPlacement;
      layout();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      observer.disconnect();
      app.ticker.remove(applyEmotion);
      internal.off?.("beforeModelUpdate", applyMouth);
      app.stage.removeChild(model as unknown as DisplayObject);
      model.destroy();
      // `true` removes the canvas from the page along with the context.
      app.destroy(true, { children: true });
      canvas.remove();
    },
  };
}
