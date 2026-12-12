import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { NextResponse } from "next/server";

/**
 * GET /api/pack — serves the active pack.json (fs driver, R1).
 * Resolution order:
 *   1. $PACK_ID → data/packs/<PACK_ID>/pack.json (default "sample")
 *   2. data/packs/sample/pack.json
 * The blob driver (R2, Step 18) will sit behind the same route.
 * Media files are served by /api/media/[...path] (Step 10).
 */
export async function GET() {
  const packId = process.env.PACK_ID ?? "sample";
  const candidates = [
    join(process.cwd(), "data", "packs", packId, "pack.json"),
    join(process.cwd(), "data", "packs", "sample", "pack.json"),
  ];

  for (const path of candidates) {
    try {
      const text = await readFile(path, "utf8");
      const data = JSON.parse(text) as unknown;
      return NextResponse.json(data, {
        headers: { "Cache-Control": "no-cache" },
      });
    } catch {
      // try the next candidate
    }
  }

  return NextResponse.json(
    { error: "pack_not_found", message: "No meme pack is installed on this device yet." },
    { status: 404 },
  );
}
