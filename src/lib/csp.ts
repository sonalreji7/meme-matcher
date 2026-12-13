/**
 * Content-Security-Policy construction (shared by the proxy and tests).
 *
 * Media sources: 'self' (fs driver /api/media + /mediapipe), blob:/data:
 * (previews, unlock blip) AND https://*.public.blob.vercel-storage.com —
 * the Blob driver (STORAGE_DRIVER=blob) serves meme images/audio from
 * absolute Vercel Blob URLs, which a 'self'-only policy would block.
 * Narrowly scoped to Vercel's public blob host; no other origin is
 * trusted. connect-src stays 'self' — media is fetched via <img>/<audio>
 * elements (img-src/media-src), not fetch().
 */

export const BLOB_MEDIA_HOST = "https://*.public.blob.vercel-storage.com";

export function buildCsp(nonce: string, isDev: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${
      isDev ? " 'unsafe-eval'" : ""
    }`,
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' blob: data: ${BLOB_MEDIA_HOST}`,
    `media-src 'self' blob: data: ${BLOB_MEDIA_HOST}`,
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
}
