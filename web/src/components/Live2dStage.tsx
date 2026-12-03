// The NPC's Live2D body: a Cubism 4/5 model on a live canvas. The third
// display mode alongside `VrmStage` and `SpriteStage`, and interchangeable
// with them from the caller's side — `AvatarView` picks between the three on
// the avatar reference's `kind` and hands each the same `speaking` /
// `speakingLevelRef` / `emotion` / `label` inputs.
//
// Like VrmStage this is a thin Preact shell: every line of pixi lives in
// live2d/mount.ts, reached through a dynamic `import()` so the 2D stack is a
// separate chunk nobody downloads unless a Live2D avatar is actually shown.
// The render loop reads its inputs from refs, so the ~20Hz loudness readings
// and per-turn emotion changes never re-render anything or restart the model.
//
// ## The Cubism Core
//
// A Live2D model can't be drawn without Live2D Inc.'s Cubism Core, which is
// proprietary and licensed separately. tc-npc does not ship it. The first
// time a Live2D model is shown, this stage asks the operator to agree to the
// Core's licence; only then is the Core fetched, from the URL set in the
// キャラ tab (the official one by default). The answer is stored server-side,
// so every window — including a capture-source `#/avatar` window — asks at
// most once. A Core that can't be fetched shows an error here and touches
// nothing else; the VRM and sprite stages never depend on it.
//
// ## Placement
//
// With `interactive`, dragging moves the model, the wheel scales it, and a
// double click resets both — remembered per model and anchor, the way the
// VRM stage remembers its camera per model and framing (see
// lib/live2d-placement.ts).
import { useEffect, useRef, useState } from "preact/hooks";
import type { EmotionName } from "../vrm/animation";
import type { MountedLive2d } from "../live2d/mount";
// Value imports below are all dependency-free, so none of them pulls the
// pixi chunk into the main bundle.
import { IDLE_SPEAKING_LEVEL, type SpeakingLevelReading } from "../vrm/level";
import { CubismCoreLoadError, CubismCoreUrlChangedError, loadCubismCore } from "../live2d/core";
import { getLive2dModels, setLive2dCore } from "../lib/api";
import { live2dFileUrl } from "../lib/live2d-bundle";
import {
  clampPlacement,
  DEFAULT_PLACEMENT,
  loadPlacement,
  MAX_SCALE,
  MIN_SCALE,
  savePlacement,
  type Live2dAnchor,
  type Live2dPlacement,
} from "../lib/live2d-placement";
import { useI18n } from "../hooks/useI18n";
import "../styles/avatar.css";

export interface Live2dStageProps {
  /** Model folder name in the server's Live2D folder. */
  file: string;
  /** True while the NPC's voice is audible on the host — drives the mouth. */
  speaking?: boolean;
  /** Live loudness of the voice currently audible, as a ref rather than a
   *  value — see `VrmStage`, which takes the identical input for the
   *  identical reason. */
  speakingLevelRef?: { current: SpeakingLevelReading };
  /** Current emotion; shown through the model's own matching expression. */
  emotion?: EmotionName | null;
  /** Accessible label — the character's name when there is one. */
  label?: string;
  /** Which edge of the model is pinned to which edge of the stage. */
  anchor?: Live2dAnchor;
  /** Allow drag-to-move / wheel-to-scale / double-click-to-reset. */
  interactive?: boolean;
  class?: string;
}

type Phase =
  | { kind: "info" }
  | { kind: "missing" }
  | { kind: "consent" }
  | { kind: "loading" }
  | { kind: "ready" }
  | { kind: "reload" }
  | { kind: "error"; message: string };

interface ModelInfo {
  entryUrl: string;
  coreUrl: string;
  accepted: boolean;
}

/** Wheel bursts are coalesced before hitting localStorage, as in VrmStage. */
const WHEEL_SAVE_DEBOUNCE_MS = 400;

