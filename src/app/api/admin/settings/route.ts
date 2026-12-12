import { NextResponse } from "next/server";
import { settingsSchema } from "@/core/settings";
import { isAuthenticatedRequest } from "@/server/auth";
import { getPackRepository } from "@/server/storage";

/**
 * PATCH /api/admin/settings — persist tuning overrides into pack.json
 * (admin only, session re-verified). Body: partial settings object.
 * Tuning needs no redeploy: the player resolves pack settings on load.
 */
export async function PATCH(request: Request) {
  if (!isAuthenticatedRequest(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const parsed = settingsSchema.partial().safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "invalid_settings",
        message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
      },
      { status: 400 },
    );
  }
  const repo = getPackRepository();
  const pack = await repo.updateSettings(parsed.data);
  return NextResponse.json({ ok: true, pack });
}
