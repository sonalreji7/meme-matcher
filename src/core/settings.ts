import { z } from "zod";

/**
 * Tuning values for the matcher / player (PROJECT.md §6, §7).
 * All defaults live here; a pack may override any subset via `settings`
 * in pack.json, so tuning needs no redeploy.
 *
 * `featureNames` (14) and the left/right averaging map live in features.ts.
 * The per-feature `weights` array is positional: weights[i] applies to
 * featureNames[i]. Its length is enforced against FEATURE_NAMES.length when
 * the pack schema nests settings inside a pack (see pack-schema.ts), because
 * settings.ts must not import features.ts consts before they exist in
 * isolation — it only validates "14 numbers in 0..5".
 */

export const SETTINGS_FEATURE_COUNT = 14;

const finiteNonNegative = z.number().finite().nonnegative();

/** Per-feature weights, positional against featureNames. All 1 = plain Euclidean. */
export const featureWeightsSchema = z
  .array(z.number().finite().min(0).max(5))
  .length(SETTINGS_FEATURE_COUNT, {
    message: `weights must have exactly ${SETTINGS_FEATURE_COUNT} entries (one per feature)`,
  });

export const settingsSchema = z.object({
  /** Exponential smoothing factor in [0,1]: out = alpha*next + (1-alpha)*prev. */
  smoothing: z.number().min(0).max(1).default(0.4),
  /** Scalar applied to the smoothed vector before clamping to 0..1. */
  gain: z.number().min(0).max(5).default(1.2),
  /** Frames whose vector sum is below this are ignored (neutral face). */
  minExpressiveness: finiteNonNegative.default(0.9),
  /**
   * A hold is stable while the live vector stays within this weighted
   * distance of the anchor vector (PROJECT.md §6 "stableTolerance").
   */
  stableTolerance: finiteNonNegative.default(0.3),
  /** How long the expression must be held before a match is picked, ms. */
  holdMs: z.number().int().min(0).default(500),
  /** Pick among this many nearest memes, weighted by 1/(d+0.05). */
  topK: z.number().int().min(1).default(3),
  /** Skip this many most-recently-played meme ids (unless pool would shrink below topK). */
  recentSkip: z.number().int().min(0).default(8),
  /** If the nearest meme is farther than this, return no match. */
  maxDistance: finiteNonNegative.default(1.2),
  /** Pause after a reveal before returning to ready, ms. */
  cooldownMs: z.number().int().min(0).default(800),
  /** Kiosk mode: idle time in ready before attract, ms. */
  idleResetMs: z.number().int().min(0).default(20_000),
  /** Per-feature weights for weighted Euclidean distance. */
  weights: featureWeightsSchema.default(() => Array(SETTINGS_FEATURE_COUNT).fill(1)),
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
