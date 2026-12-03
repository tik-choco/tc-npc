// A small, read-only zip reader — just enough to unpack a Live2D model that
// was shared as a .zip, in the browser, before uploading its files.
//
// Written here rather than pulled in as a dependency because the job is
// narrow: list the entries from the central directory, and inflate each one
// with the platform's own `DecompressionStream("deflate-raw")`. That covers
// what editors and OS "compress" menus produce (stored and deflated
// entries). Encrypted entries and Zip64 archives are refused with a clear
// error instead of being misread — a model is a few MB, far from Zip64's
// 4 GB territory.

export interface ZipEntry {
  /** Path inside the archive, `/`-separated, as stored. */
  path: string;
  data: Uint8Array;
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const EOCD_MIN_SIZE = 22;
/** The trailing comment can be at most 65535 bytes. */
const EOCD_MAX_SEARCH = EOCD_MIN_SIZE + 0xffff;

export class ZipError extends Error {}

function findEndOfCentralDirectory(view: DataView): number {
  const start = Math.max(0, view.byteLength - EOCD_MAX_SEARCH);
  for (let offset = view.byteLength - EOCD_MIN_SIZE; offset >= start; offset--) {
    if (view.getUint32(offset, true) === EOCD_SIGNATURE) return offset;
  }
  throw new ZipError("not a zip archive");
}

/**
 * Entry names are UTF-8 when the archive says so (general-purpose flag bit
 * 11). Otherwise they are in whatever code page the archiver used — on a
 * Japanese Windows machine that is Shift_JIS — so UTF-8 is tried strictly
 * first, then Shift_JIS, then a byte-for-byte fallback that at least never
 * throws.
 */
function decodeName(bytes: Uint8Array, utf8Flag: boolean): string {
  if (utf8Flag) return new TextDecoder("utf-8").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // fall through
  }
  try {
    return new TextDecoder("shift_jis", { fatal: true }).decode(bytes);
  } catch {
    return Array.from(bytes, (b) => String.fromCharCode(b)).join("");
  }
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new ZipError("this browser cannot unpack zip files; add the model as a folder instead");
  }
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Every file in the archive (directory entries are skipped). `accept` lets
 * the caller skip entries before they are inflated, so unwanted files in a
 * big archive cost nothing.
 */
export async function readZip(
  buffer: ArrayBuffer,
  accept: (path: string) => boolean = () => true,
): Promise<ZipEntry[]> {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  if (view.byteLength < EOCD_MIN_SIZE) throw new ZipError("not a zip archive");

  const eocd = findEndOfCentralDirectory(view);
  const count = view.getUint16(eocd + 10, true);
  const centralOffset = view.getUint32(eocd + 16, true);
  if (count === 0xffff || centralOffset === 0xffffffff) {
    throw new ZipError("Zip64 archives are not supported");
  }

  const entries: ZipEntry[] = [];
  let offset = centralOffset;
  for (let i = 0; i < count; i++) {
    if (offset + 46 > view.byteLength || view.getUint32(offset, true) !== CENTRAL_SIGNATURE) {
      throw new ZipError("corrupt zip central directory");
    }
    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decodeName(bytes.subarray(offset + 46, offset + 46 + nameLength), (flags & 0x0800) !== 0);
    offset += 46 + nameLength + extraLength + commentLength;

    if (name.endsWith("/")) continue;
    const path = name.replace(/\\/g, "/");
    if (!accept(path)) continue;
    if (flags & 0x0001) throw new ZipError(`encrypted zip entries are not supported: ${path}`);
    if (compressedSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new ZipError("Zip64 archives are not supported");
    }
    if (localOffset + 30 > view.byteLength || view.getUint32(localOffset, true) !== LOCAL_SIGNATURE) {
      throw new ZipError(`corrupt zip entry: ${path}`);
    }
    // The local header repeats the name and has its own extra field, whose
    // length can differ from the central copy's — read it from here.
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    if (dataStart + compressedSize > view.byteLength) throw new ZipError(`corrupt zip entry: ${path}`);
    const raw = bytes.subarray(dataStart, dataStart + compressedSize);

    let data: Uint8Array;
    if (method === 0) data = raw.slice();
    else if (method === 8) data = await inflateRaw(raw);
    else throw new ZipError(`unsupported zip compression method ${method}: ${path}`);
    entries.push({ path, data });
  }
  return entries;
}
