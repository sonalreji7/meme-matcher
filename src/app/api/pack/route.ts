import { NextResponse } from "next/server";
import { getPackRepository } from "@/server/storage";

/**
 * GET /api/pack — public player read path (PROJECT §8).
 * Delegates to the active storage driver (fs locally; blob on Vercel in
 * Step 18). Media URLs in the response are pack-relative srcs; the
 * pack-client resolves them through mediaUrl().
 */
export async function GET() {
  try {
    const repo = getPackRepository();
    const pack = await repo.getPack();
    if (!pack) {
      return NextResponse.json(
        { error: "pack_not_found", message: "No meme pack is installed on this device yet." },
        { status: 404 },
      );
    }
    return NextResponse.json(pack, { headers: { "Cache-Control": "no-cache" } });
  } catch {
    return NextResponse.json(
      { error: "pack_unavailable", message: "The meme library could not be read." },
      { status: 500 },
    );
  }
}
