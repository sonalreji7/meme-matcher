/**
 * Person-appearance attributes (added for better matching): skin tone,
 * beard, mustache, glasses, hairstyle. Pure TypeScript — no DOM, no React.
 *
 * Two halves:
 *  1. `PersonAttributes` — the shared vocabulary between pack memes
 *     (tagged in the admin), the live visitor (detected from the camera),
 *     and the matcher (soft penalty only — see matcher.ts).
 *  2. Pixel heuristics — MediaPipe Face Landmarker returns blendshapes +
 *     478-point landmarks ONLY (it deliberately knows nothing about skin
 *     tone, beards, glasses or haircuts). So live attributes are read by
 *     sampling pixels at landmark-defined regions of the video/image:
 *     cheeks/forehead for skin, jaw for beard, philtrum for mustache,
 *     eye line for glasses frames, above-forehead + side strips for hair.
 *     These are cheap, honest, low-confidence signals: every field can be
 *     "unknown" and the matcher treats unknown as no-op.
 *
 * Privacy/shape note: this is NOT recognition. No identity is computed,
 * stored, or sent anywhere; attributes exist only in-memory for the
 * current frame and in pack.json as admin-set tags on memes.
 */

import { z } from "zod";

/* ------------------------------------------------------------------ */
/* Vocabulary                                                          */
/* ------------------------------------------------------------------ */

/** Coarse skin-tone buckets (perceived lightness, not ethnicity). */
export const SKIN_TONES = ["fair", "medium", "tan", "deep"] as const;
export type SkinTone = (typeof SKIN_TONES)[number];

/** Hair silhouette classes. Keep coarse — live detection is low-resolution. */
export const HAIR_STYLES = ["bald", "short", "long", "bun", "curly", "straight"] as const;
export type HairStyle = (typeof HAIR_STYLES)[number];

/**
 * A person's appearance, as known for one face. Every field is optional:
 * absent/undefined = "not specified" (meme not tagged) or "unknown"
 * (could not detect). The matcher only penalizes a meme when BOTH the
 * meme's tag AND the visitor's detected value are present and different.
 */
export interface PersonAttributes {
  skinTone?: SkinTone;
  beard?: boolean;
  mustache?: boolean;
  glasses?: boolean;
  hairStyle?: HairStyle;
}

/** Zod schema for the pack/admin side (memes in pack.json). */
export const personAttributesSchema = z
  .object({
    skinTone: z.enum(SKIN_TONES).optional(),
    beard: z.boolean().optional(),
    mustache: z.boolean().optional(),
    glasses: z.boolean().optional(),
    hairStyle: z.enum(HAIR_STYLES).optional(),
  })
  .strict();

export const ATTRIBUTE_KEYS = ["skinTone", "beard", "mustache", "glasses", "hairStyle"] as const;
export type AttributeKey = (typeof ATTRIBUTE_KEYS)[number];

export const ATTRIBUTE_LABELS: Record<AttributeKey, string> = {
  skinTone: "Skin tone",
  beard: "Beard",
  mustache: "Mustache",
  glasses: "Glasses",
  hairStyle: "Hairstyle",
};

/** Human-readable one-liner for chips/debug, e.g. "tan · beard · glasses · bun". */
export function describeAttributes(attrs: PersonAttributes | null | undefined): string {
  if (!attrs) return "unknown";
  const parts: string[] = [];
  if (attrs.skinTone) parts.push(attrs.skinTone);
  if (attrs.beard) parts.push("beard");
  if (attrs.mustache) parts.push("mustache");
  if (attrs.glasses) parts.push(attrs.glasses ? "glasses" : "no glasses");
  if (attrs.hairStyle) parts.push(attrs.hairStyle);
  return parts.length > 0 ? parts.join(" · ") : "unknown";
}

