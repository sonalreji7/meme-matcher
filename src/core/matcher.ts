import { attributePenalty, type PersonAttributes } from "./appearance";
import type { FeatureVector } from "./pack-schema";
import { DEFAULT_SETTINGS, type Settings } from "./settings";

/**
 * Matching core (PROJECT.md §6). Pure TypeScript: no DOM, no React, no Node.
 *
 * Matcher v2 — pattern+magnitude blended scorer.
 *
 * Why v2 exists: v1 scored absolute weighted-Euclidean distance between
 * the live vector and a meme signature. Real visitor expressions are much
 * WEAKER than actor stills (and every face has a nonzero resting blendshape
 * baseline), so absolute distance saturated ≈0.8–1.5 for *every* meme —
 * rankings were near-random and the "(1 − d/maxDistance)" percent pinned
 * at 0%. Visitors differ from actors mainly in magnitude, not in *which*
 * features fire, so v2 scores:
 *
 *   distance = patternWeight * patternDistance
 *            + (1 − patternWeight) * magnitudeDistance
 *
 * - patternDistance: weighted Euclidean distance between L2-normalized
 *   vectors (scale-invariant — "same expression, quieter" ≈ 0).
 * - magnitudeDistance: weighted Euclidean distance between the vectors
 *   after each is scaled to unit weighted RMS (keeps relative feature
 *   ratios, drops absolute loudness).
 * - Baseline calibration (optional): subtract the visitor's resting
 *   vector first (delta, clamped ≥0), so "delta from YOUR neutral"
 *   compares against stills measured from THEIR neutral.
 *
 * Scale: identical ≈ 0; unrelated expressions ≈ 0.8–1.4. maxDistance
 * (default 0.95) and matchPercent (below) are calibrated to this scale.
 *
 * Live pipeline in the controller: smooth → baseline-subtract (if any)
 * → gain → clamp → expressiveness gate → hold stability → pick.
 * Debug overlay / admin test panel call rankMemes with the same settings.
 */

/** Minimal meme shape the matcher needs. Full `Meme` satisfies this. */
export interface MatchableMeme {
  id: string;
  enabled?: boolean;
  signature: readonly number[];
  /**
   * Person-appearance tags (skin tone, beard, mustache, glasses,
   * hairstyle). Optional — untagged memes are never penalized, so packs
   * written before appearance matching behave exactly as before.
   */
  attributes?: PersonAttributes;
}

/**
 * Appearance-adjusted distance: expression distance plus a soft penalty
 * for tagged attributes that disagree with the visitor's detected
 * appearance. `attributeWeight` (settings) scales it; 0 or unknown
 * attributes on either side = pure expression distance. Exported so the
 * controller's match % uses the same number ranking used.
 */
export function appearanceDistance<M extends MatchableMeme>(
  vec: FeatureVector,
  meme: M,
  visitor: PersonAttributes | null | undefined,
  settings: Settings,
  scorer: Scorer = blendedScorer,
): number {
  const expr = scorer(vec, meme.signature, settings.weights, settings.patternWeight);
  const w = settings.attributeWeight ?? 0;
  if (w <= 0 || !visitor || !meme.attributes) return expr;
  return expr + w * attributePenalty(visitor, meme.attributes);
}

export type Scorer = (
  a: readonly number[],
  b: readonly number[],
  weights: readonly number[],
  patternWeight?: number,
) => number;

/** Weighted Euclidean distance on raw vectors (v1; kept for tests/tools). */
export const weightedEuclidean: Scorer = (a, b, weights) => {
  const n = Math.min(a.length, b.length, weights.length);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const w = weights[i] ?? 1;
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    sum += w * d * d;
  }
  return Math.sqrt(sum);
};

/** Cosine distance (1 − cosine similarity), weights applied as scaling. */
export const cosineScorer: Scorer = (a, b, weights) => {
  const n = Math.min(a.length, b.length, weights.length);
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < n; i++) {
    const w = weights[i] ?? 1;
    const av = (a[i] ?? 0) * w;
    const bv = (b[i] ?? 0) * w;
    dot += av * bv;
    magA += av * av;
    magB += bv * bv;
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  if (denom === 0) return 1;
  const clamped = Math.max(-1, Math.min(1, dot / denom));
  return 1 - clamped;
};

