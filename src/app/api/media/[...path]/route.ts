import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { NextResponse } from "next/server";

/**
 * GET /api/media/<packId>/<file...> — serves uploaded pack media for the
 * fs driver (PROJECT.md §8). Files added after `next build` are NOT
 * served from /public in production, hence this route.
 * Path traversal is rejected: the resolved path must stay inside the
 * pack directory. Cached immutable (media filenames are content-stable
 * per meme id; pack updates bump updatedAt and may rename files).
 */

const CONTENT_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
};

function packsRoot(): string {
  return join(process.cwd(), "data", "packs");
}

/** True when `target` is inside `root` (both absolute, normalized). */
export function isInsideDir(root: string, target: string): boolean {
  const r = normalize(root);
  const t = normalize(target);
  return t === r || t.startsWith(r + "/");
}

export async function GET(_request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const [packId, ...rest] = path;
  if (!packId || rest.length === 0) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  // Reject traversal attempts outright (encoded or plain).
  const joined = rest.map((seg) => decodeURIComponent(seg)).join("/");
  if (joined.includes("..") || joined.startsWith("/") || joined.includes("\\")) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const packDir = join(packsRoot(), packId);
  const filePath = join(packDir, joined);
  if (!isInsideDir(packDir, filePath)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  try {
    const info = await stat(filePath);
    if (!info.isFile()) {
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }
    const bytes = await readFile(filePath);
    const contentType =
      CONTENT_TYPES[extname(filePath).toLowerCase()] ?? "application/octet-stream";
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=86400, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
}
