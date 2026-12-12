import type { Meme, Pack } from "@/core/pack-schema";
import { resolveSettings, type PartialSettings, type Settings } from "@/core/settings";

/**
 * Storage driver interface (PROJECT.md §8). One `PackRepository` per pack;
 * the fs driver (stall laptop) and blob driver (Vercel, Step 18) implement
 * it so UI/API code never changes when storage changes.
 */

export interface PutMemeInput {
  meme: Meme;
  image: { bytes: Uint8Array; filename: string };
  audio: { bytes: Uint8Array; filename: string };
}

export interface PackRepository {
  /** The active pack, or null when none is installed. */
  getPack(): Promise<Pack | null>;
  /** Add/replace a meme + its media files. Returns the updated pack. */
  putMeme(input: PutMemeInput): Promise<Pack>;
  /** Remove a meme and its media files. Returns the updated pack. */
  removeMeme(id: string): Promise<Pack>;
  /** Enable/disable a meme without touching its files. */
  setMemeEnabled(id: string, enabled: boolean): Promise<Pack>;
  /** Persist tuning overrides into pack.json settings. */
  updateSettings(settings: PartialSettings): Promise<Pack>;
  /** Resolve a pack-relative media src to a URL the browser can load. */
  mediaUrl(src: string): string;
}

export type StorageDriverName = "fs" | "blob";

/** Resolve effective settings for a pack (defaults + pack overrides). */
export function effectiveSettings(pack: Pack): Settings {
  return resolveSettings(pack.settings);
}
