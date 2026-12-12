import { NextResponse } from "next/server";
import { sessionCookieOptions } from "@/server/auth";

/** POST /api/admin/logout — clear the admin session cookie. */
export async function POST() {
  const opts = sessionCookieOptions();
  const response = NextResponse.json({ ok: true });
  response.cookies.set(opts.name, "", {
    httpOnly: opts.httpOnly,
    sameSite: opts.sameSite,
    secure: opts.secure,
    path: opts.path,
    maxAge: 0,
  });
  return response;
}
