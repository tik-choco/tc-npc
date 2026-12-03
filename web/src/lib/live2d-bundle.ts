// Turning "a folder the operator picked" or "the files inside a zip" into
// the list of uploads that recreates a Live2D model on the server.
//
// A Cubism export is a folder whose `.model3.json` names everything else by
// relative path, so the one thing that must survive the trip is each file's
// path *relative to the model folder*. Both sources hand over longer paths
// than that — a picked folder includes the folder's own name
// (`Hiyori/hiyori.model3.json`), and a zip very often wraps the export in
// one top-level directory — so a single shared leading directory is peeled
// off and becomes the model's name. Everything here is pure, so the rules
// that decide what lands on disk are testable without a browser.
//
// The server validates every name and path again; the checks here exist to
// give a useful message before uploading anything, not as the defence.

/** Extensions the server accepts (see npc-core's live2d.rs). */
const UPLOAD_EXTENSIONS = ["json", "moc3", "png", "jpg", "jpeg", "webp", "wav", "mp3", "ogg"];

const ENTRY_SUFFIX = ".model3.json";

const MAX_MODEL_NAME_LEN = 128;

export interface BundleSource {
  /** Path as the source gave it: `webkitRelativePath`, or a zip entry name. */
  path: string;
}

export interface PlannedFile<T extends BundleSource> {
  source: T;
  /** Path inside the model folder, `/`-separated. */
  path: string;
}

export interface Live2dBundlePlan<T extends BundleSource> {
  /** Folder name the model will be stored under. */
  model: string;
  /** The `.model3.json` the model loads from. */
  entry: string;
  /** Files to upload, with the entry **last** — the server announces the
   *  model once its entry is written, so everything it names must already
   *  be there. */
  files: PlannedFile<T>[];
}

export type BundleError = "no-model" | "multiple-models";

export class Live2dBundleError extends Error {
  readonly code: BundleError;
  constructor(code: BundleError) {
    super(code);
    this.code = code;
  }
}

/** Same rules as the server's `validate_live2d_relative_path`. */
export function isSafeRelativePath(path: string): boolean {
  if (!path || path.length > 1024) return false;
  const segments = path.split("/");
  if (segments.length > 16) return false;
  return segments.every(
    (segment) =>
      segment.length > 0 &&
      segment !== "." &&
      segment !== ".." &&
      !segment.includes("\\") &&
      !segment.includes(":") &&
      !segment.startsWith(".") &&
      !/[\u0000-\u001f\u007f]/.test(segment),
  );
}

/**
 * A folder name the server will accept, made from whatever the source was
 * called: separators, colons and control characters become `_`, leading
 * dots and surrounding spaces go, and an empty result falls back to
 * `fallback`.
 */
export function sanitizeModelName(name: string, fallback = "live2d"): string {
  const cleaned = name
    .replace(/[/\\:\u0000-\u001f\u007f]/g, "_")
    .replace(/\.{2,}/g, "_")
    .replace(/^[.\s]+/, "")
    .trim()
    .slice(0, MAX_MODEL_NAME_LEN)
    .trim();
  return cleaned || fallback;
}

/** A zip's or folder's name without its extension, as a model name. */
export function modelNameFromFileName(fileName: string): string {
  return sanitizeModelName(fileName.replace(/\.zip$/i, ""));
}

function isUploadable(path: string): boolean {
  const dot = path.lastIndexOf(".");
  if (dot < 0) return false;
  return UPLOAD_EXTENSIONS.includes(path.slice(dot + 1).toLowerCase());
}

function isEntry(path: string): boolean {
  return path.toLowerCase().endsWith(ENTRY_SUFFIX) && path.length > ENTRY_SUFFIX.length;
}

/** Archive litter that is never part of a model (macOS resource forks,
 *  Finder/Explorer metadata, hidden files). */
function isLitter(path: string): boolean {
  const segments = path.split("/");
  return (
    segments[0] === "__MACOSX" ||
    segments.some((s) => s.startsWith(".")) ||
    /^(thumbs\.db|desktop\.ini)$/i.test(segments[segments.length - 1] ?? "")
  );
}

/**
 * Plan the uploads for one model. `fallbackName` names the model when the
 * files share no top-level directory (a zip with the export at its root),
 * or always when `nameFromTopDir` is false — a zip is better named after
 * the archive than after a wrapper folder such as `runtime/`, while a
 * picked folder's own name is exactly what the operator expects.
 *
 * Throws `Live2dBundleError("no-model")` when there is no `.model3.json`,
 * and `"multiple-models"` when the entries sit in different folders — that
 * is several models, and silently picking one would surprise.
 */
export function planLive2dBundle<T extends BundleSource>(
  sources: readonly T[],
  fallbackName: string,
  nameFromTopDir = true,
): Live2dBundlePlan<T> {
  const cleaned = sources
    .map((source) => ({ source, path: source.path.replace(/\\/g, "/").replace(/^\/+/, "") }))
    .filter((item) => item.path && !item.path.endsWith("/") && !isLitter(item.path));

  // Peel off one shared top-level directory, if every file has it.
  const firstSegments = new Set(cleaned.map((item) => item.path.split("/")[0]));
  const allNested = cleaned.length > 0 && cleaned.every((item) => item.path.includes("/"));
  let model = sanitizeModelName(fallbackName);
  let items = cleaned;
  if (allNested && firstSegments.size === 1) {
    const [top] = [...firstSegments];
    if (nameFromTopDir) model = sanitizeModelName(top, model);
    items = cleaned.map((item) => ({ ...item, path: item.path.slice(top.length + 1) }));
  }

  const files = items.filter((item) => isUploadable(item.path) && isSafeRelativePath(item.path));
  const entries = files.filter((item) => isEntry(item.path));
  if (entries.length === 0) throw new Live2dBundleError("no-model");

  // Several entries in one folder are variants of one model (the server
  // loads the first by name); entries in different folders are different
  // models.
  const dirOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
  if (new Set(entries.map((e) => dirOf(e.path))).size > 1) {
    throw new Live2dBundleError("multiple-models");
  }
  const entry = [...entries].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))[0];

  const others = files.filter((item) => !isEntry(item.path));
  return {
    model,
    entry: entry.path,
    files: [...others, ...entries].map((item) => ({ source: item.source, path: item.path })),
  };
}

/** URL of one file of a model, each segment encoded on its own so the
 *  `/`s between them stay path separators. */
export function live2dFileUrl(model: string, path: string): string {
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  return `/api/live2d/file/${encodeURIComponent(model)}/${encodedPath}`;
}

export function live2dUploadUrl(model: string, path: string): string {
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  return `/api/live2d/upload/${encodeURIComponent(model)}/${encodedPath}`;
}
