#!/usr/bin/env node
/**
 * One-time migration: fs-driver pack (data/packs/<id>/) → Vercel Blob.
 *
 * Usage:
 *   BLOB_READ_WRITE_TOKEN=... npx tsx scripts/migrate-pack-to-blob.ts [--dry-run] [--pack=<id>]
 *
 * - Uploads every meme's image + audio, rewriting pack.json srcs to the
 *   returned absolute Blob URLs (client resolveMediaUrl passes https through).
 * - Idempotent: stable pathnames + allowOverwrite, so re-running converges.
 * - --dry-run prints the plan without uploading (no token needed).
 * - Rollback: nothing is deleted locally; STORAGE_DRIVER=fs still serves
 *   the original pack. This script only ADDS blob copies.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parsePack, type Pack } from "../src/core/pack-schema";
import {
  createVercelBlobStore,
  isAbsoluteHttpUrl,
  mediaBasename,
  type BlobStoreLike,
} from "../src/server/storage/blob-driver";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const packArg = args.find((a) => a.startsWith("--pack="))?.split("=")[1];
const packId = packArg ?? process.env.PACK_ID ?? "sample";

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
    default:
      return undefined;
  }
}

/**
 * Rewrite a pack's relative media srcs to Blob URLs. Absolute URLs are
 * preserved so migration remains idempotent when pointed at an already
 * migrated pack document.
 */
export async function migratedPack(
  pack: Pack,
  put: (pathname: string, filename: string) => Promise<string>,
): Promise<Pack> {
  const memes = [];
  for (const meme of pack.memes) {
    const imageFile = mediaBasename(meme.image.src);
    const audioFile = mediaBasename(meme.audio.src);
    const imageSrc = isAbsoluteHttpUrl(meme.image.src)
      ? meme.image.src
      : await put(`packs/${pack.packId}/media/${imageFile}`, imageFile);
    const audioSrc = isAbsoluteHttpUrl(meme.audio.src)
      ? meme.audio.src
      : await put(`packs/${pack.packId}/media/${audioFile}`, audioFile);
    memes.push({
      ...meme,
      image: { ...meme.image, src: imageSrc },
      audio: { ...meme.audio, src: audioSrc },
    });
  }
  return { ...pack, memes };
}

async function main(): Promise<void> {
  const dir = join(process.cwd(), "data", "packs", packId);
  const pack = parsePack(JSON.parse(await readFile(join(dir, "pack.json"), "utf8")) as unknown);
  const enabled = pack.memes.filter((m) => m.enabled);
  console.log(
    `Pack "${pack.packId}": ${pack.memes.length} memes (${enabled.length} enabled)${dryRun ? " [dry-run]" : ""}`,
  );

  if (dryRun) {
    for (const m of pack.memes) {
      console.log(
        `  ${m.id}: ${m.image.src} -> ${isAbsoluteHttpUrl(m.image.src) ? "(already absolute)" : `packs/${pack.packId}/media/${mediaBasename(m.image.src)}`}`,
      );
      console.log(
        `  ${m.id}: ${m.audio.src} -> ${isAbsoluteHttpUrl(m.audio.src) ? "(already absolute)" : `packs/${pack.packId}/media/${mediaBasename(m.audio.src)}`}`,
      );
    }
    console.log(`  pack.json -> packs/${pack.packId}/pack.json`);
    console.log("Dry run only — nothing uploaded. Re-run without --dry-run to migrate.");
    return;
  }

  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) {
    console.error(
      "BLOB_READ_WRITE_TOKEN is not set. Enable Vercel Blob on the project (Storage → Blob) and retry.",
    );
    process.exit(1);
  }
  const store: BlobStoreLike = createVercelBlobStore(token);

  const migrated = await migratedPack(pack, async (pathname, filename) => {
    const bytes = new Uint8Array(await readFile(join(dir, filename)));
    const { url } = await store.put(pathname, bytes, contentTypeFor(filename));
    console.log(`  uploaded ${filename} (${bytes.length} bytes) -> ${url}`);
    return url;
  });

  const bumped: Pack = { ...migrated, updatedAt: new Date().toISOString() };
  await store.put(
    `packs/${pack.packId}/pack.json`,
    new TextEncoder().encode(JSON.stringify(bumped, null, 2) + "\n"),
    "application/json",
  );
  console.log(`Migrated pack "${pack.packId}" to Blob. Set STORAGE_DRIVER=blob on Vercel to serve it.`);
  console.log("Rollback: unset STORAGE_DRIVER (fs) — local data/packs is untouched.");
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
