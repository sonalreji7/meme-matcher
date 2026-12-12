import type { FeatureVector } from "./pack-schema";
import { DEFAULT_SETTINGS, type Settings } from "./settings";

/**
 * Matching core (PROJECT.md §6). Pure TypeScript: no DOM, no React, no Node.
 *
 * Live vector pipeline: smooth → gain → clamp → expressiveness gate → hold
 * stability is handled by the player controller (it needs timers); here we
 * provide the pure distance + pick logic the controller calls.
 */

/** Minimal meme shape the matcher needs. Full `Meme` satisfies this. */
export interface MatchableMeme {
  id: string;
  enabled?: boolean;
  signature: readonly number[];
}

export type Scorer = (
  a: readonly number[],
  b: readonly number[],
  weights: readonly number[],
) => number;

/** Weighted Euclidean distance — the default scorer. */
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

/** Cosine distance (1 − cosine similarity), rescaled to a comparable range. */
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

/** Sum of the vector — the "how expressive is this frame?" measure. */
export function expressiveness(vec: readonly number[]): number {
  let sum = 0;
  for (const v of vec) sum += v;
  return sum;
}

/** Distance between two vectors under the given settings' weights. */
export function distance(
  a: readonly number[],
  b: readonly number[],
  settings: Pick<Settings, "weights"> = DEFAULT_SETTINGS,
  scorer: Scorer = weightedEuclidean,
): number {
  return scorer(a, b, settings.weights);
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
  scorer: Scorer = weightedEuclidean,
): ScoredMeme<M>[] {
  return memes
    .filter((m) => m.enabled !== false)
    .map((meme) => ({ meme, distance: scorer(vec, meme.signature, settings.weights) }))
    .sort((x, y) => x.distance - y.distance);
}

export interface PickOptions {
  /** Ids played most recently, most-recent-first. */
  recentIds?: readonly string[];
  /** Seedable RNG returning [0,1). Defaults to Math.random. */
  random?: () => number;
  scorer?: Scorer;
}

/**
 * Pick a meme for a held expression (PROJECT.md §6):
 * 1. Rank enabled memes by weighted distance.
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
  const scorer = opts.scorer ?? weightedEuclidean;
  const random = opts.random ?? Math.random;
  const ranked = rankMemes(vec, memes, settings, scorer);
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
 * Convenience: full live-vector prep (smooth → gain → clamp).
 * Expressiveness gating stays with the caller:
 * `expressiveness(vec) < settings.minExpressiveness` → ignore frame.
 */
export function prepareVector(
  prev: readonly number[] | null | undefined,
  next: readonly number[],
  settings: Settings,
): number[] {
  return applyGain(smooth(prev, next, settings.smoothing), settings.gain);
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
