import { NextResponse } from "next/server";
import {
  checkLoginRateLimit,
  createSessionToken,
  SESSION_COOKIE,
  sessionCookieOptions,
  verifyPassword,
} from "@/server/auth";

/**
 * POST /api/admin/login — password → signed httpOnly cookie (§9).
 * Rate-limited in-memory (10 attempts/min per IP). No session is created
 * on failure; error responses never reveal whether the password exists.
 */
export async function POST(request: Request) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    request.headers.get("x-real-ip") ??
    "local";

  if (!checkLoginRateLimit(ip)) {
    return NextResponse.json(
      { error: "rate_limited", message: "Too many attempts. Wait a minute and try again." },
      { status: 429 },
    );
  }

  let body: { password?: unknown };
  try {
    body = (await request.json()) as { password?: unknown };
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  const password = typeof body.password === "string" ? body.password : "";
  if (!verifyPassword(password)) {
    return NextResponse.json(
      { error: "invalid_password", message: "Wrong password." },
      { status: 401 },
    );
  }

  const token = createSessionToken();
  const opts = sessionCookieOptions();
  const response = NextResponse.json({ ok: true });
  response.cookies.set(opts.name, token, {
    httpOnly: opts.httpOnly,
    sameSite: opts.sameSite,
    secure: opts.secure,
    path: opts.path,
    maxAge: opts.maxAge,
  });
  void SESSION_COOKIE;
  return response;
}
