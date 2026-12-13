import { describe, expect, it } from "vitest";
import { FEATURE_NAMES, safeParsePack, type PackInput } from "@/core/pack-schema";

function validMeme(overrides: Record<string, unknown> = {}) {
  return {
    id: "shocked-1",
    title: "Shocked",
    film: "Example Film",
    year: 2019,
    caption: "What?!",
    tags: ["shocked"],
    enabled: true,
    image: { src: "shocked-1.jpg", width: 600, height: 600 },
    audio: { src: "shocked-1.mp3", durationMs: 1200 },
    signature: FEATURE_NAMES.map(() => 0.1),
    ...overrides,
  };
}

function validPack(overrides: Record<string, unknown> = {}): PackInput {
  return {
    schemaVersion: 1,
    packId: "sample",
    name: "Sample Pack",
    updatedAt: "2026-12-12T00:00:00.000Z",
    featureNames: [...FEATURE_NAMES],
    memes: [validMeme()],
    ...overrides,
  } as PackInput;
}

describe("pack schema (PROJECT §7 / Step 2)", () => {
  it("accepts a valid pack", () => {
    const result = safeParsePack(validPack());
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.pack.memes).toHaveLength(1);
      expect(result.pack.memes[0]?.film).toBe("Example Film");
    }
  });

  it("accepts appearance attributes; untagged memes stay valid (backward compatible)", () => {
    const tagged = safeParsePack(
      validPack({
        memes: [
          validMeme({
            attributes: {
              skinTone: "tan",
              beard: true,
              mustache: false,
              glasses: true,
              hairStyle: "bun",
            },
          }),
        ],
      }),
    );
    expect(tagged.success).toBe(true);
    if (tagged.success) {
      expect(tagged.pack.memes[0]?.attributes?.skinTone).toBe("tan");
      expect(tagged.pack.memes[0]?.attributes?.hairStyle).toBe("bun");
    }
    // No attributes key at all (every existing pack): still valid.
    expect(safeParsePack(validPack()).success).toBe(true);
    // Invalid attribute values are rejected.
    const bad = safeParsePack(
      validPack({ memes: [validMeme({ attributes: { skinTone: "green" } })] }),
    );
    expect(bad.success).toBe(false);
  });

  it("fails: wrong signature length", () => {
    const pack = validPack({
      memes: [validMeme({ signature: FEATURE_NAMES.slice(0, 13).map(() => 0.1) })],
    });
    const result = safeParsePack(pack);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.errors.join(" ")).toMatch(/signature/);
  });

  it("fails: signature value above 1", () => {
    const sig = FEATURE_NAMES.map(() => 0.1);
    sig[0] = 1.5;
    const result = safeParsePack(validPack({ memes: [validMeme({ signature: sig })] }));
    expect(result.success).toBe(false);
  });

  it("fails: signature value below 0", () => {
    const sig = FEATURE_NAMES.map(() => 0.1);
    sig[3] = -0.2;
    const result = safeParsePack(validPack({ memes: [validMeme({ signature: sig })] }));
    expect(result.success).toBe(false);
  });

  it("fails: duplicate meme id", () => {
    const pack = validPack({ memes: [validMeme(), validMeme()] });
    const result = safeParsePack(pack);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.errors.join(" ")).toMatch(/duplicate meme id/);
  });

  it("fails: missing film", () => {
    const meme = validMeme();
    delete (meme as Record<string, unknown>).film;
    const result = safeParsePack(validPack({ memes: [meme] }));
    expect(result.success).toBe(false);
    if (!result.success) expect(result.errors.join(" ")).toMatch(/film/);
  });

  it("fails: audio longer than 6000 ms", () => {
    const pack = validPack({
      memes: [validMeme({ audio: { src: "a.mp3", durationMs: 6001 } })],
    });
    const result = safeParsePack(pack);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.errors.join(" ")).toMatch(/6000|audio/);
  });

  it("fails: bad slug id", () => {
    for (const bad of ["Shocked_1", "shock ed", "-leading", "trailing-", "UPPER"]) {
      const result = safeParsePack(validPack({ memes: [validMeme({ id: bad })] }));
      expect(result.success).toBe(false);
    }
  });

  it("fails: wrong featureNames order", () => {
    const names = [...FEATURE_NAMES];
    [names[0], names[1]] = [names[1]!, names[0]!];
    const result = safeParsePack(validPack({ featureNames: names }));
    expect(result.success).toBe(false);
  });

  it("accepts pack-level settings overrides", () => {
    const result = safeParsePack(validPack({ settings: { gain: 1.5, topK: 2 } }));
    expect(result.success).toBe(true);
    if (result.success) expect(result.pack.settings?.gain).toBe(1.5);
  });
});
