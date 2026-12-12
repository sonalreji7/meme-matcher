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

/**
 * Read pixel dimensions from the image header itself (PNG IHDR, JPEG SOF,
 * WebP VP8/VP8L/VP8X, GIF logical screen descriptor). The server derives
 * these from the uploaded bytes — it never trusts client-supplied values.
 * Returns null for unrecognized/truncated headers.
 */
export function readImageDimensions(
  bytes: Uint8Array,
): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const type = sniffImageType(bytes);
  if (type === "png") {
    // IHDR is the first chunk: width @16, height @20 (big-endian u32).
    if (bytes.length < 24) return null;
    const width = view.getUint32(16, false);
    const height = view.getUint32(20, false);
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (type === "gif") {
    if (bytes.length < 10) return null;
    const width = view.getUint16(6, true);
    const height = view.getUint16(8, true);
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (type === "jpeg") {
    // Walk segments until a Start-Of-Frame marker (C0–CF except C4/C8/CC).
    let offset = 2; // skip SOI (FFD8)
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) return null;
      const marker = bytes[offset + 1];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const height = view.getUint16(offset + 5, false);
        const width = view.getUint16(offset + 7, false);
        return width > 0 && height > 0 ? { width, height } : null;
      }
      const segLen = view.getUint16(offset + 2, false);
      if (segLen < 2) return null;
      offset += 2 + segLen;
    }
    return null;
  }
  if (type === "webp") {
    // RIFF/WEBP already sniffed. ChunkFourCC starts at offset 12.
    if (bytes.length < 30) return null;
    const fourcc = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    if (fourcc === "VP8 ") {
      // Lossy: frame tag(3) + magic(3) + dims(4) at offset 26; 14-bit values.
      if (bytes.length < 30) return null;
      if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
      const width = view.getUint16(26, true) & 0x3fff;
      const height = view.getUint16(28, true) & 0x3fff;
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (fourcc === "VP8L") {
      // Lossless: signature(1) then 14-bit width-1/height-1 packed LE @21.
      if (bytes.length < 25 || bytes[20] !== 0x2f) return null;
      const bits = view.getUint32(21, true);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      return { width, height };
    }
    if (fourcc === "VP8X") {
      // Extended: 24-bit LE width-1/height-1 at offsets 24 and 27.
      if (bytes.length < 30) return null;
      const width = (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)) + 1;
      const height = (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)) + 1;
      return { width, height };
    }
    return null;
  }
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
