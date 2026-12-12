import type { PackRepository, StorageDriverName } from "./types";
import { FsPackRepository } from "./fs-driver";

/**
 * Storage driver selection (PROJECT.md §8): STORAGE_DRIVER=fs|blob.
 * The blob driver lands in Step 18 (Release 2); until then "blob" throws
 * a clear error so a misconfigured deploy fails loudly, never silently.
 */

export type { PackRepository, PutMemeInput, StorageDriverName } from "./types";
export { effectiveSettings } from "./types";
export { FsPackRepository, fsPackDir } from "./fs-driver";

let cached: PackRepository | null = null;

export function getStorageDriverName(): StorageDriverName {
  const raw = (process.env.STORAGE_DRIVER ?? "fs").toLowerCase();
  return raw === "blob" ? "blob" : "fs";
}

export function getPackRepository(): PackRepository {
  if (cached) return cached;
  const name = getStorageDriverName();
  if (name === "blob") {
    // Step 18 implements the Vercel Blob driver behind this same interface.
    throw new Error(
      "STORAGE_DRIVER=blob is not available yet (Release 2, Step 18). Set STORAGE_DRIVER=fs for the stall build.",
    );
  }
  cached = new FsPackRepository();
  return cached;
}

/** Test hook: forget the cached repository (e.g. after env changes). */
export function resetPackRepository(): void {
  cached = null;
}
