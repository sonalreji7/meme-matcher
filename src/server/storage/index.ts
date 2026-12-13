import type { PackRepository, StorageDriverName } from "./types";
import { FsPackRepository } from "./fs-driver";
import { BlobPackRepository, createVercelBlobStore } from "./blob-driver";

/**
 * Storage driver selection (PROJECT.md §8): STORAGE_DRIVER=fs|blob.
 * - fs (default): stall laptop, data/packs/<id>/ on local disk. Unchanged.
 * - blob: Vercel serverless (Step 18), Vercel Blob storage. Requires
 *   BLOB_READ_WRITE_TOKEN; fails loudly when missing, never silently.
 */

export type { PackRepository, PutMemeInput, StorageDriverName } from "./types";
export { effectiveSettings } from "./types";
export { FsPackRepository, fsPackDir } from "./fs-driver";
export { BlobPackRepository, createVercelBlobStore } from "./blob-driver";

let cached: PackRepository | null = null;

export function getStorageDriverName(): StorageDriverName {
  const raw = (process.env.STORAGE_DRIVER ?? "fs").toLowerCase();
  return raw === "blob" ? "blob" : "fs";
}

export function getPackRepository(): PackRepository {
  if (cached) return cached;
  const name = getStorageDriverName();
  if (name === "blob") {
    cached = new BlobPackRepository({ store: createVercelBlobStore() });
    return cached;
  }
  cached = new FsPackRepository();
  return cached;
}

/** Test hook: forget the cached repository (e.g. after env changes). */
export function resetPackRepository(): void {
  cached = null;
}
