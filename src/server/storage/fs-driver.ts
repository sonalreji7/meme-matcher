import { copyFile, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { PersonAttributes } from "@/core/appearance";
import { parsePack, type Pack } from "@/core/pack-schema";
import type { PartialSettings } from "@/core/settings";
import type { PackRepository, PutMemeInput } from "./types";

/**
 * Filesystem storage driver (PROJECT.md §8) — the stall-laptop driver.
 * Reads/writes under ./data/packs/<packId>. Writes are atomic (temp file
 * then rename) and bump updatedAt. Media files are served by
 * /api/media/[...path] — never from /public (uploads added after
 * `next build` are not served statically in production).
 */

const DEFAULT_PACK_ID = "sample";

export interface FsDriverOptions {
  /** Root packs directory. Default ./data/packs (cwd-relative). */
  rootDir?: string;
  /** Active pack id. Default $PACK_ID or "sample". */
  packId?: string;
}

export class FsPackRepository implements PackRepository {
  private readonly rootDir: string;
  private readonly packId: string;
  private packDir: string;

  constructor(options: FsDriverOptions = {}) {
    this.rootDir = options.rootDir ?? join(process.cwd(), "data", "packs");
    this.packId = options.packId ?? process.env.PACK_ID ?? DEFAULT_PACK_ID;
    this.packDir = join(this.rootDir, this.packId);
  }

  private packJsonPath(): string {
    return join(this.packDir, "pack.json");
  }

  /** Ensure the sample pack exists (copied on first run, PROJECT §8). */
  private async ensurePackDir(): Promise<void> {
    await mkdir(this.packDir, { recursive: true });
    const target = this.packJsonPath();
    if (!existsSync(target)) {
      const seed = join(this.rootDir, DEFAULT_PACK_ID, "pack.json");
      const seedAlt = join(process.cwd(), "data", "packs", DEFAULT_PACK_ID, "pack.json");
      const from = existsSync(seed) ? seed : seedAlt;
      if (existsSync(from) && from !== target) {
        await copyFile(from, target);
      }
    }
  }

  async getPack(): Promise<Pack | null> {
    try {
      const text = await readFile(this.packJsonPath(), "utf8");
      return parsePack(JSON.parse(text) as unknown);
    } catch {
      return null;
    }
  }

  /** Read raw (unvalidated-upstream) pack for internal mutation flows. */
  private async readPackOrSeed(): Promise<Pack> {
    await this.ensurePackDir();
    const existing = await this.getPack();
    if (existing) return existing;
    const empty: Pack = {
      schemaVersion: 1,
      packId: this.packId,
      name: "Meme Matcher pack",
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
    await this.writePack(empty);
    return empty;
  }

  private async writePack(pack: Pack): Promise<Pack> {
    await mkdir(this.packDir, { recursive: true });
    const bumped: Pack = { ...pack, updatedAt: new Date().toISOString() };
    const target = this.packJsonPath();
    const tmp = `${target}.tmp-${process.pid}-${Date.now()}`;
    await writeFile(tmp, JSON.stringify(bumped, null, 2) + "\n", "utf8");
    await rename(tmp, target); // atomic on the same filesystem
    return bumped;
  }

  private async writeMedia(filename: string, bytes: Uint8Array): Promise<void> {
    await mkdir(this.packDir, { recursive: true });
    const safe = filename.replace(/[^\w.\-]/g, "_");
    await writeFile(join(this.packDir, safe), bytes);
  }

  private async removeMediaFile(src: string): Promise<void> {
    try {
      await unlink(join(this.packDir, src));
    } catch {
      // already gone — fine
    }
  }

  async putMeme(input: PutMemeInput): Promise<Pack> {
    const pack = await this.readPackOrSeed();
    const { meme } = input;
    await this.writeMedia(input.image.filename, input.image.bytes);
    await this.writeMedia(input.audio.filename, input.audio.bytes);
    const idx = pack.memes.findIndex((m) => m.id === meme.id);
    const memes = [...pack.memes];
    // Replace same-id meme, dropping its old media files first.
    if (idx >= 0) {
      const old = memes[idx]!;
      if (old.image.src !== meme.image.src) await this.removeMediaFile(old.image.src);
      if (old.audio.src !== meme.audio.src) await this.removeMediaFile(old.audio.src);
      memes[idx] = meme;
    } else {
      memes.push(meme);
    }
    return this.writePack({ ...pack, memes });
  }

  async removeMeme(id: string): Promise<Pack> {
    const pack = await this.readPackOrSeed();
    const meme = pack.memes.find((m) => m.id === id);
    if (meme) {
      await this.removeMediaFile(meme.image.src);
      await this.removeMediaFile(meme.audio.src);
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
    return `/api/media/${encodeURIComponent(this.packId)}/${encodeURIComponent(src)}`;
  }

  /** Absolute pack directory (for the media route). */
  get directory(): string {
    return this.packDir;
  }

  /** Absolute path for a pack-relative media src (media route uses this). */
  mediaPath(src: string): string {
    return join(this.packDir, src);
  }
}

/** Convenience: the fs pack dir for the default pack (media route). */
export function fsPackDir(packId?: string): string {
  const id = packId ?? process.env.PACK_ID ?? DEFAULT_PACK_ID;
  return join(process.cwd(), "data", "packs", id);
}

// Keep tree-shakers honest about dirname usage in bundlers (no-op here).
void dirname;