export function Live2dStage({
  file,
  speaking,
  speakingLevelRef,
  emotion,
  label,
  anchor = "bottom",
  interactive,
  class: className,
}: Live2dStageProps) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef<MountedLive2d | null>(null);
  const [info, setInfo] = useState<ModelInfo | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "info" });
  const [agreeing, setAgreeing] = useState(false);
  const acceptedRef = useRef(false);
  acceptedRef.current = info?.accepted ?? false;

  const speakingRef = useRef(false);
  speakingRef.current = speaking ?? false;
  const emotionRef = useRef<EmotionName | null>(null);
  emotionRef.current = emotion ?? null;

  const anchorRef = useRef<Live2dAnchor>(anchor);
  const placementRef = useRef<Live2dPlacement>(DEFAULT_PLACEMENT);
  const dragRef = useRef<{ pointerId: number; lastX: number; lastY: number } | null>(null);
  const wheelTimerRef = useRef<number | undefined>(undefined);

  // Which model, from where, and whether the Core may be fetched yet.
  useEffect(() => {
    let cancelled = false;
    setInfo(null);
    setPhase({ kind: "info" });
    const fetchInfo = () =>
      getLive2dModels()
        .then((res) => {
          if (cancelled) return;
          const model = res.models.find((m) => m.name === file);
          if (!model) {
            setPhase({ kind: "missing" });
            return;
          }
          setInfo({ entryUrl: live2dFileUrl(model.name, model.entry), coreUrl: res.coreUrl, accepted: res.coreAccepted });
          if (!res.coreAccepted) setPhase({ kind: "consent" });
        })
        .catch((err) => {
          if (!cancelled) setPhase({ kind: "error", message: err instanceof Error ? err.message : String(err) });
        });
    void fetchInfo();
    // While waiting for consent, another window may give it: check again
    // whenever this one regains focus rather than asking twice.
    const onFocus = () => {
      if (!cancelled && !acceptedRef.current) void fetchInfo();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
    };
  }, [file]);

  // Load the Core, then the pixi chunk, then the model. Re-runs only when
  // the model or Core changes — never for speech or emotion.
  const entryUrl = info?.entryUrl;
  const coreUrl = info?.coreUrl;
  const accepted = info?.accepted ?? false;
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !entryUrl || !coreUrl || !accepted) return;

    let cancelled = false;
    setPhase({ kind: "loading" });
    placementRef.current = loadPlacement(file, anchorRef.current);

    void (async () => {
      try {
        await loadCubismCore(coreUrl);
        if (cancelled) return;
        const { mountLive2d } = await import("../live2d/mount");
        if (cancelled) return;
        const mounted = await mountLive2d(container, {
          url: entryUrl,
          anchor: anchorRef.current,
          placement: placementRef.current,
          getSpeaking: () => speakingRef.current,
          getSpeakingLevel: () => speakingLevelRef?.current ?? IDLE_SPEAKING_LEVEL,
          getEmotion: () => emotionRef.current,
        });
        if (cancelled) {
          mounted.dispose();
          return;
        }
        mountedRef.current = mounted;
        setPhase({ kind: "ready" });
      } catch (err) {
        if (cancelled) return;
        if (err instanceof CubismCoreUrlChangedError) {
          setPhase({ kind: "reload" });
          return;
        }
        console.error("failed to mount Live2D avatar", err);
        setPhase({
          kind: "error",
          message:
            err instanceof CubismCoreLoadError
              ? t("live2d.error.core", { url: coreUrl })
              : t("live2d.error.model"),
        });
      }
    })();

    return () => {
      cancelled = true;
      mountedRef.current?.dispose();
      mountedRef.current = null;
    };
    // `t` and `speakingLevelRef` are read through closures that stay valid;
    // re-running the load for either would restart the model mid-sentence.
  }, [file, entryUrl, coreUrl, accepted]);

  // A new anchor swaps in the placement remembered for it, without
  // reloading the model.
  useEffect(() => {
    anchorRef.current = anchor;
    placementRef.current = loadPlacement(file, anchor);
    mountedRef.current?.setLayout(anchor, placementRef.current);
  }, [file, anchor]);

  useEffect(() => () => window.clearTimeout(wheelTimerRef.current), []);

  const applyPlacement = (next: Live2dPlacement) => {
    placementRef.current = clampPlacement(next);
    mountedRef.current?.setLayout(anchorRef.current, placementRef.current);
  };
  const persistPlacement = () => savePlacement(file, anchorRef.current, placementRef.current);

  async function agree() {
    setAgreeing(true);
    try {
      const settings = await setLive2dCore({ accepted: true });
      setInfo((current) =>
        current ? { ...current, coreUrl: settings.coreUrl, accepted: settings.coreAccepted } : current,
      );
    } catch (err) {
      setPhase({ kind: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setAgreeing(false);
    }
  }

  const canMove = Boolean(interactive) && phase.kind === "ready";

  const handlePointerDown = (e: PointerEvent) => {
    if (!canMove || e.button !== 0) return;
    const el = e.currentTarget as HTMLElement;
    dragRef.current = { pointerId: e.pointerId, lastX: e.clientX, lastY: e.clientY };
    el.setPointerCapture(e.pointerId);
    el.style.cursor = "grabbing";
  };
  const handlePointerMove = (e: PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const el = e.currentTarget as HTMLElement;
    const dx = (e.clientX - drag.lastX) / (el.clientWidth || 1);
    const dy = (e.clientY - drag.lastY) / (el.clientHeight || 1);
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
    const current = placementRef.current;
    applyPlacement({ ...current, x: current.x + dx, y: current.y + dy });
  };
  const endDrag = (e: PointerEvent) => {
    const el = e.currentTarget as HTMLElement;
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
      el.style.cursor = "grab";
      persistPlacement();
    }
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
  };
  const handleWheel = (e: WheelEvent) => {
    if (!canMove) return;
    e.preventDefault();
    const current = placementRef.current;
    const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, current.scale * Math.exp(-e.deltaY * 0.0012)));
    applyPlacement({ ...current, scale });
    window.clearTimeout(wheelTimerRef.current);
    wheelTimerRef.current = window.setTimeout(persistPlacement, WHEEL_SAVE_DEBOUNCE_MS);
  };

  if (phase.kind === "missing") {
    // Same posture as a dangling VRM or sheet reference: nothing to draw.
    return <div class="live2d-stage live2d-stage--missing" aria-hidden="true" />;
  }

  return (
    <div
      class={`live2d-stage${phase.kind !== "ready" ? " live2d-stage--pending" : ""}${className ? ` ${className}` : ""}`}
      role={phase.kind === "ready" ? "img" : undefined}
      aria-label={phase.kind === "ready" ? (label ?? "Avatar") : undefined}
      style={canMove ? { touchAction: "none", cursor: "grab" } : undefined}
      onPointerDown={canMove ? handlePointerDown : undefined}
      onPointerMove={canMove ? handlePointerMove : undefined}
      onPointerUp={canMove ? endDrag : undefined}
      onPointerCancel={canMove ? endDrag : undefined}
      onWheel={canMove ? handleWheel : undefined}
      onDblClick={
        canMove
          ? () => {
              applyPlacement(DEFAULT_PLACEMENT);
              persistPlacement();
            }
          : undefined
      }
    >
      {/* The canvas is appended into this element by live2d/mount.ts. */}
      <div ref={containerRef} class="live2d-stage-host" />

      {phase.kind === "consent" && info && (
        <div class="live2d-stage-panel" role="dialog" aria-label={t("live2d.consent.title")}>
          <div class="live2d-stage-panel-title">{t("live2d.consent.title")}</div>
          <p>{t("live2d.consent.body")}</p>
          <p class="live2d-stage-panel-url">
            <code>{info.coreUrl}</code>
          </p>
          <p>
            <a href={t("live2d.consent.licenseUrl")} target="_blank" rel="noreferrer noopener">
              {t("live2d.consent.licenseLink")}
            </a>
          </p>
          <button type="button" class="btn btn-small" disabled={agreeing} onClick={() => void agree()}>
            {t("live2d.consent.agree")}
          </button>
        </div>
      )}

      {phase.kind === "reload" && (
        <div class="live2d-stage-panel" role="status">
          <p>{t("live2d.reload.body")}</p>
          <button type="button" class="btn btn-small" onClick={() => window.location.reload()}>
            {t("live2d.reload.button")}
          </button>
        </div>
      )}

      {phase.kind === "error" && (
        <div class="live2d-stage-panel live2d-stage-panel--error" role="alert">
          {phase.message}
        </div>
      )}
    </div>
  );
}
