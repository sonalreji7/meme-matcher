/**
 * Vercel Blob storage driver (Release 2, Step 18) — the serverless twin
 * of the fs driver. Same PackRepository contract, same pack.json document,
 * but every byte lives in Blob storage because Vercel functions have an
 * ephemeral/read-only filesystem.
 *
 * Pathname scheme (deterministic, so getPack never needs a list call):
 *   packs/<packId>/pack.json          — the pack document (JSON)
 *   packs/<packId>/media/<memeId>.<ext> — meme media (content-stable names)
 *
 * Media srcs in pack.json are ABSOLUTE Blob URLs (putMeme rewrites them);
 * the browser's resolveMediaUrl passes absolute https URLs through
 * untouched, and CSP allows *.public.blob.vercel-storage.com (src/lib/csp).
 *
 * The store is injectable (BlobStoreLike) so unit tests run against an
 * in-memory fake — no network, no SDK mocking. Production passes a thin
 * adapter over @vercel/blob (lazily imported; see createVercelBlobStore).
 */

import type { PersonAttributes } from "@/core/appearance";
import { parsePack, type Pack } from "@/core/pack-schema";
import type { PartialSettings } from "@/core/settings";
import type { PackRepository, PutMemeInput } from "./types";

export interface BlobStoreLike {
  /** Fetch text at a pathname; null when absent. */
  getText(pathname: string): Promise<string | null>;
  /** Fetch bytes at a pathname; null when absent. */
  getBytes(pathname: string): Promise<Uint8Array | null>;
  /** Upload bytes; returns the public URL. `addRandomSuffix:false` keeps names stable. */
  put(pathname: string, bytes: Uint8Array, contentType?: string): Promise<{ url: string }>;
  /** Delete by pathname and/or URL (best-effort both). */
  del(pathnamesOrUrls: string[]): Promise<void>;
  /** Public URL for a pathname (no network). */
  urlFor(pathname: string): string;
}

export interface BlobDriverOptions {
  store: BlobStoreLike;
  packId?: string;
  /** Pack display name when seeding an empty pack. */
  seedName?: string;
}

/** True when an absolute https meme src is already a Blob-driver URL. */
export function isAbsoluteHttpUrl(src: string): boolean {
  return /^https?:\/\//i.test(src);
}

/**
 * Pathname component for one media file. Absolute URLs stored by a prior
 * Blob migration are never reinterpreted as local filenames. Relative
 * names use only the final path segment, avoiding traversal or accidental
 * nesting from an admin-supplied filename.
 */
export function mediaBasename(src: string): string {
  const clean = src.replace(/\\/g, "/").split("/").filter(Boolean).pop() ?? "";
  return clean.replace(/[^A-Za-z0-9._-]/g, "_");
}

const DEFAULT_PACK_ID = "sample";

function contentTypeFor(filename: string): string | undefined {
  const ext = filename.slice(filename.lastIndexOf(".") + 1).toLowerCase();
  switch (ext) {
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "gif":
      return "image/gif";
    case "webp":
      return "image/webp";
    case "mp3":
      return "audio/mpeg";
    case "wav":
      return "audio/wav";
    case "ogg":
      return "audio/ogg";
    case "m4a":
      return "audio/mp4";
    case "json":
      return "application/json";
    default:
      return undefined;
  }
}

export class BlobPackRepository implements PackRepository {
  private readonly store: BlobStoreLike;
  private readonly packId: string;
  private readonly seedName: string;

  constructor(options: BlobDriverOptions) {
    this.store = options.store;
    this.packId = options.packId ?? process.env.PACK_ID ?? DEFAULT_PACK_ID;
    this.seedName = options.seedName ?? "Meme Matcher pack";
  }

  packPathname(): string {
    return `packs/${this.packId}/pack.json`;
  }

  mediaPathname(filename: string): string {
    return `packs/${this.packId}/media/${mediaBasename(filename)}`;
  }

  private async writePack(pack: Pack): Promise<Pack> {
    const bumped: Pack = { ...pack, updatedAt: new Date().toISOString() };
    await this.store.put(
      this.packPathname(),
      new TextEncoder().encode(JSON.stringify(bumped, null, 2) + "\n"),
      "application/json",
    );
    return bumped;
  }

  private async readPackOrSeed(): Promise<Pack> {
    const existing = await this.getPack();
    if (existing) return existing;
    const empty: Pack = {
      schemaVersion: 1,
      packId: this.packId,
      name: this.seedName,
      updatedAt: new Date().toISOString(),
      featureNames: [
        "browDown",
        "browInnerUp",
        "browOuterUp",
        "eyeBlink",
        "eyeSquint",
        "eyeWide",
        "jawOpen",
        "mouthSmile",
        "mouthFrown",
        "mouthPucker",
        "mouthFunnel",
        "cheekPuff",
        "noseSneer",
        "mouthPress",
      ],
      memes: [],
    };
    return this.writePack(empty);
  }

  async getPack(): Promise<Pack | null> {
    try {
      const text = await this.store.getText(this.packPathname());
      if (!text) return null;
      return parsePack(JSON.parse(text) as unknown);
    } catch {
      return null;
    }
  }

