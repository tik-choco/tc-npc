// Unit tests for lib/live2d-expression.ts: which of a model's own
// expressions the NPC's emotion selects. The emotion itself comes from the
// same decideEmotion the VRM face uses, so these only cover the name match.
import { describe, expect, it } from "vitest";
import { normalizeExpressionName, pickExpressionForEmotion } from "./live2d-expression";

describe("pickExpressionForEmotion", () => {
  it("matches English expression names to each emotion", () => {
    const names = ["Normal", "Smile", "Angry", "Sad", "Surprised", "Calm"];
    expect(pickExpressionForEmotion("happy", names)).toBe("Smile");
    expect(pickExpressionForEmotion("angry", names)).toBe("Angry");
    expect(pickExpressionForEmotion("sad", names)).toBe("Sad");
    expect(pickExpressionForEmotion("surprised", names)).toBe("Surprised");
    expect(pickExpressionForEmotion("relaxed", names)).toBe("Calm");
    expect(pickExpressionForEmotion("neutral", names)).toBe("Normal");
  });

  it("matches Japanese expression names", () => {
    const names = ["通常", "笑顔", "怒り", "泣き", "驚き"];
    expect(pickExpressionForEmotion("happy", names)).toBe("笑顔");
    expect(pickExpressionForEmotion("angry", names)).toBe("怒り");
    expect(pickExpressionForEmotion("sad", names)).toBe("泣き");
    expect(pickExpressionForEmotion("surprised", names)).toBe("驚き");
    expect(pickExpressionForEmotion("neutral", names)).toBe("通常");
  });

  // Sample models often number their expressions. Guessing which number is
  // which would show the wrong face, so nothing must match.
  it("returns null when the names say nothing about the emotion", () => {
    const names = ["F01", "F02", "F03", "F04"];
    for (const emotion of ["neutral", "happy", "angry", "sad", "relaxed", "surprised"] as const) {
      expect(pickExpressionForEmotion(emotion, names)).toBeNull();
    }
    expect(pickExpressionForEmotion("happy", [])).toBeNull();
  });

  it("never reads an 'unhappy' expression as happy", () => {
    expect(pickExpressionForEmotion("happy", ["unhappy"])).toBeNull();
    expect(pickExpressionForEmotion("sad", ["unhappy"])).toBe("unhappy");
  });

  it("prefers the more telling word, then an exact name, then the shorter one", () => {
    // "happy" ranks above "fun" in the happy word list.
    expect(pickExpressionForEmotion("happy", ["fun", "happy_big"])).toBe("happy_big");
    expect(pickExpressionForEmotion("happy", ["happy_big", "happy"])).toBe("happy");
    expect(pickExpressionForEmotion("happy", ["exp_happy_long", "exp_happy"])).toBe("exp_happy");
    // Among equals, the model's own order decides.
    expect(pickExpressionForEmotion("happy", ["happy_a", "happy_b"])).toBe("happy_a");
  });

  it("treats a missing emotion as neutral", () => {
    expect(pickExpressionForEmotion(null, ["Smile", "Default"])).toBe("Default");
    expect(pickExpressionForEmotion(undefined, ["Smile"])).toBeNull();
  });
});

describe("normalizeExpressionName", () => {
  it("folds case, width and a leftover file suffix", () => {
    expect(normalizeExpressionName("Smile.exp3.json")).toBe("smile");
    expect(normalizeExpressionName("ＳＭＩＬＥ")).toBe("smile");
    expect(normalizeExpressionName("  Angry ")).toBe("angry");
  });
});
