import { z } from "zod";

/**
 * Tuning values for the matcher / player (PROJECT.md §6, §7).
 * All defaults live here; a pack may override any subset via `settings`
 * in pack.json, so tuning needs no redeploy.
 *
 * Matcher v2 (Step 13+ tuning pass): scoring is a blended
 * pattern+magnitude distance (scale-invariant), so weights/maxDistance
 * live on a calibrated 0..~1.5 scale — see matcher.ts. The old
 * absolute-Euclidean defaults (all weights 1, maxDistance 1.2) produced
 * meaningless "0% match" readings against real blendshape magnitudes.
 *
 * `featureNames` (14) and the left/right averaging map live in features.ts.
 * The per-feature `weights` array is positional: weights[i] applies to
 * featureNames[i] (order: see pack-schema FEATURE_NAMES).
 */

export const SETTINGS_FEATURE_COUNT = 14;

const finiteNonNegative = z.number().finite().nonnegative();

/** Per-feature weights, positional against featureNames. */
export const featureWeightsSchema = z
  .array(z.number().finite().min(0).max(5))
  .length(SETTINGS_FEATURE_COUNT, {
    message: `weights must have exactly ${SETTINGS_FEATURE_COUNT} entries (one per feature)`,
  });

/**
 * Default per-feature weights (matcher v2), aligned with FEATURE_NAMES:
 *   browDown, browInnerUp, browOuterUp, eyeBlink, eyeSquint, eyeWide,
 *   jawOpen, mouthSmile, mouthFrown, mouthPucker, mouthFunnel,
 *   cheekPuff, noseSneer, mouthPress
 * Identity-bearing features (jaw, mouth, brows) weigh most; blink is
 * mostly noise for expression identity, so it weighs least.
 */
export const DEFAULT_FEATURE_WEIGHTS: number[] = [
  1.2, // browDown
  1.2, // browInnerUp
  1.0, // browOuterUp
  0.3, // eyeBlink (noise-prone)
  0.8, // eyeSquint
  1.0, // eyeWide
  1.4, // jawOpen
  1.4, // mouthSmile
  1.2, // mouthFrown
  1.0, // mouthPucker
  1.0, // mouthFunnel
  0.6, // cheekPuff
  0.8, // noseSneer
  1.0, // mouthPress
];

export const settingsSchema = z.object({
  /** Exponential smoothing factor in [0,1]: out = alpha*next + (1-alpha)*prev. */
  smoothing: z.number().min(0).max(1).default(0.4),
  /** Scalar applied to the smoothed vector before clamping to 0..1. */
  gain: z.number().min(0).max(5).default(1.15),
  /**
   * Frames whose vector sum is below this are ignored (neutral face).
   * Real neutral faces sum ≈0.2–0.6; expressions exceed ~1.0. (v1's 0.9
   * rejected many genuine visitor expressions.)
   */
  minExpressiveness: finiteNonNegative.default(0.75),
  /**
   * A hold is stable while the live vector stays within this weighted
   * pattern distance of the anchor vector.
   */
  stableTolerance: finiteNonNegative.default(0.35),
  /** How long the expression must be held before a match is picked, ms. */
  holdMs: z.number().int().min(0).default(500),
  /** Pick among this many nearest memes, weighted by 1/(d+0.05). */
  topK: z.number().int().min(1).default(3),
  /** Skip this many most-recently-played meme ids (unless pool would shrink below topK). */
  recentSkip: z.number().int().min(0).default(8),
  /**
   * If the nearest meme is beyond this blended distance, return no match.
   * Blended scale: identical pattern ≈0, unrelated ≈0.8–1.4.
   */
  maxDistance: finiteNonNegative.default(0.95),
  /** Pause after a reveal before returning to ready, ms. */
  cooldownMs: z.number().int().min(0).default(800),
  /**
   * Minimum time a reveal stays on screen (image + caption), ms — even if
   * the clip errors, is missing, or is shorter than this. The reveal ends
   * when BOTH the audio has finished (or failed) AND this floor has
   * elapsed, so a matched meme is never a sub-second flash. A hard cap
   * (see revealCapMs) guards against a hung stream.
   */
  minRevealMs: z.number().int().min(0).max(10_000).default(2000),
  /** Kiosk mode: idle time in ready before attract, ms. */
  idleResetMs: z.number().int().min(0).default(20_000),
  /** Per-feature weights for weighted distance. */
  weights: featureWeightsSchema.default(() => [...DEFAULT_FEATURE_WEIGHTS]),
  /**
   * Matcher v2: how much the scorer cares about expression PATTERN
   * (which features fire) vs MAGNITUDE (how strongly).
   * 0 = pure magnitude (v1 Euclidean), 1 = pure pattern (scale-invariant).
   * 0.65 favours pattern — visitors are weaker than actors, so pattern
   * must dominate; magnitude still breaks ties toward bolder stills.
   */
  patternWeight: z.number().min(0).max(1).default(0.65),
  /**
   * Matcher v2: resting-face (neutral) calibration. When >0, the first
   * frames in ready estimate the visitor's neutral vector and later
   * vectors are measured relative to it (delta = live − neutral,
   * clamped ≥0). 0 disables (legacy absolute scoring).
   */
  baselineCalibration: z.number().min(0).max(3).default(1.5),
  /** Seconds of neutral face sampled for baseline calibration at ready. */
  baselineSeconds: z.number().min(0).max(10).default(1.5),
  /**
   * Appearance-match strength (skin tone / beard / mustache / glasses /
   * hairstyle — core/appearance.ts). Added to the expression distance as
   * `attributeWeight × Σ per-attribute mismatch (0..~4.6)`. Default 0.06:
   * a full beard-vs-clean mismatch adds ≈0.06 (a nudge between two
   * equally-expressive memes), four mismatches ≈0.28. 0 disables
   * appearance matching entirely (expression-only, legacy behaviour).
   * Untagged memes and unknown visitor attributes never penalize.
   */
  attributeWeight: z.number().min(0).max(1).default(0.06),
});

export type Settings = z.infer<typeof settingsSchema>;
export type PartialSettings = z.input<typeof settingsSchema>;

/** Full defaults (every field resolved). Safe to treat as readonly. */
export const DEFAULT_SETTINGS: Settings = settingsSchema.parse({});

/**
 * Resolve a partial override (e.g. from pack.json) over the defaults.
 * Throws (ZodError) on invalid input — callers validate at the pack boundary.
 */
export function resolveSettings(partial?: PartialSettings | null): Settings {
  return settingsSchema.parse(partial ?? {});
}

/**
 * Shallow-merge a partial override under already-resolved `base` values and
 * re-validate. Used when a pack contributes its own `settings` block.
 */
export function mergeSettings(base: Settings, partial?: PartialSettings | null): Settings {
  if (!partial) return base;
  return settingsSchema.parse({ ...base, ...partial });
}
