import type { Meme } from "@/core/pack-schema";

/**
 * Server-side upload validation (PROJECT.md §9): MIME sniffing, size
 * limits, signature shape, slug collision. The admin dashboard extracts
 * signatures client-side; the server re-validates everything and never
 * trusts the client. Limits mirror the pack validator (150 KB, ≤6 s).
 */

export const MAX_IMAGE_BYTES = 150 * 1024;
export const MAX_AUDIO_BYTES = 150 * 1024;
export const MAX_AUDIO_MS = 6000;

export type UploadIssue =
  | "image_too_large"
  | "audio_too_large"
  | "image_type"
  | "audio_type"
  | "signature_shape"
  | "slug_collision"
  | "missing_fields";

export class UploadValidationError extends Error {
  readonly issues: UploadIssue[];
  constructor(issues: UploadIssue[], message: string) {
    super(message);
    this.name = "UploadValidationError";
    this.issues = issues;
  }
}

/** Sniff the real container type from magic bytes (not the claimed MIME). */
export function sniffImageType(bytes: Uint8Array): "png" | "jpeg" | "webp" | "gif" | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  )
    return "png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return "jpeg";
  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
  )
    return "webp";
  if (bytes.length >= 4 && String.fromCharCode(...bytes.slice(0, 4)) === "GIF8") return "gif";
  return null;
}

export function sniffAudioType(bytes: Uint8Array): "wav" | "mp3" | "ogg" | "m4a" | null {
  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WAVE"
  )
    return "wav";
  if (bytes.length >= 3 && String.fromCharCode(...bytes.slice(0, 3)) === "ID3") return "mp3";
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0) return "mp3";
  if (bytes.length >= 4 && String.fromCharCode(...bytes.slice(0, 4)) === "OggS") return "ogg";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(4, 8)) === "ftyp") return "m4a";
  return null;
}

export function isValidSignatureShape(sig: unknown, expectedLength = 14): boolean {
  return (
    Array.isArray(sig) &&
    sig.length === expectedLength &&
    sig.every((v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1)
  );
}

export interface UploadValidationInput {
  imageBytes: Uint8Array;
  audioBytes: Uint8Array;
  audioDurationMs: number;
  signature: unknown;
  memeId: string;
  existingMemes: Pick<Meme, "id">[];
}

/**
 * Validate an upload. Throws UploadValidationError listing every problem.
 * (Slug collision only fires when the id already exists AND the caller
 * is not intentionally replacing that meme — the route decides replace
 * vs reject; here we just report it.)
 */
export function validateUpload(input: UploadValidationInput): void {
  const issues: UploadIssue[] = [];

  if (input.imageBytes.length === 0 || input.audioBytes.length === 0 || !input.memeId) {
    issues.push("missing_fields");
  }
  if (input.imageBytes.length > MAX_IMAGE_BYTES) issues.push("image_too_large");
  if (input.audioBytes.length > MAX_AUDIO_BYTES) issues.push("audio_too_large");
  if (input.audioDurationMs > MAX_AUDIO_MS) issues.push("audio_too_large");
  if (sniffImageType(input.imageBytes) === null) issues.push("image_type");
  if (sniffAudioType(input.audioBytes) === null) issues.push("audio_type");
  if (!isValidSignatureShape(input.signature)) issues.push("signature_shape");
  if (input.existingMemes.some((m) => m.id === input.memeId)) issues.push("slug_collision");

  if (issues.length > 0) {
    throw new UploadValidationError(issues, `Upload rejected: ${issues.join(", ")}`);
  }
}