function weightedNorm(v: readonly number[], weights: readonly number[]): number {
  let sum = 0;
  const n = Math.min(v.length, weights.length);
  for (let i = 0; i < n; i++) {
    const x = (v[i] ?? 0) * Math.sqrt(Math.max(0, weights[i] ?? 1));
    sum += x * x;
  }
  return Math.sqrt(sum);
}

/**
 * v2 default scorer: blended pattern (scale-invariant) + magnitude.
 * `patternWeight` in [0,1]: 1 = pure pattern, 0 = pure magnitude.
 *
 * - patternDistance: weighted Euclidean between L2-normalized vectors.
 *   Same expression at half strength ≈ 0 (scale-invariant identity).
 * - magnitudeDistance: weighted Euclidean between RAW vectors, but with
 *   the *stronger* vector scaled down to the weaker one's norm first.
 *   This penalizes "your loud feature is one the still barely has"
 *   (ratio mismatch) without punishing a globally quieter face — the
 *   exact failure of v1 absolute Euclidean and of double-normalizing.
 */
export const blendedScorer: Scorer = (
  a,
  b,
  weights,
  patternWeight = DEFAULT_SETTINGS.patternWeight,
) => {
  const pw = Math.max(0, Math.min(1, patternWeight));
  const na = weightedNorm(a, weights);
  const nb = weightedNorm(b, weights);
  if (na === 0 || nb === 0) {
    return weightedEuclidean(a, b, weights);
  }
  const n = Math.min(a.length, b.length, weights.length);
  let patternSq = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.sqrt(Math.max(0, weights[i] ?? 1));
    const d = ((a[i] ?? 0) * w) / na - ((b[i] ?? 0) * w) / nb;
    patternSq += d * d;
  }
  const patternDistance = Math.sqrt(patternSq);

  // Magnitude: scale the stronger vector to the weaker vector's norm,
  // then compare. Identical ratios at any loudness → 0; a feature the
  // other vector doesn't have → penalized in proportion.
  const scaleToWeaker = (v: readonly number[], from: number, to: number) =>
    from > 0 ? v.map((x) => (x * to) / from) : [...v];
  const aScaled = na <= nb ? [...a] : scaleToWeaker(a, na, nb);
  const bScaled = nb <= na ? [...b] : scaleToWeaker(b, nb, na);
  const magnitudeDistance = weightedEuclidean(aScaled, bScaled, weights);

  return pw * patternDistance + (1 - pw) * magnitudeDistance;
};

/** Exponential smoothing: out = alpha*next + (1−alpha)*prev, per feature. */
export function smooth(
  prev: readonly number[] | null | undefined,
  next: readonly number[],
  alpha: number,
): number[] {
  const a = Math.max(0, Math.min(1, alpha));
  if (!prev || prev.length !== next.length) return [...next];
  return next.map((v, i) => a * v + (1 - a) * (prev[i] ?? 0));
}

/** Multiply by gain and clamp each value to 0..1. */
export function applyGain(vec: readonly number[], gain: number): number[] {
  return vec.map((v) => {
    const scaled = v * gain;
    return scaled < 0 ? 0 : scaled > 1 ? 1 : scaled;
  });
}

/**
 * Subtract a resting baseline vector, clamped at 0 (v2 calibration).
 * `strength` scales the subtraction: 1.5 (default) removes the neutral
 * face fully and a bit beyond, so resting features read as "no signal".
 */
export function subtractBaseline(
  vec: readonly number[],
  baseline: readonly number[] | null | undefined,
  strength = 1,
): number[] {
  if (!baseline) return [...vec];
  const s = Math.max(0, strength);
  return vec.map((v, i) => Math.max(0, v - s * (baseline[i] ?? 0)));
}

/** Sum of the vector — the "how expressive is this frame?" measure. */
export function expressiveness(vec: readonly number[]): number {
  let sum = 0;
  for (const v of vec) sum += v;
  return sum;
}

/** Distance between two vectors under the given settings (v2 blended). */
export function distance(
  a: readonly number[],
  b: readonly number[],
  settings: Pick<Settings, "weights" | "patternWeight"> = DEFAULT_SETTINGS,
  scorer: Scorer = blendedScorer,
): number {
  return scorer(a, b, settings.weights, settings.patternWeight);
}

