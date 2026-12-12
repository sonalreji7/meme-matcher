import type { NextConfig } from "next";

/**
 * Security headers (PROJECT.md §12, Step 15).
 * CSP notes (each allowance verified against runtime needs):
 * - script-src 'self' 'wasm-unsafe-eval': MediaPipe Wasm compilation.
 * - worker-src 'self' blob:: MediaPipe may spawn a worker from a blob URL.
 * - connect-src 'self': self-hosted model/Wasm/pack fetches; no analytics.
 * - img-src/media-src 'self' blob: data:: local meme media + previews.
 * - No third-party scripts anywhere; no microphone/geolocation.
 * 'unsafe-inline' is intentionally NOT used for scripts. Next injects its
 * hydration bootstrap inline in some modes — if the console shows a CSP
 * violation in production, switch script-src to a proxy-issued nonce
 * (see guides/content-security-policy.md in installed Next docs) rather
 * than widening to 'unsafe-inline'.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob: data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "upgrade-insecure-requests",
].join("; ");

const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: CONTENT_SECURITY_POLICY },
  {
    key: "Permissions-Policy",
    value: "camera=(self), microphone=(), geolocation=(), payment=()",
  },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains",
  },
  { key: "X-Frame-Options", value: "DENY" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        headers: SECURITY_HEADERS,
      },
      {
        // Service worker must never be stale-cached by HTTP caches.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        // Self-hosted MediaPipe model/wasm: long-lived, revalidated by SW.
        source: "/mediapipe/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400" }],
      },
    ];
  },
};

export default nextConfig;
