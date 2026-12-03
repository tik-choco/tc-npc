// Loading the Live2D Cubism Core at run time.
//
// The Core is Live2D Inc.'s proprietary runtime, distributed under its own
// licence. tc-npc therefore never ships it — not in the binary, not in the
// web bundle — and the browser fetches it from the configured URL (the
// official one by default), and only after the operator has agreed to that
// licence in the UI (see components/Live2dStage.tsx).
//
// The Core installs itself as a page-wide global (`window.Live2DCubismCore`)
// and cannot be unloaded or replaced, so a page loads it at most once. If
// the configured URL changes after that, the only way to use the new one is
// a reload; `loadCubismCore` reports that case as a distinct error so the
// stage can offer the reload instead of silently running the old Core.
//
// Dependency-free on purpose, so the stage can await it before the (large)
// pixi chunk is requested at all.

// Read without augmenting `Window`'s type: the Live2D libraries declare
// their own global for the Core, and a second declaration could clash.
function coreGlobal(): unknown {
  return typeof window === "undefined"
    ? undefined
    : (window as unknown as Record<string, unknown>).Live2DCubismCore;
}

export class CubismCoreUrlChangedError extends Error {
  readonly loadedUrl: string;
  constructor(loadedUrl: string) {
    super(`a Cubism Core from another URL is already loaded: ${loadedUrl}`);
    this.loadedUrl = loadedUrl;
  }
}

export class CubismCoreLoadError extends Error {
  readonly url: string;
  constructor(url: string, detail: string) {
    super(`failed to load the Cubism Core from ${url}: ${detail}`);
    this.url = url;
  }
}

/** The URL the Core on this page came from, once one has loaded. */
let loadedUrl: string | null = null;
/** The in-flight load, so concurrent stages share one script tag. */
let pending: { url: string; promise: Promise<void> } | null = null;

/** How long to wait for the script before giving up. */
const LOAD_TIMEOUT_MS = 30_000;

export function isCubismCoreLoaded(): boolean {
  return coreGlobal() !== undefined;
}

/**
 * Make sure the Core from `url` is on the page. Resolves at once if it
 * already is; rejects with `CubismCoreUrlChangedError` if a Core from a
 * different URL is, and with `CubismCoreLoadError` if the script can't be
 * fetched (offline, blocked, wrong URL). A failed load leaves nothing
 * behind, so a later call retries cleanly.
 */
export function loadCubismCore(url: string): Promise<void> {
  if (isCubismCoreLoaded()) {
    if (loadedUrl !== null && loadedUrl !== url) {
      return Promise.reject(new CubismCoreUrlChangedError(loadedUrl));
    }
    loadedUrl ??= url;
    return Promise.resolve();
  }
  if (pending) {
    if (pending.url === url) return pending.promise;
    return Promise.reject(new CubismCoreUrlChangedError(pending.url));
  }

  const promise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = url;
    script.async = true;
    script.dataset.live2dCore = "";

    const timer = window.setTimeout(() => fail("timed out"), LOAD_TIMEOUT_MS);
    function cleanup() {
      window.clearTimeout(timer);
      script.onload = null;
      script.onerror = null;
    }
    function fail(detail: string) {
      cleanup();
      script.remove();
      pending = null;
      reject(new CubismCoreLoadError(url, detail));
    }
    script.onload = () => {
      if (!isCubismCoreLoaded()) {
        // The URL answered, but with something that isn't the Core.
        fail("the script did not define Live2DCubismCore");
        return;
      }
      cleanup();
      loadedUrl = url;
      pending = null;
      resolve();
    };
    script.onerror = () => fail("network error");
    document.head.appendChild(script);
  });
  pending = { url, promise };
  return promise;
}
