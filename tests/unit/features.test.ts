import { describe, expect, it } from "vitest";
import { FEATURE_NAMES, toVector } from "@/core/features";

describe("features.toVector (PROJECT §6 / Step 3)", () => {
  it("returns 14 zeros when categories are missing", () => {
    const v = toVector([]);
    expect(v).toHaveLength(14);
    expect(v.every((x) => x === 0)).toBe(true);
  });

  it("averages left/right pairs", () => {
    const v = toVector([
      { categoryName: "mouthSmileLeft", score: 0.8 },
      { categoryName: "mouthSmileRight", score: 0.4 },
      { categoryName: "jawOpen", score: 0.9 },
    ]);
    const smileIdx = FEATURE_NAMES.indexOf("mouthSmile");
    const jawIdx = FEATURE_NAMES.indexOf("jawOpen");
    expect(v[smileIdx]).toBeCloseTo(0.6);
    expect(v[jawIdx]).toBeCloseTo(0.9);
  });

  it("reads unpaired features directly", () => {
    const v = toVector([
      { categoryName: "browInnerUp", score: 0.7 },
      { categoryName: "mouthPucker", score: 0.3 },
    ]);
    expect(v[FEATURE_NAMES.indexOf("browInnerUp")]).toBeCloseTo(0.7);
    expect(v[FEATURE_NAMES.indexOf("mouthPucker")]).toBeCloseTo(0.3);
  });

  it("clamps scores into 0..1", () => {
    const v = toVector([{ categoryName: "jawOpen", score: 1.8 }]);
    expect(v[FEATURE_NAMES.indexOf("jawOpen")]).toBe(1);
  });

  it("ignores unknown / malformed categories", () => {
    const v = toVector([
      { categoryName: "noseWiggle", score: 1 },
      { categoryName: "jawOpen", score: Number.NaN },
    ]);
    expect(v.every((x) => Number.isFinite(x))).toBe(true);
  });

  it("every canonical feature has a source mapping", () => {
    // A category set with every known MediaPipe name non-zero must light up
    // all 14 features (guards the averaging map against typos-by-omission).
    const names = [
      "browDownLeft",
      "browDownRight",
      "browInnerUp",
      "browOuterUpLeft",
      "browOuterUpRight",
      "eyeBlinkLeft",
      "eyeBlinkRight",
      "eyeSquintLeft",
      "eyeSquintRight",
      "eyeWideLeft",
      "eyeWideRight",
      "jawOpen",
      "mouthSmileLeft",
      "mouthSmileRight",
      "mouthFrownLeft",
      "mouthFrownRight",
      "mouthPucker",
      "mouthFunnel",
      "cheekPuff",
      "noseSneerLeft",
      "noseSneerRight",
      "mouthPressLeft",
      "mouthPressRight",
    ];
    const v = toVector(names.map((categoryName) => ({ categoryName, score: 1 })));
    expect(v).toHaveLength(14);
    expect(v.every((x) => x === 1)).toBe(true);
  });
});