export interface ScoredMeme<M extends MatchableMeme = MatchableMeme> {
  meme: M;
  distance: number;
}

/** Score enabled memes nearest-first. */
export function rankMemes<M extends MatchableMeme>(
  vec: FeatureVector,
  memes: readonly M[],
  settings: Settings,
  scorer: Scorer = blendedScorer,
  visitorAttributes?: PersonAttributes | null,
): ScoredMeme<M>[] {
  return memes
    .filter((m) => m.enabled !== false)
    .map((meme) => ({
      meme,
      distance: appearanceDistance(vec, meme, visitorAttributes, settings, scorer),
    }))
    .sort((x, y) => x.distance - y.distance);
}

export interface PickOptions {
  /** Ids played most recently, most-recent-first. */
  recentIds?: readonly string[];
  /** Visitor's detected appearance (soft tie-breaker; see appearanceDistance). */
  visitorAttributes?: PersonAttributes | null;
  /** Seedable RNG returning [0,1). Defaults to Math.random. */
  random?: () => number;
  scorer?: Scorer;
}

/**
 * Pick a meme for a held expression (PROJECT.md §6, v2 scale):
 * 1. Rank enabled memes by blended distance.
 * 2. If the nearest is beyond maxDistance → null.
 * 3. Pool = topK nearest, minus recent plays (skipped unless that would
 *    drop the pool below topK).
 * 4. Weighted pick ∝ 1/(d + 0.05).
 */
export function pickMeme<M extends MatchableMeme>(
  vec: FeatureVector,
  memes: readonly M[],
  settings: Settings,
  opts: PickOptions = {},
): M | null {
  const scorer = opts.scorer ?? blendedScorer;
  const random = opts.random ?? Math.random;
  const ranked = rankMemes(vec, memes, settings, scorer, opts.visitorAttributes);
  if (ranked.length === 0) return null;

  const nearest = ranked[0];
  if (!nearest || nearest.distance > settings.maxDistance) return null;

  const k = Math.max(1, settings.topK);
  let rankedPool = ranked;
  if (opts.recentIds && opts.recentIds.length > 0 && settings.recentSkip > 0) {
    const skipSet = new Set(opts.recentIds.slice(0, settings.recentSkip));
    const filtered = ranked.filter((s) => !skipSet.has(s.meme.id));
    // Skip recents only when at least topK candidates remain; otherwise
    // keep the full ranked list so the pool never drops below topK.
    if (filtered.length >= k) rankedPool = filtered;
  }
  const pool = rankedPool.slice(0, k);

  if (pool.length === 1) return pool[0]!.meme;

  const weights = pool.map((s) => 1 / (s.distance + 0.05));
  const total = weights.reduce((acc, w) => acc + w, 0);
  let roll = random() * total;
  for (let i = 0; i < pool.length; i++) {
    roll -= weights[i]!;
    if (roll <= 0) return pool[i]!.meme;
  }
  return pool[pool.length - 1]!.meme;
}

/**
 * Calibrated match percentage for the reveal screen (v2).
 * Blended distances: near-identical pattern ≈ 0.05–0.2 → 85–100%;
 * at maxDistance → ~35% floor (still a "match", just a loose one);
 * beyond → decays toward 0. Monotonic, never pinned at 0 for a real pick.
 */
export function matchPercentFor(d: number, maxDistance: number): number {
  if (!Number.isFinite(d) || d < 0) return 0;
  const md = Math.max(0.05, maxDistance);
  const pct = 100 - (d / md) * 65 - Math.max(0, d - md) * 40;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

/**
 * Convenience: full live-vector prep (smooth → baseline → gain → clamp).
 * Expressiveness gating stays with the caller:
 * `expressiveness(vec) < settings.minExpressiveness` → ignore frame.
 */
export function prepareVector(
  prev: readonly number[] | null | undefined,
  next: readonly number[],
  settings: Settings,
  baseline?: readonly number[] | null,
): number[] {
  const smoothed = smooth(prev, next, settings.smoothing);
  const calibrated =
    settings.baselineCalibration > 0 && baseline
      ? subtractBaseline(smoothed, baseline, settings.baselineCalibration)
      : smoothed;
  return applyGain(calibrated, settings.gain);
}

/** Deterministic RNG (mulberry32) for tests. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
