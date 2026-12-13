import { describe, expect, it } from "vitest";
import { resolveMediaUrl, loadPack, PackClientError } from "@/services/pack-client";
import { FEATURE_NAMES } from "@/core/pack-schema";

/**
 * Media-URL contract (regression: "shows a meme match doesn't play it —
 * it's like flash the meme image").
 *
 * Dashboard uploads live in data/packs/<id>/ and are served ONLY by
 * GET /api/media/<packId>/<file>. The player must resolve relative srcs
 * against that route — never /packs/ (static public/, which 404s for
 * anything uploaded after build… and in dev, for anything not copied).
 * The server-side fs driver already returns /api/media/...; the client
 * diverged and every uploaded meme 404'd, erroring audio instantly and
 * flashing the reveal.
 */

const packJson = {
  schemaVersion: 1,
  packId: "sample",
  name: "Test pack",
  updatedAt: "2026-12-12T00:00:00.000Z",
  featureNames: [...FEATURE_NAMES],
  memes: [
    {
      id: "one",
      title: "One",
      film: "Test Film",
      caption: "line one",
      tags: [],
      enabled: true,
      image: { src: "1.jpg", width: 600, height: 600 },
      audio: { src: "1.mp3", durationMs: 1000 },
      signature: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    },
  ],
};

function fakeFetch(body: unknown, status = 200) {
  return async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
}

describe("resolveMediaUrl", () => {
  it("passes absolute http/https/data/blob URLs through untouched (blob driver, previews)", () => {
    const base = "/api/media/sample/";
    expect(resolveMediaUrl("https://cdn.example/x.mp3", base)).toBe("https://cdn.example/x.mp3");
    expect(resolveMediaUrl("http://cdn.example/x.mp3", base)).toBe("http://cdn.example/x.mp3");
    expect(resolveMediaUrl("blob:http://localhost/abc", base)).toBe("blob:http://localhost/abc");
    expect(resolveMediaUrl("data:image/png;base64,AAAA", base)).toBe("data:image/png;base64,AAAA");
  });

  it("hangs relative srcs off the base, stripping a leading slash", () => {
    expect(resolveMediaUrl("1.mp3", "/api/media/sample/")).toBe("/api/media/sample/1.mp3");
    expect(resolveMediaUrl("/1.mp3", "/api/media/sample")).toBe("/api/media/sample/1.mp3");
  });
});

describe("loadPack mediaUrl (the flash-bug regression)", () => {
  it("resolves pack-relative srcs to /api/media/<packId>/... — the route that serves uploads", async () => {
    const loaded = await loadPack({ fetchFn: fakeFetch(packJson) as typeof fetch });
    expect(loaded.mediaUrl("1.mp3")).toBe("/api/media/sample/1.mp3");
    expect(loaded.mediaUrl("1.jpg")).toBe("/api/media/sample/1.jpg");
    expect(loaded.mediaUrl("shocked.wav")).toBe("/api/media/sample/shocked.wav");
    // The bug: these must NEVER come back as static /packs/ URLs.
    expect(loaded.mediaUrl("1.mp3")).not.toMatch(/^\/packs\//);
  });

  it("honours an explicit mediaBase override (tests / alternate drivers)", async () => {
    const loaded = await loadPack({
      fetchFn: fakeFetch(packJson) as typeof fetch,
      mediaBase: "/custom/",
    });
    expect(loaded.mediaUrl("1.mp3")).toBe("/custom/1.mp3");
  });

  it("still surfaces typed errors for HTTP/invalid packs (never a blank screen)", async () => {
    await expect(
      loadPack({ fetchFn: fakeFetch({ error: "pack_not_found" }, 404) as typeof fetch }),
    ).rejects.toMatchObject({ kind: "http" });
    await expect(
      loadPack({ fetchFn: fakeFetch({ nope: true }) as typeof fetch }),
    ).rejects.toBeInstanceOf(PackClientError);
  });
});
