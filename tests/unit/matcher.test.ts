import { describe, expect, it } from "vitest";
import {
  applyGain,
  blendedScorer,
  distance,
  expressiveness,
  matchPercentFor,
  pickMeme,
  prepareVector,
  seededRandom,
  smooth,
  subtractBaseline,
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
    // v2 blended scorer: a zero vector falls back to raw magnitude.
    expect(distance(a, b, s)).toBeGreaterThan(0);
    const sNoW0 = settings({ weights: s.weights.map((w, i) => (i === 0 ? 0 : w)) });
    expect(distance(a, b, sNoW0)).toBeCloseTo(0);
  });

  it("v2 scorer is scale-invariant: same pattern, quieter, still nearest", () => {
    // Visitor does the same expression at half strength as the still.
    const still = zeros({ 0: 0.7, 6: 0.6, 7: 0.1 });
    const quietSame = zeros({ 0: 0.35, 6: 0.3, 7: 0.05 });
    const loudOther = zeros({ 0: 0.05, 6: 0.1, 7: 0.75 });
    const s = settings();
    expect(distance(quietSame, still, s)).toBeLessThan(distance(loudOther, still, s));
    expect(distance(quietSame, still, s)).toBeLessThan(0.35);
  });

  it("v2 patternWeight=0: magnitude term scales stronger→weaker norm", () => {
    // Same ratios at half loudness → magnitude distance 0 (by design:
    // loudness alone never penalises). Different ratios → penalised.
    const still = zeros({ 0: 0.7, 6: 0.6 });
    const s = settings({ patternWeight: 0 });
    expect(distance(zeros({ 0: 0.7, 6: 0.6 }), still, s)).toBeCloseTo(0);
    expect(distance(zeros({ 0: 0.35, 6: 0.3 }), still, s)).toBeCloseTo(0);
    expect(distance(zeros({ 0: 0.7, 6: 0.05 }), still, s)).toBeGreaterThan(0.2);
  });

  it("subtractBaseline removes resting face, clamped at 0", () => {
    const live = zeros({ 0: 0.8, 1: 0.12 });
    const base = zeros({ 0: 0.1, 1: 0.1 });
    const out = subtractBaseline(live, base, 1.5);
    expect(out[0]).toBeCloseTo(0.65);
    expect(out[1]).toBe(0);
    expect(subtractBaseline(live, null, 1.5)).toEqual(live);
  });

  it("matchPercentFor is calibrated: never 0 for a real pick", () => {
    expect(matchPercentFor(0.1, 0.95)).toBeGreaterThanOrEqual(85);
    expect(matchPercentFor(0.5, 0.95)).toBeGreaterThanOrEqual(55);
    expect(matchPercentFor(0.95, 0.95)).toBeGreaterThanOrEqual(30);
    expect(matchPercentFor(0, 0.95)).toBe(100);
    expect(matchPercentFor(2, 0.95)).toBeGreaterThanOrEqual(0);
    expect(matchPercentFor(Number.NaN, 0.95)).toBe(0);
  });

  it("prepareVector smooths, baseline-subtracts, then gains", () => {
    const s = settings({ smoothing: 1, gain: 2, baselineCalibration: 1.5 });
    const base = zeros({ 1: 0.1 });
    expect(prepareVector(null, zeros({ 1: 0.4 }), s, base)[1]).toBeCloseTo(0.5);
    // No baseline → legacy behaviour.
    expect(prepareVector(null, zeros({ 1: 0.4 }), s)[1]).toBeCloseTo(0.8);
  });

  it("blendedScorer exported for score-swap interface", () => {
    const s = settings();
    expect(blendedScorer(zeros({ 0: 1 }), zeros({ 0: 1 }), s.weights, s.patternWeight)).toBeCloseTo(
      0,
    );
  });
});

