import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Admin auth (PROJECT.md §9): password from env, signed httpOnly cookie.
 * - ADMIN_PASSWORD + SESSION_SECRET from env (never committed).
 * - Login sets an httpOnly, sameSite=strict, secure-in-production cookie.
 * - Every /api/admin route re-verifies the session itself (the proxy is
 *   only an optimistic gate — see proxy.ts).
 * - Login attempts are rate-limited in-memory (fine for v1).
 */

export const SESSION_COOKIE = "mm_admin";
export const SESSION_MAX_AGE_SEC = 60 * 60 * 8; // 8 hours

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_ATTEMPTS = 10;

interface AttemptRecord {
  count: number;
  windowStart: number;
}

const attemptsByKey = new Map<string, AttemptRecord>();

function getSecret(): string {
  const secret = process.env.SESSION_SECRET ?? "";
  if (!secret || secret === "change-me-to-a-long-random-string") {
    // Dev fallback keeps local work unblocked; production must set it.
    return "dev-only-secret-not-for-production";
  }
  return secret;
}

/** Constant-time password check. Returns false when unset/mismatched. */
export function verifyPassword(candidate: string): boolean {
  const expected = process.env.ADMIN_PASSWORD ?? "";
  if (!expected) return false;
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Rate limit: max attempts per minute per key (IP-ish identifier). */
export function checkLoginRateLimit(key: string, now: number = Date.now()): boolean {
  const rec = attemptsByKey.get(key);
  if (!rec || now - rec.windowStart >= RATE_WINDOW_MS) {
    attemptsByKey.set(key, { count: 1, windowStart: now });
    return true;
  }
  rec.count += 1;
  return rec.count <= RATE_MAX_ATTEMPTS;
}

/** Test hook. */
export function resetLoginRateLimit(): void {
  attemptsByKey.clear();
}

function sign(payload: string): string {
  return createHmac("sha256", getSecret()).update(payload).digest("base64url");
}

/** Create a signed session token: base64url(payload).base64url(hmac). */
export function createSessionToken(now: number = Date.now()): string {
  const payloadObj = { v: 1, iat: now, exp: now + SESSION_MAX_AGE_SEC * 1000 };
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

/** Verify a session token (signature + expiry). */
export function verifySessionToken(
  token: string | undefined | null,
  now: number = Date.now(),
): boolean {
  if (!token) return false;
  const dot = token.indexOf(".");
  if (dot <= 0) return false;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = sign(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  if (!timingSafeEqual(a, b)) return false;
  try {
    const obj = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      exp?: number;
    };
    return typeof obj.exp === "number" && obj.exp > now;
  } catch {
    return false;
  }
}

/** Cookie attributes for the admin session. */
export function sessionCookieOptions(): {
  name: string;
  httpOnly: true;
  sameSite: "strict";
  secure: boolean;
  path: string;
  maxAge: number;
} {
  return {
    name: SESSION_COOKIE,
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SEC,
  };
}

/** Is an incoming request authenticated? (reads cookie header). */
export function isAuthenticatedRequest(request: Request): boolean {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  if (!match) return false;
  return verifySessionToken(decodeURIComponent(match.slice(SESSION_COOKIE.length + 1)));
}
