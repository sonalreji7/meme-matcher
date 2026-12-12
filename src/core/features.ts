import { FEATURE_NAMES, type FeatureVector } from "./pack-schema";

/**
 * Blendshape → 14-number feature vector (PROJECT.md §6).
 * Pure: no DOM, no React, no Node APIs.
 *
 * The SAME function builds live vectors (from the camera) and meme
 * signatures (from uploaded images), so admin extraction and live
 * matching can never drift apart.
 */

export { FEATURE_NAMES };
export type { FeatureVector };

/** Minimal shape of a MediaPipe blendshape category. */
export interface BlendshapeCategory {
  categoryName: string;
  score: number;
}

/**
 * Left/right averaging map (canonical 14 → MediaPipe category names).
 * Left/right pairs are averaged; unpaired features read one category.
 * MediaPipe Face Landmarker blendshape names (v0.10+):
 *   browDownLeft/Right, browInnerUp, browOuterUpLeft/Right,
 *   eyeBlinkLeft/Right, eyeSquintLeft/Right, eyeWideLeft/Right,
 *   jawOpen, mouthSmileLeft/Right, mouthFrownLeft/Right,
 *   mouthPucker, mouthFunnel, cheekPuff, noseSneerLeft/Right, mouthPressLeft/Right
 */
export const FEATURE_SOURCES: Record<string, readonly string[]> = {
  browDown: ["browDownLeft", "browDownRight"],
  browInnerUp: ["browInnerUp"],
  browOuterUp: ["browOuterUpLeft", "browOuterUpRight"],
  eyeBlink: ["eyeBlinkLeft", "eyeBlinkRight"],
  eyeSquint: ["eyeSquintLeft", "eyeSquintRight"],
  eyeWide: ["eyeWideLeft", "eyeWideRight"],
  jawOpen: ["jawOpen"],
  mouthSmile: ["mouthSmileLeft", "mouthSmileRight"],
  mouthFrown: ["mouthFrownLeft", "mouthFrownRight"],
  mouthPucker: ["mouthPucker"],
  mouthFunnel: ["mouthFunnel"],
  cheekPuff: ["cheekPuff"],
  noseSneer: ["noseSneerLeft", "noseSneerRight"],
  mouthPress: ["mouthPressLeft", "mouthPressRight"],
};

/** Positional source list, aligned with FEATURE_NAMES. */
export const FEATURE_SOURCE_LIST: readonly (readonly string[])[] = FEATURE_NAMES.map(
  (name) => FEATURE_SOURCES[name] ?? [],
);

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Convert MediaPipe blendshape categories to the canonical 14-vector.
 * Missing category names count as 0. Values are clamped to 0..1.
 * Accepts the raw `categories` array from a Face Landmarker result.
 */
export function toVector(categories: readonly BlendshapeCategory[]): FeatureVector {
  const byName = new Map<string, number>();
  for (const cat of categories) {
    if (cat && typeof cat.categoryName === "string" && Number.isFinite(cat.score)) {
      byName.set(cat.categoryName, cat.score);
    }
  }
  return FEATURE_SOURCE_LIST.map((sources) => {
    if (sources.length === 0) return 0;
    let sum = 0;
    for (const name of sources) sum += byName.get(name) ?? 0;
    return clamp01(sum / sources.length);
  });
}
