// Unit tests for lib/zip.ts. Archives are built here byte by byte (with
// Node's zlib for the deflated entries), so the reader is checked against
// the format itself rather than against another zip library.
import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { readZip, ZipError } from "./zip";

interface TestEntry {
  name: string;
  data: string;
  deflate?: boolean;
  utf8?: boolean;
  nameBytes?: Uint8Array;
}

function buildZip(entries: TestEntry[]): ArrayBuffer {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = entry.nameBytes ?? enc.encode(entry.name);
    const raw = enc.encode(entry.data);
    const body = entry.deflate ? new Uint8Array(deflateRawSync(raw)) : raw;
    const flags = entry.utf8 ? 0x0800 : 0;
    const method = entry.deflate ? 8 : 0;

    const local = new Uint8Array(30 + name.length + body.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(6, flags, true);
    lv.setUint16(8, method, true);
    lv.setUint32(18, body.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    local.set(body, 30 + name.length);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(8, flags, true);
    cv.setUint16(10, method, true);
    cv.setUint32(20, body.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);

    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const centralSize = centrals.reduce((n, c) => n + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const out = new Uint8Array(offset + centralSize + eocd.length);
  let at = 0;
  for (const part of [...locals, ...centrals, eocd]) {
    out.set(part, at);
    at += part.length;
  }
  return out.buffer;
}

const text = (data: Uint8Array) => new TextDecoder().decode(data);

describe("readZip", () => {
  it("reads stored and deflated entries and skips directories", async () => {
    const zip = buildZip([
      { name: "m/", data: "" },
      { name: "m/m.model3.json", data: '{"Version":3}' },
      { name: "m/tex/t.png", data: "x".repeat(500), deflate: true },
    ]);
    const entries = await readZip(zip);
    expect(entries.map((e) => e.path)).toEqual(["m/m.model3.json", "m/tex/t.png"]);
    expect(text(entries[0].data)).toBe('{"Version":3}');
    expect(text(entries[1].data)).toBe("x".repeat(500));
  });

  it("only inflates the entries the caller accepts", async () => {
    const zip = buildZip([
      { name: "keep.json", data: "1" },
      { name: "skip.txt", data: "2" },
    ]);
    const entries = await readZip(zip, (path) => path.endsWith(".json"));
    expect(entries.map((e) => e.path)).toEqual(["keep.json"]);
  });

  it("decodes UTF-8 names, and Shift_JIS names from archives that don't flag UTF-8", async () => {
    // "モデル" in Shift_JIS.
    const sjis = new Uint8Array([0x83, 0x82, 0x83, 0x66, 0x83, 0x8b]);
    const zip = buildZip([
      { name: "日本語/a.json", data: "1", utf8: true },
      { name: "", nameBytes: sjis, data: "2" },
    ]);
    const entries = await readZip(zip);
    expect(entries.map((e) => e.path)).toEqual(["日本語/a.json", "モデル"]);
  });

  it("refuses something that isn't a zip", async () => {
    await expect(readZip(new TextEncoder().encode("definitely not a zip archive").buffer)).rejects.toBeInstanceOf(
      ZipError,
    );
    await expect(readZip(new ArrayBuffer(4))).rejects.toBeInstanceOf(ZipError);
  });
});
