// How open the avatar's mouth should be, frame by frame, from the server's
// loudness readings.
//
// Shared by every renderer that has a mouth to drive — the VRM animator and
// the Live2D stage — so they open and close on exactly the same curve. It
// is dependency-free on purpose: the VRM side lives in the three.js chunk
// and the Live2D side in the pixi chunk, and a shared module that imported
// either library would drag it into the other's chunk (or the main bundle).
//
// `speakingLevel` frames land roughly every 50ms while `update()` runs once
// per rendered frame (~60Hz), so most ticks see the exact same reading the
// previous tick did. "Is there a live feed?" is therefore answered by the
// reading's `seq` (see vrm/level.ts), never by comparing `level` — silence
// and a clamped-loud passage both send genuine runs of identical values, and
// treating those as a stall would flap the mouth through the very silences
// it should stay shut for.
import type { SpeakingLevelReading } from "../vrm/level";

/** Nominal spacing of `speakingLevel` frames, in seconds. */
const LEVEL_FRAME_INTERVAL = 0.05;

/**
 * How long without a new `seq` before deciding there is no feed at all (the
 * server predates the frame, or it stalled mid-line) and falling back to a
 * fixed cadence, rather than leaving the mouth frozen at its last opening
 * for the rest of the line. 5x the nominal cadence absorbs ordinary jitter
 * without waiting long enough for a stuck feed to read as a frozen mouth.
 */
export const LEVEL_STALE_SECONDS = LEVEL_FRAME_INTERVAL * 5;

// Envelope-follower rates, tuned like a compressor: attack is faster than
// release, so the mouth snaps open on a vowel/plosive onset but eases shut a
// touch slower. A single symmetric rate reads noticeably more robotic.
const LEVEL_ATTACK_RATE = 22;
const LEVEL_RELEASE_RATE = 10;

// Raw loudness spends most of a sentence in the low-mid range, so mapping it
// straight to openness leaves the mouth barely moving. A gamma < 1 lifts the
// mid-range while both ends of the range still hit fully closed/open.
const LEVEL_GAMMA = 0.7;

// A little flutter on top so it doesn't read as a volume meter mapped onto a
// jaw — scaled by the current openness so it never invents motion out of
// silence.
const LEVEL_WOBBLE_AMOUNT = 0.12;
const LEVEL_WOBBLE_RATE = 24;

/** How fast the mouth closes once the voice stops, in openness per second. */
const CLOSE_RATE = 6;

export interface MouthFollower {
  /**
   * Advance by `deltaSeconds` and return the openness to show, 0..1.
   * `reading` is the latest loudness reading — meaningless while `speaking`
   * is false.
   */
  update(deltaSeconds: number, speaking: boolean, reading: SpeakingLevelReading): number;
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function createMouthFollower(): MouthFollower {
  let elapsed = 0;
  let openness = 0;
  // Envelope-followed level plus the `seq` of the last reading seen. `-1` is
  // not a legal seq (it counts up from 0), so it reads as "none yet".
  let smoothedLevel = 0;
  let lastSeq = -1;
  let sinceLevel = Number.POSITIVE_INFINITY;

  return {
    update(deltaSeconds, speaking, reading) {
      const dt = Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? deltaSeconds : 0;
      if (!speaking) {
        openness = Math.max(0, openness - dt * CLOSE_RATE);
        // Each speaking bout starts by assuming no level has arrived yet,
        // rather than inheriting the previous bout's envelope.
        smoothedLevel = 0;
        lastSeq = -1;
        sinceLevel = Number.POSITIVE_INFINITY;
        return openness;
      }

      elapsed += dt;
      // A NaN mixed into the exponential blend never recovers on its own,
      // so a malformed reading is treated as silence.
      const level = Number.isFinite(reading.level) ? clamp01(reading.level) : 0;

      if (reading.seq !== lastSeq) {
        lastSeq = reading.seq;
        sinceLevel = 0;
      } else {
        sinceLevel += dt;
      }

      if (sinceLevel <= LEVEL_STALE_SECONDS) {
        const rate = level > smoothedLevel ? LEVEL_ATTACK_RATE : LEVEL_RELEASE_RATE;
        smoothedLevel += (level - smoothedLevel) * (1 - Math.exp(-rate * dt));
        const shaped = Math.pow(clamp01(smoothedLevel), LEVEL_GAMMA);
        const wobble = shaped * LEVEL_WOBBLE_AMOUNT * Math.sin(elapsed * LEVEL_WOBBLE_RATE);
        openness = clamp01(shaped + wobble);
      } else {
        // No live level: fall back to a fixed two-sine cadence rather than
        // leaving the mouth frozen at whatever it last showed.
        const target = 0.5 + 0.35 * Math.sin(elapsed * 17) + 0.15 * Math.sin(elapsed * 5.3);
        openness = clamp01(openness + (target - openness) * 0.5);
      }
      return openness;
    },
  };
}
