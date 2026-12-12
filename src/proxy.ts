import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/server/auth";

/**
 * Next.js 16 Proxy (formerly Middleware — see
 * node_modules/next/dist/docs/app/getting-started/proxy.md).
 *
 * Two jobs:
 * 1) Optimistic admin gate: unauthenticated /admin visits redirect to
 *    login; unauthenticated /api/admin calls get 401. Every admin route
 *    handler still re-verifies the session itself (PROJECT.md §9) — the
 *    proxy is never the only line of defense. Runs on the Node.js runtime.
 * 2) Strict CSP with a per-request nonce (Step 15 hardening; pattern per
 *    node_modules/next/dist/docs/app/guides/content-security-policy.md).
 *    Next emits inline hydration bootstrap scripts; a plain
 *    `script-src 'self'` blocks them, leaving the page rendered but
 *    non-interactive (the "Start button does nothing" bug). The nonce
 *    lets Next's own scripts run while everything else stays blocked,
 *    and `'strict-dynamic'` trusts only scripts loaded by nonced ones.
 *    MediaPipe still needs `'wasm-unsafe-eval'`; dev needs
 *    `'unsafe-eval'` (React debug stacks) — neither is a production
 *    script-eval hole. Other security headers live in next.config.ts;
 *    CSP must live here because only the proxy can mint a fresh nonce
 *    per request. Pages must be dynamically rendered for nonces —
 *    root layout awaits `connection()` (src/app/layout.tsx).
 */

const PAGE_EXCLUDED_PREFIXES = ["/api/", "/_next/", "/mediapipe/"];
const PAGE_EXCLUDED_PATHS = new Set(["/favicon.ico", "/sw.js"]);

function buildCsp(nonce: string): string {
  const isDev = process.env.NODE_ENV === "development";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${
      isDev ? " 'unsafe-eval'" : ""
    }`,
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
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isAdminPage = pathname.startsWith("/admin");
  const isAdminApi = pathname.startsWith("/api/admin");

  // Optimistic admin gate (login/logout stay reachable without a session).
  const isLoginPath =
    pathname === "/admin/login" ||
    pathname === "/api/admin/login" ||
    pathname === "/api/admin/logout";
  if ((isAdminPage || isAdminApi) && !isLoginPath) {
    const token = request.cookies.get(SESSION_COOKIE)?.value;
    if (!verifySessionToken(token)) {
      if (isAdminApi) {
        return NextResponse.json({ error: "unauthorized" }, { status: 401 });
      }
      const loginUrl = new URL("/admin/login", request.url);
      loginUrl.searchParams.set("next", pathname);
      return NextResponse.redirect(loginUrl);
    }
  }

  // API routes, static assets, the model files and the service worker
  // don't render HTML — no nonce CSP needed (config headers still apply).
  const isPage =
    !PAGE_EXCLUDED_PATHS.has(pathname) &&
    !PAGE_EXCLUDED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  if (!isPage) return NextResponse.next();

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = buildCsp(nonce);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    // Page routes get the nonce CSP (prefetches excluded per the guide).
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
    // Admin API routes get the gate even though "api" is excluded above.
    "/api/admin/:path*",
  ],
};
