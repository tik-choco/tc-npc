// Unit tests for lib/mouth.ts, the loudness-to-openness follower shared by
// the VRM and Live2D avatars.
import { describe, expect, it } from "vitest";
import { createMouthFollower, LEVEL_STALE_SECONDS } from "./mouth";

const FRAME = 1 / 60;

describe("createMouthFollower", () => {
  it("stays shut while the NPC is silent", () => {
    const mouth = createMouthFollower();
    for (let i = 0; i < 30; i++) expect(mouth.update(FRAME, false, { level: 1, seq: i })).toBe(0);
  });

  it("opens with a loud live feed and stays shut through a live silence", () => {
    const loud = createMouthFollower();
    let openness = 0;
    for (let i = 0; i < 30; i++) openness = loud.update(FRAME, true, { level: 1, seq: i });
    expect(openness).toBeGreaterThan(0.7);

    // A run of identical zero readings is still a live feed (seq advances),
    // so it must not fall back to the canned cadence and flap the mouth.
    const quiet = createMouthFollower();
    for (let i = 0; i < 60; i++) openness = quiet.update(FRAME, true, { level: 0, seq: i });
    expect(openness).toBe(0);
  });

  it("falls back to a moving cadence when no reading arrives", () => {
    const mouth = createMouthFollower();
    const seen = new Set<number>();
    const frames = Math.ceil((LEVEL_STALE_SECONDS * 4) / FRAME);
    for (let i = 0; i < frames; i++) seen.add(Math.round(mouth.update(FRAME, true, { level: 0, seq: 0 }) * 100));
    expect(seen.size).toBeGreaterThan(3);
  });

  it("eases shut once the voice stops", () => {
    const mouth = createMouthFollower();
    let openness = 0;
    for (let i = 0; i < 30; i++) openness = mouth.update(FRAME, true, { level: 1, seq: i });
    const closing = mouth.update(FRAME, false, { level: 1, seq: 31 });
    expect(closing).toBeLessThan(openness);
    expect(closing).toBeGreaterThan(0);
    for (let i = 0; i < 60; i++) openness = mouth.update(FRAME, false, { level: 1, seq: 32 });
    expect(openness).toBe(0);
  });

  it("never returns a value outside 0..1, whatever it is fed", () => {
    const mouth = createMouthFollower();
    for (const level of [Number.NaN, -5, 7, Infinity]) {
      for (let i = 0; i < 10; i++) {
        const value = mouth.update(FRAME, true, { level, seq: Math.random() });
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    }
  });
});
