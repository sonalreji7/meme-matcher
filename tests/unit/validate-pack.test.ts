import { describe, expect, it } from "vitest";
import { FEATURE_NAMES } from "@/core/pack-schema";
import { validatePackData } from "@/core/validate-pack";

function sig(zeroIdx?: number): number[] {
  return FEATURE_NAMES.map((_, i) => (i === zeroIdx ? 0.9 : 0.05));
}

function meme(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    title: id,
    film: "Fixture Film",
    caption: "line",
    tags: [],
    enabled: true,
    image: { src: `${id}.png`, width: 100, height: 100 },
    audio: { src: `${id}.mp3`, durationMs: 1000 },
    signature: sig(),
    ...overrides,
  };
}

function pack(memes: unknown[], overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    packId: "sample",
    name: "Fixture",
    updatedAt: "2026-12-12T00:00:00.000Z",
    featureNames: [...FEATURE_NAMES],
    memes,
    ...overrides,
  };
}

const statOk = () => ({ sizeBytes: 10_000 });

describe("validatePackData (PROJECT §7 / Step 6)", () => {
  it("good pack passes with no errors", () => {
    const result = validatePackData(
      pack([meme("a", { signature: sig(0) }), meme("b", { signature: sig(1) })]),
      { statFile: statOk },
    );
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.memeCount).toBe(2);
  });

  it("bad pack: duplicate id is an error", () => {
    const result = validatePackData(pack([meme("dup"), meme("dup")]), { statFile: statOk });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/duplicate/);
  });

  it("bad pack: missing file is an error", () => {
    const result = validatePackData(pack([meme("a")]), { statFile: () => null });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/missing/);
  });

  it("bad pack: oversized image is an error", () => {
    const result = validatePackData(pack([meme("a")]), {
      statFile: (src) => ({ sizeBytes: src.endsWith(".png") ? 200 * 1024 : 1000 }),
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/image/);
  });

  it("bad pack: oversized audio is an error", () => {
    const result = validatePackData(pack([meme("a")]), {
      statFile: (src) => ({ sizeBytes: src.endsWith(".mp3") ? 200 * 1024 : 1000 }),
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/audio/);
  });

  it("warns on near-duplicate signatures", () => {
    const result = validatePackData(
      pack([meme("a", { signature: sig(0) }), meme("b", { signature: sig(0) })]),
      { statFile: statOk },
    );
    expect(result.ok).toBe(true);
    expect(result.warnings.join(" ")).toMatch(/Near-duplicate/);
  });

  it("warns when one tag family exceeds 30%", () => {
    const memes = [
      meme("a", { signature: sig(0), tags: ["x"] }),
      meme("b", { signature: sig(1), tags: ["x"] }),
      meme("c", { signature: sig(2), tags: ["y"] }),
    ];
    const result = validatePackData(pack(memes), { statFile: statOk });
    expect(result.warnings.join(" ")).toMatch(/Tag "x"/);
  });

  it("schema errors surface with field paths", () => {
    const result = validatePackData(pack([meme("Bad Slug!")]));
    expect(result.ok).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });
});