  async putMeme(input: PutMemeInput): Promise<Pack> {
    const pack = await this.readPackOrSeed();
    const { meme } = input;
    const imagePath = this.mediaPathname(input.image.filename);
    const audioPath = this.mediaPathname(input.audio.filename);
    const [imageUp, audioUp] = await Promise.all([
      this.store.put(imagePath, input.image.bytes, contentTypeFor(input.image.filename)),
      this.store.put(audioPath, input.audio.bytes, contentTypeFor(input.audio.filename)),
    ]);
    // Store ABSOLUTE urls in pack.json — the client passes https through.
    const stored = {
      ...meme,
      image: { ...meme.image, src: imageUp.url },
      audio: { ...meme.audio, src: audioUp.url },
    };
    const idx = pack.memes.findIndex((m) => m.id === meme.id);
    const memes = [...pack.memes];
    if (idx >= 0) {
      const old = memes[idx]!;
      const stale = [old.image.src, old.audio.src].filter(
        (s) => s !== stored.image.src && s !== stored.audio.src,
      );
      if (stale.length > 0) await this.store.del(stale).catch(() => undefined);
      memes[idx] = stored;
    } else {
      memes.push(stored);
    }
    return this.writePack({ ...pack, memes });
  }

  async removeMeme(id: string): Promise<Pack> {
    const pack = await this.readPackOrSeed();
    const meme = pack.memes.find((m) => m.id === id);
    if (meme) {
      await this.store
        .del([meme.image.src, meme.audio.src])
        .catch(() => undefined);
    }
    const memes = pack.memes.filter((m) => m.id !== id);
    return this.writePack({ ...pack, memes });
  }

  async setMemeEnabled(id: string, enabled: boolean): Promise<Pack> {
    const pack = await this.readPackOrSeed();
    const memes = pack.memes.map((m) => (m.id === id ? { ...m, enabled } : m));
    return this.writePack({ ...pack, memes });
  }

  async setMemeAttributes(id: string, attributes: PersonAttributes): Promise<Pack> {
    const pack = await this.readPackOrSeed();
    const memes = pack.memes.map((m) =>
      m.id === id ? { ...m, attributes: { ...m.attributes, ...attributes } } : m,
    );
    return this.writePack({ ...pack, memes });
  }

  async updateSettings(settings: PartialSettings): Promise<Pack> {
    const pack = await this.readPackOrSeed();
    return this.writePack({ ...pack, settings });
  }

  mediaUrl(src: string): string {
    if (/^(https?:|data:|blob:)/i.test(src)) return src;
    return this.store.urlFor(this.mediaPathname(src));
  }
}

/**
 * Production store over @vercel/blob. The SDK is imported lazily inside
 * each call so this module stays importable (and unit-testable) without
 * the package installed — and so dev/localhost (fs driver) never loads it.
 * Requires BLOB_READ_WRITE_TOKEN in the environment (Vercel injects it
 * automatically once Blob storage is enabled on the project).
 */
export function createVercelBlobStore(token?: string): BlobStoreLike {
  const tok = token ?? process.env.BLOB_READ_WRITE_TOKEN;
  if (!tok) {
    throw new Error(
      "BLOB_READ_WRITE_TOKEN is not set. Enable Vercel Blob on the project (Storage → Blob) or set STORAGE_DRIVER=fs for local development.",
    );
  }
  const cache = new Map<string, string>();
  async function sdk(): Promise<typeof import("@vercel/blob")> {
    return import("@vercel/blob");
  }
  async function fetchBlobBytes(pathname: string): Promise<Uint8Array | null> {
    const { head } = await sdk();
    try {
      const meta = await head(pathname, { token: tok });
      const res = await fetch(meta.url, { cache: "no-cache" });
      return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
    } catch (err) {
      // @vercel/blob throws BlobNotFoundError for a missing pathname. The
      // repository contract treats that as an absent pack/file, while all
      // other failures (auth/network) must remain visible to the caller.
      if (err instanceof Error && err.name === "BlobNotFoundError") return null;
      throw err;
    }
  }
  return {
    async getText(pathname) {
      const bytes = await fetchBlobBytes(pathname);
      return bytes ? new TextDecoder().decode(bytes) : null;
    },
    async getBytes(pathname) {
      return fetchBlobBytes(pathname);
    },
    async put(pathname, bytes, contentType) {
      const { put } = await sdk();
      // The installed @vercel/blob SDK only supports public access for
      // put(). pack.json holds no secrets (it is also served via /api/pack),
      // and media must be public for browser <img>/<audio> without credentials.
      const access = "public" as const;
      const blob = await put(pathname, new Blob([bytes as BlobPart], { type: contentType }), {
        access,
        token: tok,
        addRandomSuffix: false,
        contentType,
      });
      cache.set(pathname, blob.url);
      return { url: blob.url };
    },
    async del(pathnamesOrUrls) {
      const { del } = await sdk();
      if (pathnamesOrUrls.length > 0) await del(pathnamesOrUrls, { token: tok });
    },
    urlFor(pathname) {
      const known = cache.get(pathname);
      if (known) return known;
      // Public Blob URLs contain an opaque store-specific host segment
      // that cannot be derived from a pathname. Stored memes carry their
      // absolute URLs in pack.json, so this fallback is only reached for
      // a not-yet-uploaded relative src. Returning the pathname makes
      // that failure explicit in network/debug output instead of
      // fabricating a plausible-looking but wrong Vercel URL.
      return pathname;
    },
  };
}
