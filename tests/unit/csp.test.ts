import { describe, expect, it } from "vitest";
import { buildCsp, BLOB_MEDIA_HOST } from "@/lib/csp";

/**
 * CSP (shared by proxy + tests now). The Blob driver serves meme media
 * from *.public.blob.vercel-storage.com — img-src/media-src must allow
 * exactly that host, and nothing broader (no bare https: wildcard).
 */
describe("buildCsp", () => {
  it("allows the Vercel Blob host for meme media only", () => {
    const csp = buildCsp("testnonce", false);
    expect(csp).toContain(`img-src 'self' blob: data: ${BLOB_MEDIA_HOST}`);
    expect(csp).toContain(`media-src 'self' blob: data: ${BLOB_MEDIA_HOST}`);
    // No wildcard https trust beyond the scoped blob host: the blob
    // host is the only https: source, and there is no bare/wildcard token.
    expect(csp.split(/[\s;]+/)).not.toContain("https://*");
    expect(csp).not.toContain("https: *");
    expect(csp).not.toContain("blob.vercel-storage.com *");
  });

  it("keeps the strict script policy and nonce wiring", () => {
    const prod = buildCsp("abc123", false);
    expect(prod).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic' 'wasm-unsafe-eval'");
    expect(prod).not.toContain("'unsafe-eval'");
    expect(prod).toContain("frame-ancestors 'none'");
    expect(prod).toContain("connect-src 'self'");
  });

  it("dev adds unsafe-eval for React debug stacks only", () => {
    expect(buildCsp("n", true)).toContain("'unsafe-eval'");
  });
});
