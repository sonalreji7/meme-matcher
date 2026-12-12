import { describe, expect, it } from "vitest";
import {
  applyGain,
  distance,
  expressiveness,
  pickMeme,
  prepareVector,
  seededRandom,
  smooth,
  type MatchableMeme,
} from "@/core/matcher";
import { DEFAULT_SETTINGS, type Settings } from "@/core/settings";

const zeros = (overrides: Record<number, number> = {}): number[] => {
  const v = Array(14).fill(0);
  for (const [k, val] of Object.entries(overrides)) v[Number(k)] = val;
  return v;
};

function meme(id: string, sig: number[]): MatchableMeme {
  return { id, signature: sig };
}

const settings = (overrides: Partial<Settings> = {}): Settings => ({
  ...DEFAULT_SETTINGS,
  ...overrides,
});

describe("matcher primitives", () => {
  it("smooth interpolates toward next by alpha", () => {
    expect(smooth([0, 0], [1, 1], 0.5)).toEqual([0.5, 0.5]);
    expect(smooth(null, [1, 2], 0.4)).toEqual([1, 2]);
  });

  it("applyGain scales and clamps", () => {
    expect(applyGain([0.5, 0.9], 2)).toEqual([1, 1]);
    expect(applyGain([0.25], 2)).toEqual([0.5]);
  });

  it("expressiveness sums the vector", () => {
    expect(expressiveness([0.1, 0.2, 0.3])).toBeCloseTo(0.6);
    expect(expressiveness(zeros())).toBe(0);
  });

  it("neutral vector is rejected by expressiveness gate", () => {
    const neutral = zeros();
    expect(expressiveness(neutral)).toBeLessThan(DEFAULT_SETTINGS.minExpressiveness);
  });

  it("distance is weighted Euclidean; zero weights ignore a feature", () => {
    const a = zeros({ 0: 1 });
    const b = zeros();
    const s = settings();
    expect(distance(a, b, s)).toBeCloseTo(1);
    const sNoW0 = settings({ weights: s.weights.map((w, i) => (i === 0 ? 0 : w)) });
    expect(distance(a, b, sNoW0)).toBeCloseTo(0);
  });

  it("prepareVector smooths then gains", () => {
    const s = settings({ smoothing: 1, gain: 2 });
    expect(prepareVector(null, zeros({ 1: 0.4 }), s)[1]).toBeCloseTo(0.8);
  });
});

describe("pickMeme (PROJECT §6)", () => {
  const near = meme("near", zeros({ 0: 1 }));
  const mid = meme("mid", zeros({ 0: 0.7 }));
  const far = meme("far", zeros({ 0: 0.2 }));

  it("nearest chosen when topK is 1", () => {
    const s = settings({ topK: 1, maxDistance: 10 });
    expect(pickMeme(zeros({ 0: 1 }), [far, mid, near], s)?.id).toBe("near");
  });

  it("returns null beyond maxDistance", () => {
    const s = settings({ maxDistance: 0.01 });
    expect(pickMeme(zeros({ 0: 0.99 }), [far], s)).toBeNull();
  });

  it("returns null for an empty enabled pool", () => {
    const s = settings({ maxDistance: 10 });
    expect(pickMeme(zeros({ 0: 1 }), [], s)).toBeNull();
    expect(pickMeme(zeros({ 0: 1 }), [{ ...near, enabled: false }], s)).toBeNull();
  });

  it("skips recent ids, backfilling from beyond topK", () => {
    const a = meme("a", zeros({ 0: 1.0 }));
    const b = meme("b", zeros({ 0: 0.9 }));
    const c = meme("c", zeros({ 0: 0.8 }));
    const d = meme("d", zeros({ 0: 0.7 }));
    const s = settings({ topK: 2, recentSkip: 8, maxDistance: 10 });
    const seen = new Set<string>();
    for (let seed = 1; seed <= 50; seed++) {
      const picked = pickMeme(zeros({ 0: 1 }), [a, b, c, d], s, {
        recentIds: ["a"],
        random: seededRandom(seed),
      });
      if (picked) seen.add(picked.id);
    }
    // "a" was just played and 3 candidates remain (>= topK), so it is
    // excluded; the pool is the next topK ([b, c]).
    expect(seen.has("a")).toBe(false);
    expect([...seen].every((id) => id === "b" || id === "c")).toBe(true);
  });

  it("falls back to recent ids when the pool would drop below topK", () => {
    const s = settings({ topK: 3, recentSkip: 8, maxDistance: 10 });
    const picked = pickMeme(zeros({ 0: 1 }), [near, mid, far], s, {
      recentIds: ["near", "mid", "far"],
      random: seededRandom(7),
    });
    expect(picked).not.toBeNull();
    expect(["near", "mid", "far"]).toContain(picked!.id);
  });

  it("deterministic with a seeded random", () => {
    const s = settings({ topK: 3, maxDistance: 10 });
    const pool = [near, mid, far];
    const first = pickMeme(zeros({ 0: 1 }), pool, s, { random: seededRandom(42) })?.id;
    const second = pickMeme(zeros({ 0: 1 }), pool, s, { random: seededRandom(42) })?.id;
    expect(first).toBe(second);
    expect(first).toBeDefined();
  });

  it("distance 0 to a meme always wins when topK=1 regardless of seed", () => {
    const s = settings({ topK: 1, maxDistance: 10 });
    for (let seed = 1; seed <= 20; seed++) {
      expect(pickMeme(zeros({ 0: 1 }), [far, near], s, { random: seededRandom(seed) })?.id).toBe(
        "near",
      );
    }
  });
});
