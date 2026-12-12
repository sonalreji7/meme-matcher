import { NextResponse } from "next/server";
import { isAuthenticatedRequest } from "@/server/auth";
import { getPackRepository } from "@/server/storage";

/**
 * GET    /api/admin/pack — current pack (admin only).
 * DELETE /api/admin/pack?id=<slug> — remove a meme (admin only).
 * PATCH  /api/admin/pack { id, enabled } — enable/disable (admin only).
 * Every handler re-verifies the session itself (§9); the proxy is only
 * an optimistic gate.
 */

function unauthorized() {
  return NextResponse.json({ error: "unauthorized" }, { status: 401 });
}

export async function GET(request: Request) {
  if (!isAuthenticatedRequest(request)) return unauthorized();
  const repo = getPackRepository();
  const pack = await repo.getPack();
  if (!pack) return NextResponse.json({ error: "pack_not_found" }, { status: 404 });
  return NextResponse.json(
    {
      pack,
      memes: pack.memes.map((m) => ({
        ...m,
        imageUrl: repo.mediaUrl(m.image.src),
        audioUrl: repo.mediaUrl(m.audio.src),
      })),
    },
    { headers: { "Cache-Control": "no-cache" } },
  );
}

export async function DELETE(request: Request) {
  if (!isAuthenticatedRequest(request)) return unauthorized();
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "missing_id" }, { status: 400 });
  const repo = getPackRepository();
  const pack = await repo.removeMeme(id);
  return NextResponse.json({ ok: true, pack });
}

export async function PATCH(request: Request) {
  if (!isAuthenticatedRequest(request)) return unauthorized();
  let body: { id?: unknown; enabled?: unknown };
  try {
    body = (await request.json()) as { id?: unknown; enabled?: unknown };
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  if (typeof body.id !== "string" || typeof body.enabled !== "boolean") {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const repo = getPackRepository();
  const pack = await repo.setMemeEnabled(body.id, body.enabled);
  return NextResponse.json({ ok: true, pack });
}
