// Unit tests for lib/live2d-bundle.ts: how a picked folder or a zip's
// entries become a model name plus relative paths on the server.
import { describe, expect, it } from "vitest";
import {
  isSafeRelativePath,
  live2dFileUrl,
  Live2dBundleError,
  modelNameFromFileName,
  planLive2dBundle,
  sanitizeModelName,
} from "./live2d-bundle";

const src = (...paths: string[]) => paths.map((path) => ({ path }));

describe("planLive2dBundle", () => {
  it("takes the picked folder's name and keeps paths relative to it", () => {
    const plan = planLive2dBundle(
      src(
        "Hiyori/Hiyori.model3.json",
        "Hiyori/Hiyori.moc3",
        "Hiyori/Hiyori.2048/texture_00.png",
        "Hiyori/motions/Idle.motion3.json",
      ),
      "fallback",
    );
    expect(plan.model).toBe("Hiyori");
    expect(plan.entry).toBe("Hiyori.model3.json");
    expect(plan.files.map((f) => f.path)).toEqual([
      "Hiyori.moc3",
      "Hiyori.2048/texture_00.png",
      "motions/Idle.motion3.json",
      // The entry goes last, so the server only announces the model once
      // everything it names is already there.
      "Hiyori.model3.json",
    ]);
  });

  it("names a zip after the archive, even when it wraps the export in a folder", () => {
    const plan = planLive2dBundle(src("runtime/m.model3.json", "runtime/m.moc3"), "MyModel", false);
    expect(plan.model).toBe("MyModel");
    expect(plan.entry).toBe("m.model3.json");
  });

  it("uses the fallback name when files sit at the archive root", () => {
    const plan = planLive2dBundle(src("m.model3.json", "m.moc3", "tex/t.png"), "From Zip");
    expect(plan.model).toBe("From Zip");
    expect(plan.files.map((f) => f.path)).toEqual(["m.moc3", "tex/t.png", "m.model3.json"]);
  });

  it("drops archive litter, hidden files and file types a model never has", () => {
    const plan = planLive2dBundle(
      src(
        "m/m.model3.json",
        "m/__MACOSX/._m.moc3",
        "m/.DS_Store",
        "m/Thumbs.db",
        "m/readme.txt",
        "m/build.sh",
        "m/m.moc3",
      ),
      "x",
    );
    expect(plan.files.map((f) => f.path)).toEqual(["m.moc3", "m.model3.json"]);
  });

  it("drops the __MACOSX tree at the archive root without losing the shared folder", () => {
    const plan = planLive2dBundle(src("m/m.model3.json", "__MACOSX/m/._m.model3.json"), "x", true);
    expect(plan.model).toBe("m");
    expect(plan.entry).toBe("m.model3.json");
  });

  it("normalises Windows separators", () => {
    const plan = planLive2dBundle(src("m\\m.model3.json", "m\\tex\\t.png"), "x");
    expect(plan.files.map((f) => f.path)).toEqual(["tex/t.png", "m.model3.json"]);
  });

  it("refuses a bundle with no model in it", () => {
    expect(() => planLive2dBundle(src("a/readme.txt", "a/t.png"), "x")).toThrow(Live2dBundleError);
    try {
      planLive2dBundle(src("a/t.png"), "x");
    } catch (err) {
      expect((err as Live2dBundleError).code).toBe("no-model");
    }
  });

  it("refuses several models rather than silently picking one", () => {
    try {
      planLive2dBundle(src("pack/a/a.model3.json", "pack/b/b.model3.json"), "x");
      expect.unreachable();
    } catch (err) {
      expect((err as Live2dBundleError).code).toBe("multiple-models");
    }
  });

  it("keeps the first entry by name when one folder has several variants", () => {
    const plan = planLive2dBundle(src("m/b.model3.json", "m/a.model3.json"), "x");
    expect(plan.entry).toBe("a.model3.json");
  });
});

describe("isSafeRelativePath", () => {
  it("rejects anything that could leave the model folder", () => {
    for (const bad of ["", "../x.json", "a/../b.json", "a//b.json", "/abs.json", "a\\b.json", "C:/x.json", ".git/x", "a/./b"]) {
      expect(isSafeRelativePath(bad)).toBe(false);
    }
    expect(isSafeRelativePath("m.4096/texture_00.png")).toBe(true);
    expect(isSafeRelativePath("モーション/待機.motion3.json")).toBe(true);
  });
});

describe("sanitizeModelName", () => {
  it("turns any name into one the server accepts", () => {
    expect(sanitizeModelName("a/b\\c:d")).toBe("a_b_c_d");
    expect(sanitizeModelName("..hidden")).toBe("_hidden");
    expect(sanitizeModelName(".hidden")).toBe("hidden");
    expect(sanitizeModelName("  spaced  ")).toBe("spaced");
    expect(sanitizeModelName("")).toBe("live2d");
    expect(sanitizeModelName("x".repeat(300)).length).toBe(128);
  });

  it("strips the .zip extension for a model named after its archive", () => {
    expect(modelNameFromFileName("Hiyori.zip")).toBe("Hiyori");
    expect(modelNameFromFileName("model.v2.ZIP")).toBe("model.v2");
  });
});

describe("live2dFileUrl", () => {
  it("encodes each segment but keeps the separators", () => {
    expect(live2dFileUrl("My Model", "tex/テクスチャ 00.png")).toBe(
      "/api/live2d/file/My%20Model/tex/%E3%83%86%E3%82%AF%E3%82%B9%E3%83%81%E3%83%A3%2000.png",
    );
  });
});
