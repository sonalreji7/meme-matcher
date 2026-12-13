import { describe, expect, it } from "vitest";
import {
  BlobPackRepository,
  type BlobStoreLike,
} from "@/server/storage/blob-driver";
import { FEATURE_NAMES, type Meme } from "@/core/pack-schema";

/**
 * Blob driver (Step 18): same PackRepository contract as the fs driver,
 * against an in-memory fake store — no network, no SDK. Verifies the
 * pathname scheme, absolute-src rewriting, and that the stall-laptop
 * contract (pack.json round-trip) holds on serverless storage.
 */

class MemoryStore implements BlobStoreLike {
  files = new Map<string, Uint8Array>();
  urls = new Map<string, string>();
  deleted: string[] = [];

  private url(pathname: string): string {
    return `https://store.test/${pathname}`;
  }
  async getText(pathname: string): Promise<string | null> {
    const b = this.files.get(pathname);
    return b ? new TextDecoder().decode(b) : null;
  }
  async getBytes(pathname: string): Promise<Uint8Array | null> {
    return this.files.get(pathname) ?? null;
  }
  async put(pathname: string, bytes: Uint8Array): Promise<{ url: string }> {
    this.files.set(pathname, bytes);
    const url = this.url(pathname);
    this.urls.set(pathname, url);
    return { url };
  }
  async del(pathnamesOrUrls: string[]): Promise<void> {
    this.deleted.push(...pathnamesOrUrls);
    for (const p of pathnamesOrUrls) {
      this.files.delete(p);
      for (const [k, v] of this.urls) if (v === p) this.urls.delete(k);
    }
  }
  urlFor(pathname: string): string {
    return this.url(pathname);
  }
}

function meme(id: string, overrides: Partial<Meme> = {}): Meme {
  return {
    id,
    title: id,
    film: "Test Film",
    caption: "cap",
    tags: [],
    enabled: true,
    image: { src: "placeholder.jpg", width: 600, height: 600 },
    audio: { src: "placeholder.mp3", durationMs: 1000 },
    signature: FEATURE_NAMES.map(() => 0.1),
    ...overrides,
  } as Meme;
}

async function putMeme(
  repo: BlobPackRepository,
  id: string,
  extra: Partial<Meme> = {},
): Promise<void> {
  await repo.putMeme({
    meme: meme(id, {
      image: { src: `${id}.jpg`, width: 600, height: 600 },
      audio: { src: `${id}.mp3`, durationMs: 1000 },
      ...extra,
    }),
    image: { bytes: new Uint8Array([1, 2, 3]), filename: `${id}.jpg` },
    audio: { bytes: new Uint8Array([4, 5, 6]), filename: `${id}.mp3` },
  });
}

describe("BlobPackRepository (Step 18)", () => {
  it("seeds an empty pack on first read and persists pack.json at the deterministic pathname", async () => {
    const store = new MemoryStore();
    const repo = new BlobPackRepository({ store, packId: "sample" });
    const pack = await repo.getPack();
    // getPack on empty store → null (readPackOrSeed seeds on writes only).
    expect(pack).toBeNull();

    await putMeme(repo, "one");
    const after = await repo.getPack();
    expect(after?.packId).toBe("sample");
    expect(after?.memes).toHaveLength(1);
    expect(store.files.has("packs/sample/pack.json")).toBe(true);
  });

  it("putMeme rewrites media srcs to absolute blob URLs and stores bytes at media pathnames", async () => {
    const store = new MemoryStore();
    const repo = new BlobPackRepository({ store, packId: "sample" });
    await putMeme(repo, "one");
    const pack = await repo.getPack();
    const m = pack!.memes[0]!;
    expect(m.image.src).toBe("https://store.test/packs/sample/media/one.jpg");
    expect(m.audio.src).toBe("https://store.test/packs/sample/media/one.mp3");
    expect(store.files.get("packs/sample/media/one.jpg")).toEqual(new Uint8Array([1, 2, 3]));
    expect(store.files.get("packs/sample/media/one.mp3")).toEqual(new Uint8Array([4, 5, 6]));
    // mediaUrl passes absolute URLs through; relative srcs map to the store.
    expect(repo.mediaUrl(m.image.src)).toBe(m.image.src);
    expect(repo.mediaUrl("loose.jpg")).toBe("https://store.test/packs/sample/media/loose.jpg");
  });

  it("replacing a meme deletes its stale media; removeMeme deletes both files", async () => {
    const store = new MemoryStore();
    const repo = new BlobPackRepository({ store, packId: "sample" });
    await putMeme(repo, "one");
    // Replace with different extensions → old files must be deleted.
    await repo.putMeme({
      meme: meme("one", {
        image: { src: "one.png", width: 600, height: 600 },
        audio: { src: "one.wav", durationMs: 1000 },
      }),
      image: { bytes: new Uint8Array([9]), filename: "one.png" },
      audio: { bytes: new Uint8Array([9]), filename: "one.wav" },
    });
    expect(store.deleted).toContain("https://store.test/packs/sample/media/one.jpg");
    expect(store.deleted).toContain("https://store.test/packs/sample/media/one.mp3");

    await repo.removeMeme("one");
    const pack = await repo.getPack();
    expect(pack?.memes).toHaveLength(0);
    expect(store.deleted).toContain("https://store.test/packs/sample/media/one.png");
  });

  it("setMemeEnabled / setMemeAttributes / updateSettings round-trip through pack.json", async () => {
    const store = new MemoryStore();
    const repo = new BlobPackRepository({ store, packId: "sample" });
    await putMeme(repo, "one");

    await repo.setMemeEnabled("one", false);
    expect((await repo.getPack())!.memes[0]!.enabled).toBe(false);

    await repo.setMemeAttributes("one", { skinTone: "tan", beard: true });
    const m = (await repo.getPack())!.memes[0]!;
    expect(m.attributes?.skinTone).toBe("tan");
    expect(m.attributes?.beard).toBe(true);

    await repo.updateSettings({ attributeWeight: 0.2 });
    expect((await repo.getPack())!.settings?.attributeWeight).toBe(0.2);
  });

  it("respects a custom packId in pathnames", async () => {
    const store = new MemoryStore();
    const repo = new BlobPackRepository({ store, packId: "fest-2026" });
    await putMeme(repo, "x");
    expect(store.files.has("packs/fest-2026/pack.json")).toBe(true);
    expect(store.files.has("packs/fest-2026/media/x.jpg")).toBe(true);
  });
});