/**
 * Per-attribute mismatch penalty (matcher.ts adds `attributeWeight × Σ`).
 * Returns 0..1 per present-and-conflicting attribute:
 *  - boolean (beard/mustache/glasses): 1 on conflict.
 *  - skinTone: distance on the lightness ladder / 3 (adjacent = ⅓).
 *  - hairStyle: 0.6 — hairstyle is the least reliable signal, and
 *    "short vs straight" type disagreements are common.
 * Absent on either side = 0 (untagged memes / undetected visitor: no-op,
 * which keeps every existing meme matching exactly as before).
 */
export function attributePenalty(
  visitor: PersonAttributes | null | undefined,
  meme: PersonAttributes | null | undefined,
): number {
  if (!visitor || !meme) return 0;
  let p = 0;
  if (visitor.skinTone && meme.skinTone) {
    const d = Math.abs(SKIN_TONES.indexOf(visitor.skinTone) - SKIN_TONES.indexOf(meme.skinTone));
    p += d / 3;
  }
  if (visitor.beard !== undefined && meme.beard !== undefined && visitor.beard !== meme.beard) {
    p += 1;
  }
  if (
    visitor.mustache !== undefined &&
    meme.mustache !== undefined &&
    visitor.mustache !== meme.mustache
  ) {
    p += 1;
  }
  if (
    visitor.glasses !== undefined &&
    meme.glasses !== undefined &&
    visitor.glasses !== meme.glasses
  ) {
    p += 1;
  }
  if (visitor.hairStyle && meme.hairStyle && visitor.hairStyle !== meme.hairStyle) {
    p += 0.6;
  }
  return p;
}

/* ------------------------------------------------------------------ */
/* Pixel heuristics (pure over an RGBA sampler + landmarks)            */
/* ------------------------------------------------------------------ */

/** Minimal pixel source: face.ts adapts <video>/ImageBitmap to this. */
export interface PixelSampler {
  width: number;
  height: number;
  /** RGBA at integer pixel coords; null when out of bounds. */
  pixelAt(x: number, y: number): { r: number; g: number; b: number } | null;
}

export interface LandmarkPoint {
  x: number;
  y: number;
}

/**
 * MediaPipe face-mesh indices used below. Standard 468-point topology
 * (Face Landmarker returns 478 with iris points; the first 468 match).
 * Forehead centre 10, temples 103/332, cheeks  cheekbones 116/345,
 * jaw 152 (chin), upper lip 13, philtrum ~  (between nose 1 and lip 13):
 * sample just above landmark 13. Eyes: left-eye corners 33/133, right
 * 362/263, bridge 168; glasses sit on the eye line, frames just outside
 * the corners and across the bridge.
 */
export const APPEARANCE_LANDMARKS = {
  forehead: 10,
  templeL: 103,
  templeR: 332,
  cheekL: 116,
  cheekR: 345,
  chin: 152,
  jawL: 172,
  jawR: 397,
  upperLip: 13,
  nose: 1,
  eyeOuterL: 33,
  eyeInnerL: 133,
  eyeInnerR: 362,
  eyeOuterR: 263,
  bridge: 168,
} as const;

