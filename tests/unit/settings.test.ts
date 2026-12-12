import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, mergeSettings, resolveSettings, settingsSchema } from "@/core/settings";

describe("settings defaults (PROJECT §6 / Step 2)", () => {
  it("has the spec defaults", () => {
    expect(DEFAULT_SETTINGS.smoothing).toBe(0.4);
    expect(DEFAULT_SETTINGS.gain).toBe(1.2);
    expect(DEFAULT_SETTINGS.minExpressiveness).toBe(0.9);
    expect(DEFAULT_SETTINGS.stableTolerance).toBe(0.3);
    expect(DEFAULT_SETTINGS.holdMs).toBe(500);
    expect(DEFAULT_SETTINGS.topK).toBe(3);
    expect(DEFAULT_SETTINGS.recentSkip).toBe(8);
    expect(DEFAULT_SETTINGS.maxDistance).toBe(1.2);
    expect(DEFAULT_SETTINGS.cooldownMs).toBe(800);
    expect(DEFAULT_SETTINGS.idleResetMs).toBe(20_000);
    expect(DEFAULT_SETTINGS.weights).toHaveLength(14);
    expect(DEFAULT_SETTINGS.weights.every((w) => w === 1)).toBe(true);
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