describe("pickMeme (PROJECT §6, v2 semantics)", () => {
  // Multi-feature signatures: v2 ranks by PATTERN (ratios), so fixtures
  // must differ in pattern — single-feature fixtures would all tie at 0.
  const near = meme("near", zeros({ 0: 0.7, 6: 0.6, 7: 0.1 }));
  const mid = meme("mid", zeros({ 0: 0.55, 6: 0.35, 8: 0.3 }));
  const far = meme("far", zeros({ 0: 0.08, 7: 0.65, 4: 0.3 }));

  it("nearest chosen when topK is 1", () => {
    const s = settings({ topK: 1, maxDistance: 10 });
    expect(pickMeme(zeros({ 0: 0.7, 6: 0.6, 7: 0.1 }), [far, mid, near], s)?.id).toBe("near");
  });

  it("returns null beyond maxDistance", () => {
    const s = settings({ maxDistance: 0.01 });
    expect(pickMeme(zeros({ 0: 0.08, 7: 0.65, 4: 0.3 }), [near], s)).toBeNull();
  });

  it("returns null for an empty enabled pool", () => {
    const s = settings({ maxDistance: 10 });
    const v = zeros({ 0: 0.7, 6: 0.6 });
    expect(pickMeme(v, [], s)).toBeNull();
    expect(pickMeme(v, [{ ...near, enabled: false }], s)).toBeNull();
  });

  it("skips recent ids, backfilling from beyond topK", () => {
    const a = meme("a", zeros({ 0: 0.7, 6: 0.6, 7: 0.1 }));
    const b = meme("b", zeros({ 0: 0.6, 6: 0.45, 7: 0.2 }));
    const c = meme("c", zeros({ 0: 0.5, 6: 0.3, 8: 0.25 }));
    const d = meme("d", zeros({ 0: 0.45, 6: 0.2, 8: 0.4 }));
    const s = settings({ topK: 2, recentSkip: 8, maxDistance: 10 });
    const seen = new Set<string>();
    for (let seed = 1; seed <= 50; seed++) {
      const picked = pickMeme(zeros({ 0: 0.7, 6: 0.6, 7: 0.1 }), [a, b, c, d], s, {
        recentIds: ["a"],
        random: seededRandom(seed),
      });
      if (picked) seen.add(picked.id);
    }
    expect(seen.has("a")).toBe(false);
    expect([...seen].every((id) => id === "b" || id === "c")).toBe(true);
  });

  it("falls back to recent ids when the pool would drop below topK", () => {
    const s = settings({ topK: 3, recentSkip: 8, maxDistance: 10 });
    const picked = pickMeme(zeros({ 0: 0.7, 6: 0.6, 7: 0.1 }), [near, mid, far], s, {
      recentIds: ["near", "mid", "far"],
      random: seededRandom(7),
    });
    expect(picked).not.toBeNull();
    expect(["near", "mid", "far"]).toContain(picked!.id);
  });

  it("deterministic with a seeded random", () => {
    const s = settings({ topK: 3, maxDistance: 10 });
    const pool = [near, mid, far];
    const v = zeros({ 0: 0.7, 6: 0.6, 7: 0.1 });
    const first = pickMeme(v, pool, s, { random: seededRandom(42) })?.id;
    const second = pickMeme(v, pool, s, { random: seededRandom(42) })?.id;
    expect(first).toBe(second);
    expect(first).toBeDefined();
  });

  it("appearance attributes break expression ties softly (never a veto)", () => {
    // Two memes with the SAME expression signature: appearance decides.
    const sig = zeros({ 0: 0.7, 6: 0.6, 7: 0.1 });
    const bearded: MatchableMeme = { id: "bearded", signature: sig, attributes: { beard: true } };
    const clean: MatchableMeme = { id: "clean", signature: sig, attributes: { beard: false } };
    const s = settings({ topK: 1, maxDistance: 10, attributeWeight: 0.06 });
    const v = zeros({ 0: 0.7, 6: 0.6, 7: 0.1 });
    expect(pickMeme(v, [bearded, clean], s, { visitorAttributes: { beard: true } })?.id).toBe(
      "bearded",
    );
    expect(pickMeme(v, [bearded, clean], s, { visitorAttributes: { beard: false } })?.id).toBe(
      "clean",
    );
    // Unknown visitor appearance → pure expression ranking (tie → either).
    expect(pickMeme(v, [bearded, clean], s)?.id).toBeDefined();
    // attributeWeight 0 disables appearance entirely.
    const off = settings({ topK: 1, maxDistance: 10, attributeWeight: 0 });
    expect(
      pickMeme(v, [bearded, clean], off, { visitorAttributes: { beard: true } }),
    ).not.toBeNull();
  });

  it("untagged memes are never penalized (legacy packs)", () => {
    const tagged = meme("tagged", zeros({ 0: 0.7, 6: 0.6 }));
    (tagged as MatchableMeme).attributes = { beard: true };
    const untagged = meme("untagged", zeros({ 0: 0.7, 6: 0.6 }));
    const s = settings({ topK: 1, maxDistance: 10, attributeWeight: 0.5 });
    const picked = pickMeme(zeros({ 0: 0.7, 6: 0.6 }), [tagged, untagged], s, {
      visitorAttributes: { beard: false },
    });
    expect(picked?.id).toBe("untagged");
  });

  it("distance 0 to a meme always wins when topK=1 regardless of seed", () => {
    const s = settings({ topK: 1, maxDistance: 10 });
    const v = zeros({ 0: 0.7, 6: 0.6, 7: 0.1 });
    for (let seed = 1; seed <= 20; seed++) {
      expect(pickMeme(v, [far, near], s, { random: seededRandom(seed) })?.id).toBe("near");
    }
  });
});