interface RGB {
  r: number;
  g: number;
  b: number;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Perceived lightness (WCAG relative luminance, gamma-ish weights). */
export function luminance({ r, g, b }: RGB): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** Skin-tone bucket from average cheek+forehead luminance. */
export function skinToneFromLuminance(lum: number): SkinTone {
  if (lum >= 0.62) return "fair";
  if (lum >= 0.45) return "medium";
  if (lum >= 0.3) return "tan";
  return "deep";
}

function sampleAt(
  sampler: PixelSampler,
  landmarks: readonly LandmarkPoint[],
  index: number,
  dx = 0,
  dy = 0,
): RGB | null {
  const lm = landmarks[index];
  if (!lm || !Number.isFinite(lm.x) || !Number.isFinite(lm.y)) return null;
  return sampler.pixelAt(
    Math.round((lm.x + dx) * sampler.width),
    Math.round((lm.y + dy) * sampler.height),
  );
}

function average(colors: readonly (RGB | null)[]): RGB | null {
  const valid = colors.filter((c): c is RGB => c !== null);
  if (valid.length === 0) return null;
  const sum = valid.reduce(
    (acc, c) => ({ r: acc.r + c.r, g: acc.g + c.g, b: acc.b + c.b }),
    { r: 0, g: 0, b: 0 },
  );
  return { r: sum.r / valid.length, g: sum.g / valid.length, b: sum.b / valid.length };
}

/**
 * Darkness of a region relative to nearby skin: beard/mustache hair reads
 * much darker than cheek skin, while skin (any tone) reads close to it.
 * Returns 0..1 where 1 = hair-black vs skin. Thresholded by callers.
 */
function darknessVsSkin(region: RGB | null, skin: RGB | null): number | null {
  if (!region || !skin) return null;
  const skinLum = luminance(skin);
  if (skinLum < 0.08) return null; // too dark to judge against
  return clamp01(1 - luminance(region) / skinLum);
}

/**
 * Eyeglass-frame signal: frames are dark linear structures crossing the
 * eye line near the outer corners + bridge, where skin/eyes are not.
 * Sample just OUTSIDE each outer corner and on the bridge; count how
 * many read "hair-dark" vs local skin. Needs ≥2 of 3 to call glasses.
 * (Thin/light frames and sunglasses both partially register; this is a
 * soft signal — never a hard gate.)
 */
function detectGlasses(
  sampler: PixelSampler,
  landmarks: readonly LandmarkPoint[],
  skin: RGB | null,
): boolean | undefined {
  const L = APPEARANCE_LANDMARKS;
  const spots = [
    sampleAt(sampler, landmarks, L.eyeOuterL, -0.02, 0),
    sampleAt(sampler, landmarks, L.eyeOuterR, 0.02, 0),
    sampleAt(sampler, landmarks, L.bridge, 0, -0.005),
  ];
  const darkness = spots.map((s) => darknessVsSkin(s, skin));
  const judged = darkness.filter((d): d is number => d !== null);
  if (judged.length < 2) return undefined;
  const darkCount = judged.filter((d) => d > 0.45).length;
  return darkCount >= 2;
}

/**
 * Hairstyle from silhouette sampling: above the forehead (hairline strip),
 * and down both sides of the face near temple-to-jaw height (long hair
 * covers those strips; short/bald does not).
 *  - No dark pixels above forehead → bald (or hair cropped/lit — matcher
 *    treats hairstyle as the weakest signal for exactly this reason).
 *  - Dark above + dark on both sides low → long.
 *  - Dark above only + a dark knot sampled high-centre → bun-ish; we do
 *    not confidently distinguish bun/curly/straight at webcam resolution,
 *    so those collapse to "short" unless long/bald is clear. Curly vs
 *    straight needs texture analysis we won't fake.
 */
function detectHairStyle(
  sampler: PixelSampler,
  landmarks: readonly LandmarkPoint[],
  skin: RGB | null,
): HairStyle | undefined {
  const L = APPEARANCE_LANDMARKS;
  const forehead = landmarks[L.forehead];
  if (!forehead || !skin) return undefined;
  // Sample a small vertical strip above the hairline (forehead landmark
  // sits on the forehead, ~4–6% of frame height below the hairline on a
  // centred face): probe several offsets and take the DARKEST read, so
  // a receded hairline or a slightly-high probe doesn't read "bald".
  // Skin-coloured at every probe → bald.
  let aboveDark: number | null = null;
  for (const dy of [-0.04, -0.055, -0.07]) {
    const d = darknessVsSkin(sampleAt(sampler, landmarks, L.forehead, 0, dy), skin);
    if (d !== null) aboveDark = aboveDark === null ? d : Math.max(aboveDark, d);
  }
  if (aboveDark === null) return undefined;
  if (aboveDark < 0.35) return "bald";

  // Side strips: temples pushed down toward jaw level (≈ chin height −10%).
  const chin = landmarks[L.chin];
  const templeL = landmarks[L.templeL];
  const templeR = landmarks[L.templeR];
  if (!chin || !templeL || !templeR) return "short";
  const sideY = (templeL.y + chin.y) / 2;
  const sideL = sampler.pixelAt(
    Math.round((templeL.x - 0.03) * sampler.width),
    Math.round(sideY * sampler.height),
  );
  const sideR = sampler.pixelAt(
    Math.round((templeR.x + 0.03) * sampler.width),
    Math.round(sideY * sampler.height),
  );
  const sideDarkL = darknessVsSkin(sideL, skin) ?? 0;
  const sideDarkR = darknessVsSkin(sideR, skin) ?? 0;
  if (sideDarkL > 0.4 && sideDarkR > 0.4) return "long";
  return "short";
}

/**
 * Full per-frame appearance read. Cheap ( ~15 pixel samples) so it can run
 * every frame; the controller smooths temporal noise (majority vote over
 * a short window) before feeding the matcher.
 */
export function detectAppearance(
  sampler: PixelSampler,
  landmarks: readonly LandmarkPoint[],
): PersonAttributes {
  const L = APPEARANCE_LANDMARKS;
  const skinSamples = average([
    sampleAt(sampler, landmarks, L.cheekL),
    sampleAt(sampler, landmarks, L.cheekR),
    sampleAt(sampler, landmarks, L.forehead, 0, 0.02),
  ]);

  const out: PersonAttributes = {};
  if (skinSamples) {
    out.skinTone = skinToneFromLuminance(luminance(skinSamples));
  }

  // Beard: jaw + chin region reads dark vs cheek skin.
  const jaw = average([
    sampleAt(sampler, landmarks, L.chin, 0, -0.01),
    sampleAt(sampler, landmarks, L.jawL),
    sampleAt(sampler, landmarks, L.jawR),
  ]);
  const beardDark = darknessVsSkin(jaw, skinSamples);
  if (beardDark !== null) out.beard = beardDark > 0.35;

  // Mustache: strip just above the upper lip (philtrum), below the nose.
  const nose = landmarks[L.nose];
  const lip = landmarks[L.upperLip];
  if (nose && lip) {
    const midY = (nose.y + lip.y) / 2;
    const stache = sampler.pixelAt(
      Math.round(lip.x * sampler.width),
      Math.round(midY * sampler.height),
    );
    const d = darknessVsSkin(stache, skinSamples);
    if (d !== null) out.mustache = d > 0.4;
  }

  const glasses = detectGlasses(sampler, landmarks, skinSamples);
  if (glasses !== undefined) out.glasses = glasses;

  const hair = detectHairStyle(sampler, landmarks, skinSamples);
  if (hair !== undefined) out.hairStyle = hair;

  return out;
}

/**
 * Temporal majority smoothing for live attributes: appearance doesn't
 * change frame-to-frame, but pixel samples flicker with pose/light.
 * Keep the last N reads; each field takes its majority (ties → latest).
 * Pure and unit-testable.
 */
export function smoothAttributes(
  history: readonly PersonAttributes[],
  windowSize = 15,
): PersonAttributes {
  const recent = history.slice(-windowSize);
  if (recent.length === 0) return {};
  const out: PersonAttributes = {};

  const maj = <T,>(pick: (a: PersonAttributes) => T | undefined): T | undefined => {
    const votes = recent.map(pick).filter((v): v is T => v !== undefined);
    if (votes.length === 0) return undefined;
    const counts = new Map<T, number>();
    for (const v of votes) counts.set(v, (counts.get(v) ?? 0) + 1);
    let best: T | undefined;
    let bestN = -1;
    for (const v of votes) {
      const n = counts.get(v) ?? 0;
      if (n >= bestN) {
        bestN = n;
        best = v;
      }
    }
    return best;
  };

  const skin = maj((a) => a.skinTone);
  if (skin) out.skinTone = skin;
  const beard = maj((a) => a.beard);
  if (beard !== undefined) out.beard = beard;
  const mustache = maj((a) => a.mustache);
  if (mustache !== undefined) out.mustache = mustache;
  const glasses = maj((a) => a.glasses);
  if (glasses !== undefined) out.glasses = glasses;
  const hair = maj((a) => a.hairStyle);
  if (hair) out.hairStyle = hair;
  return out;
}
