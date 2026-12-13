import { describe, expect, it } from "vitest";
import {
  APPEARANCE_LANDMARKS,
  attributePenalty,
  describeAttributes,
  detectAppearance,
  luminance,
  personAttributesSchema,
  skinToneFromLuminance,
  smoothAttributes,
  type LandmarkPoint,
  type PixelSampler,
} from "@/core/appearance";

/**
 * Appearance attributes: skin tone, beard, mustache, glasses, hairstyle.
 * MediaPipe gives blendshapes + landmarks only, so these are pixel
 * heuristics at landmark regions — honest, low-confidence, and every
 * field may stay unknown. Tests drive them with a synthetic sampler +
 * landmark layout (front-facing face in a 100x100 frame).
 */

const W = 100;
const H = 100;

/** Landmarks for a front-facing face centred in the frame. */
function faceLandmarks(): LandmarkPoint[] {
  const lm: LandmarkPoint[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  const set = (i: number, x: number, y: number) => {
    lm[i] = { x, y };
  };
  set(APPEARANCE_LANDMARKS.forehead, 0.5, 0.3);
  set(APPEARANCE_LANDMARKS.templeL, 0.32, 0.36);
  set(APPEARANCE_LANDMARKS.templeR, 0.68, 0.36);
  set(APPEARANCE_LANDMARKS.cheekL, 0.38, 0.48);
  set(APPEARANCE_LANDMARKS.cheekR, 0.62, 0.48);
  set(APPEARANCE_LANDMARKS.chin, 0.5, 0.72);
  set(APPEARANCE_LANDMARKS.jawL, 0.42, 0.62);
  set(APPEARANCE_LANDMARKS.jawR, 0.58, 0.62);
  set(APPEARANCE_LANDMARKS.upperLip, 0.5, 0.62);
  set(APPEARANCE_LANDMARKS.nose, 0.5, 0.54);
  set(APPEARANCE_LANDMARKS.eyeOuterL, 0.4, 0.42);
  set(APPEARANCE_LANDMARKS.eyeInnerL, 0.47, 0.42);
  set(APPEARANCE_LANDMARKS.eyeInnerR, 0.53, 0.42);
  set(APPEARANCE_LANDMARKS.eyeOuterR, 0.6, 0.42);
  set(APPEARANCE_LANDMARKS.bridge, 0.5, 0.42);
  return lm;
}

/** Sampler where a painter function colours each pixel by coords. */
function sampler(paint: (x: number, y: number) => { r: number; g: number; b: number }): PixelSampler {
  return {
    width: W,
    height: H,
    pixelAt(x, y) {
      if (x < 0 || y < 0 || x >= W || y >= H) return null;
      return paint(x, y);
    },
  };
}

const skin = { r: 180, g: 130, b: 100 }; // luminance ≈ 0.55 → "medium"
const darkHair = { r: 25, g: 20, b: 18 };

describe("skinToneFromLuminance ladder", () => {
  it("buckets lightness into fair/medium/tan/deep", () => {
    expect(skinToneFromLuminance(0.9)).toBe("fair");
    expect(skinToneFromLuminance(0.55)).toBe("medium");
    expect(skinToneFromLuminance(0.38)).toBe("tan");
    expect(skinToneFromLuminance(0.15)).toBe("deep");
  });
});

describe("detectAppearance (pixel heuristics at landmark regions)", () => {
  it("clean-shaven, no glasses, hair on top → skin read, beard/mustache/glasses false, short hair", () => {
    // Everything skin except a dark strip above the forehead (hair).
    const s = sampler((_x, y) => (y < 26 ? darkHair : skin));
    const a = detectAppearance(s, faceLandmarks());
    expect(a.skinTone).toBe("medium");
    expect(a.beard).toBe(false);
    expect(a.mustache).toBe(false);
    expect(a.glasses).toBe(false);
    expect(a.hairStyle).toBe("short");
  });

  it("dark jaw + philtrum → beard and mustache detected", () => {
    const s = sampler((x, y) => {
      const inJaw = y >= 60 && y <= 74 && x >= 40 && x <= 60;
      const inPhiltrum = y >= 56 && y <= 59 && x >= 46 && x <= 54;
      return inJaw || inPhiltrum ? darkHair : skin;
    });
    const a = detectAppearance(s, faceLandmarks());
    expect(a.beard).toBe(true);
    expect(a.mustache).toBe(true);
  });

  it("dark frame spots on the eye line → glasses detected", () => {
    const s = sampler((x, y) => {
      const onEyeLine = y >= 41 && y <= 43;
      const atFrame =
        (x >= 36 && x <= 39) || (x >= 61 && x <= 64) || (x >= 49 && x <= 51);
      return onEyeLine && atFrame ? darkHair : skin;
    });
    expect(detectAppearance(s, faceLandmarks()).glasses).toBe(true);
  });

  it("skin-coloured above the forehead → bald; dark down both sides → long", () => {
    const bald = detectAppearance(sampler(() => skin), faceLandmarks());
    expect(bald.hairStyle).toBe("bald");

    const long = detectAppearance(
      sampler((x, y) => {
        const above = y < 26;
        const sides = y >= 30 && y <= 62 && (x <= 30 || x >= 70);
        return above || sides ? darkHair : skin;
      }),
      faceLandmarks(),
    );
    expect(long.hairStyle).toBe("long");
  });

  it("no landmarks / empty sampler → all unknown (matcher no-op)", () => {
    const a = detectAppearance(sampler(() => skin), []);
    expect(a).toEqual({});
  });
});

describe("attributePenalty", () => {
  it("identical appearance → 0", () => {
    const a = { skinTone: "tan" as const, beard: true, glasses: false, hairStyle: "short" as const };
    expect(attributePenalty(a, { ...a })).toBe(0);
  });

  it("untagged meme or unknown visitor → 0 (legacy packs unaffected)", () => {
    expect(attributePenalty({ beard: true }, {})).toBe(0);
    expect(attributePenalty({ beard: true }, undefined)).toBe(0);
    expect(attributePenalty({}, { beard: false })).toBe(0);
    expect(attributePenalty(null, { beard: false })).toBe(0);
  });

  it("boolean conflicts count 1 each; skin ladder scales; hair is soft (0.6)", () => {
    expect(attributePenalty({ beard: true }, { beard: false })).toBe(1);
    expect(attributePenalty({ glasses: true }, { glasses: false })).toBe(1);
    expect(attributePenalty({ skinTone: "fair" }, { skinTone: "medium" })).toBeCloseTo(1 / 3);
    expect(attributePenalty({ skinTone: "fair" }, { skinTone: "deep" })).toBe(1);
    expect(attributePenalty({ hairStyle: "bald" }, { hairStyle: "long" })).toBeCloseTo(0.6);
  });
});

describe("smoothAttributes temporal majority", () => {
  it("takes the majority per field, latest wins ties", () => {
    const out = smoothAttributes([
      { beard: true, skinTone: "tan" },
      { beard: false, skinTone: "tan" },
      { beard: true },
    ]);
    expect(out.beard).toBe(true);
    expect(out.skinTone).toBe("tan");
  });

  it("empty history → unknown", () => {
    expect(smoothAttributes([])).toEqual({});
  });
});

describe("schema + describe", () => {
  it("personAttributesSchema accepts valid tags, rejects junk", () => {
    expect(
      personAttributesSchema.parse({ skinTone: "deep", beard: true, hairStyle: "bun" }).skinTone,
    ).toBe("deep");
    expect(() => personAttributesSchema.parse({ skinTone: "green" })).toThrow();
    expect(() => personAttributesSchema.parse({ beard: "yes" })).toThrow();
  });

  it("describeAttributes renders a chip line", () => {
    expect(describeAttributes({ skinTone: "tan", beard: true, glasses: true })).toBe(
      "tan · beard · glasses",
    );
    expect(describeAttributes({})).toBe("unknown");
    expect(describeAttributes(null)).toBe("unknown");
  });

  it("luminance weights green most", () => {
    expect(luminance({ r: 0, g: 255, b: 0 })).toBeGreaterThan(luminance({ r: 255, g: 0, b: 0 }));
  });
});
