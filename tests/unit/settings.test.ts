import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, mergeSettings, resolveSettings, settingsSchema } from "@/core/settings";

describe("settings defaults (PROJECT §6 / Step 2, matcher v2 calibration)", () => {
  it("has the v2 defaults", () => {
    expect(DEFAULT_SETTINGS.smoothing).toBe(0.4);
    expect(DEFAULT_SETTINGS.gain).toBe(1.15);
    expect(DEFAULT_SETTINGS.minExpressiveness).toBe(0.75);
    expect(DEFAULT_SETTINGS.stableTolerance).toBe(0.35);
    expect(DEFAULT_SETTINGS.holdMs).toBe(500);
    expect(DEFAULT_SETTINGS.topK).toBe(3);
    expect(DEFAULT_SETTINGS.recentSkip).toBe(8);
    expect(DEFAULT_SETTINGS.maxDistance).toBe(0.95);
    expect(DEFAULT_SETTINGS.cooldownMs).toBe(800);
    // Reveal floor: a match must stay on screen long enough to be seen
    // even when its clip errors or is very short (the "flash" bug).
    expect(DEFAULT_SETTINGS.minRevealMs).toBe(2000);
    expect(DEFAULT_SETTINGS.idleResetMs).toBe(20_000);
    expect(DEFAULT_SETTINGS.weights).toHaveLength(14);
    // v2 identity-weighted defaults (not all 1 — blink is noise, jaw/smile lead).
    expect(DEFAULT_SETTINGS.weights[3]).toBeLessThan(0.5); // eyeBlink
    expect(DEFAULT_SETTINGS.weights[6]).toBeGreaterThan(1); // jawOpen
    expect(DEFAULT_SETTINGS.weights[7]).toBeGreaterThan(1); // mouthSmile
    expect(DEFAULT_SETTINGS.patternWeight).toBe(0.65);
    expect(DEFAULT_SETTINGS.baselineCalibration).toBe(1.5);
    // Appearance attributes (skin tone/beard/mustache/glasses/hair) are a
    // soft tie-breaker by default; 0 = expression-only.
    expect(DEFAULT_SETTINGS.attributeWeight).toBe(0.06);
  });

  it("resolveSettings({}) equals defaults; partial overrides merge", () => {
    expect(resolveSettings({})).toEqual(DEFAULT_SETTINGS);
    expect(resolveSettings({ gain: 2 }).gain).toBe(2);
    expect(resolveSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it("mergeSettings overrides over base and re-validates", () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, { holdMs: 900 });
    expect(merged.holdMs).toBe(900);
    expect(merged.gain).toBe(DEFAULT_SETTINGS.gain);
    expect(() => mergeSettings(DEFAULT_SETTINGS, { topK: 0 })).toThrow();
  });

  it("rejects out-of-range values", () => {
    expect(() => settingsSchema.parse({ smoothing: 2 })).toThrow();
    expect(() => settingsSchema.parse({ gain: -1 })).toThrow();
    expect(() => settingsSchema.parse({ weights: [1, 2] })).toThrow();
    expect(() => settingsSchema.parse({ weights: Array(14).fill(6) })).toThrow();
  });
});
