// Turning the NPC's current emotion into one of a Live2D model's own
// expressions.
//
// The emotion itself comes from the same place the VRM face's does —
// lib/vrm-emotion.ts's `decideEmotion`, run once per window by useEmotion —
// so a Live2D avatar and a VRM avatar always agree on *what* the NPC feels.
// What differs is the vocabulary on the model's side: a VRM has six standard
// expression slots, while a Cubism model names its expressions however its
// author liked ("Smile", "exp_angry", "笑顔", or just "F01"…"F08"). So this
// matches by name: each emotion has a list of words that tend to appear in
// expression names meaning it, in English and Japanese, and the best match
// wins. A model whose names say nothing recognisable gets no match, and the
// stage then leaves the face to the model's own defaults rather than
// guessing — a wrong expression is worse than none.
import type { EmotionName } from "../vrm/animation";

interface EmotionWords {
  /** Matched against the normalised expression name, most telling first. */
  readonly words: readonly string[];
  /** Names containing one of these are never this emotion ("unhappy"). */
  readonly exclude?: readonly string[];
}

const EMOTION_WORDS: Record<EmotionName, EmotionWords> = {
  neutral: { words: ["neutral", "normal", "default", "通常", "普通", "ノーマル", "平常", "無表情"] },
  happy: {
    words: ["happy", "joy", "smile", "glad", "fun", "laugh", "笑", "喜", "嬉", "楽", "にこ", "ニコ"],
    exclude: ["unhappy"],
  },
  angry: { words: ["angry", "anger", "mad", "rage", "annoy", "怒", "いかり", "不機嫌", "むっ", "ムッ"] },
  sad: {
    words: ["sad", "sorrow", "cry", "tear", "unhappy", "悲", "哀", "泣", "涙", "しょんぼり"],
  },
  relaxed: { words: ["relax", "calm", "gentle", "peace", "穏", "落ち着", "リラックス", "安らぎ", "ほっ"] },
  surprised: { words: ["surprise", "shock", "astonish", "wow", "驚", "びっくり", "ビックリ", "おどろ"] },
};

/**
 * Lower-cased, width-folded, and without the file suffix an author
 * sometimes leaves on the name, so "Smile.exp3.json" and "ｓｍｉｌｅ" both
 * read as "smile".
 */
export function normalizeExpressionName(name: string): string {
  return name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\.exp3\.json$/, "")
    .replace(/\.json$/, "")
    .trim();
}

/**
 * The expression in `names` that best fits `emotion`, or null when none of
 * them is recognisably that emotion.
 *
 * Ranking: an earlier (more telling) word beats a later one, then a name
 * that *is* the word beats one that merely contains it, then the shorter
 * name, then the model's own order — so the choice is stable for a model.
 */
export function pickExpressionForEmotion(
  emotion: EmotionName | null | undefined,
  names: readonly string[],
): string | null {
  const spec = EMOTION_WORDS[emotion ?? "neutral"];
  if (!spec) return null;

  let best: { name: string; rank: number; exact: boolean; length: number } | null = null;
  for (const name of names) {
    const normalized = normalizeExpressionName(name);
    if (!normalized) continue;
    if (spec.exclude?.some((word) => normalized.includes(word))) continue;
    const rank = spec.words.findIndex((word) => normalized.includes(word));
    if (rank < 0) continue;
    const candidate = { name, rank, exact: normalized === spec.words[rank], length: normalized.length };
    // Strictly better only, so among equals the model's own order wins.
    const better =
      !best ||
      candidate.rank < best.rank ||
      (candidate.rank === best.rank && candidate.exact && !best.exact) ||
      (candidate.rank === best.rank && candidate.exact === best.exact && candidate.length < best.length);
    if (better) best = candidate;
  }
  return best ? best.name : null;
}
