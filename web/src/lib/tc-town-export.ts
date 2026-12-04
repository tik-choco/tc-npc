// Pre-flight check for a file dropped on the キャラ tab's import area.
//
// The server's parser is deliberately lenient (every field defaults), so a
// file that is JSON but not a tc-town character export either fails with a
// raw serde message or, worse, "succeeds" with nothing useful in it. This
// check runs first and names *which* of the common mistakes happened, so the
// UI can say how to fix it instead of echoing a parser error.

/** The export format version this build understands. */
export const SUPPORTED_TC_TOWN_EXPORT_VERSION = 1;

export type TcTownExportProblem =
  /** Not parseable as JSON at all (wrong file, truncated download, …). */
  | { reason: "notJson" }
  /** JSON, but not a tc-town character export (or missing its persona sheets). */
  | { reason: "wrongShape" }
  /** A tc-town export, but from a format version this build can't read. */
  | { reason: "unsupportedVersion"; version: string };

export type TcTownExportCheck = { ok: true; data: unknown } | ({ ok: false } & TcTownExportProblem);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Classify the text of a would-be tc-town export. Only rejects what the
 * server could not turn into a usable character; fields the server defaults
 * (ids, timestamps, avatar, individual sheet fields) are not required here.
 */
export function checkTcTownExport(text: string): TcTownExportCheck {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, reason: "notJson" };
  }

  if (!isObject(data)) return { ok: false, reason: "wrongShape" };
  // `app`/`kind` are optional on the server side, but when present they
  // must say this is a tc-town character export — a tc-town world or
  // settings export would otherwise import as zero characters.
  if (data.app !== undefined && data.app !== "tc-town") return { ok: false, reason: "wrongShape" };
  if (data.kind !== undefined && data.kind !== "character") return { ok: false, reason: "wrongShape" };

  // Version is checked before the character list: another version may lay
  // the list out differently, and "update tc-npc / re-export" is the more
  // useful advice than "this isn't an export".
  if (data.version !== undefined && data.version !== SUPPORTED_TC_TOWN_EXPORT_VERSION) {
    return { ok: false, reason: "unsupportedVersion", version: String(data.version) };
  }

  const characters = data.characters;
  if (!Array.isArray(characters) || characters.length === 0) return { ok: false, reason: "wrongShape" };
  if (!characters.every((c) => isObject(c) && isObject(c.sheet))) return { ok: false, reason: "wrongShape" };

  return { ok: true, data };
}
