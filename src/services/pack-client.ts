import { parsePack, type Pack } from "@/core/pack-schema";
import { resolveSettings, type Settings } from "@/core/settings";
import { validatePackData } from "@/core/validate-pack";

/**
 * Pack client (Step 6). Browser-only: fetches pack.json, validates it with
 * Zod (failures become typed errors — never a blank screen), and resolves
 * media URLs through one helper so the storage driver can change without
 * touching UI (PROJECT.md §7).
 */

export type PackErrorKind = "network" | "http" | "invalid";

export class PackClientError extends Error {
  readonly kind: PackErrorKind;
  override cause?: unknown;

  constructor(kind: PackErrorKind, message: string, cause?: unknown) {
    super(message);
    this.name = "PackClientError";
    this.kind = kind;
    this.cause = cause;
  }
}

export interface LoadedPack {
  pack: Pack;
  /** Effective settings: pack overrides resolved over the defaults. */
  settings: Settings;
  /** Resolve a pack-relative media src to a playable URL. */
  mediaUrl(src: string): string;
}

export interface PackClientOptions {
  /** Override the pack JSON URL. Default "/api/pack"; see loadPack. */
  packUrl?: string;
  /**
   * Base used to resolve relative media srcs. Default "/api/media/<packId>/"
   * — the fs driver's media route (dashboard uploads live in data/packs/,
   * never in public/). The blob driver (Release 2) returns absolute https
   * URLs, which resolveMediaUrl passes through untouched.
   */
  mediaBase?: string;
  fetchFn?: typeof fetch;
}

/**
 * Resolve a media src. Absolute URLs (http/https/data/blob) pass through;
 * relative paths hang off the pack's media base.
 */
export function resolveMediaUrl(src: string, mediaBase: string): string {
  if (/^(https?:|data:|blob:)/i.test(src)) return src;
  const base = mediaBase.endsWith("/") ? mediaBase : `${mediaBase}/`;
  return `${base}${src.replace(/^\//, "")}`;
}

/** Load + validate a pack. Throws PackClientError with a plain-language message. */
export async function loadPack(options: PackClientOptions = {}): Promise<LoadedPack> {
  const fetchFn = options.fetchFn ?? fetch;
  const url = options.packUrl ?? "/api/pack";

  let response: Response;
  try {
    response = await fetchFn(url, { cache: "no-cache" });
  } catch (err) {
    throw new PackClientError(
      "network",
      "Could not reach the meme library. Check your connection and press Retry.",
      err,
    );
  }
  if (!response.ok) {
    throw new PackClientError(
      "http",
      `The meme library could not be loaded (HTTP ${response.status}). Press Retry.`,
    );
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch (err) {
    throw new PackClientError("invalid", "The meme library data was unreadable. Press Retry.", err);
  }

  const result = validatePackData(data);
  if (!result.ok) {
    throw new PackClientError(
      "invalid",
      `The meme library is invalid: ${result.errors[0] ?? "unknown error"}`,
    );
  }

  let pack: Pack;
  try {
    pack = parsePack(data);
  } catch (err) {
    throw new PackClientError("invalid", "The meme library is invalid. Press Retry.", err);
  }

  const mediaBase = options.mediaBase ?? `/api/media/${encodeURIComponent(pack.packId)}/`;
  return {
    pack,
    settings: resolveSettings(pack.settings),
    mediaUrl: (src: string) => resolveMediaUrl(src, mediaBase),
  };
}
