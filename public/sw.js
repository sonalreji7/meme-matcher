/**
 * Meme Matcher service worker (PROJECT.md §14 Step 14).
 * Hand-written, no dependency. Strategy:
 *  - Precaches the app shell, fonts and MediaPipe assets at install.
 *  - /api/pack: stale-while-revalidate (instant offline, fresh in bg).
 *  - Meme media (/api/media/* and *.public.blob.vercel-storage.com):
 *    cache-first — immutable per pack bump.
 *  - Navigations + app JS: network-first, falling back to the cached
 *    shell, so a hard reload offline still reaches the player (index)
 *    AND a fixed bundle can never be masked by a stale cache-first hit.
 *    (The old "cache-first on /_next/static/" shipped a broken bundle
 *    forever: reloads kept serving pre-fix JS. Dev in particular must
 *    always see current code.)
 *  - Cache version is bumped by the build id injected at registration
 *    time (see ServiceWorkerRegister: ?v=<buildId> → cache name suffix).
 *    SW_VERSION below is ALSO bumped by hand whenever the caching
 *    strategy changes, so existing installs purge on next load.
 *  - MediaPipe wasm/model URLs are precached at install.
 */

const SW_VERSION = "v4";
const CACHE_PREFIX = "meme-matcher-";
const params = new URL(self.location.href).searchParams;
const VERSION = `${SW_VERSION}-${params.get("v") || "dev"}`;
const STATIC_CACHE = `${CACHE_PREFIX}static-${VERSION}`;
const RUNTIME_CACHE = `${CACHE_PREFIX}runtime-${VERSION}`;

const PRECACHE_URLS = [
  "/",
  "/manifest.webmanifest",
  "/mediapipe/face_landmarker.task",
  "/mediapipe/wasm/vision_wasm_internal.js",
  "/mediapipe/wasm/vision_wasm_internal.wasm",
  "/mediapipe/wasm/vision_wasm_module_internal.js",
  "/mediapipe/wasm/vision_wasm_module_internal.wasm",
  // Pack JSON itself comes from /api/pack (stale-while-revalidate below).
  // Media precaching happens at runtime: the player prefetches clip URLs,
  // and this worker caches them cache-first on the way through.
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      // Best-effort: a missing optional asset must not block install.
      await Promise.allSettled(PRECACHE_URLS.map((url) => cache.add(url)));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith(CACHE_PREFIX) && k !== STATIC_CACHE && k !== RUNTIME_CACHE)
          .map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});

/**
 * App code (JS chunks, fonts, manifest): network-first so a deployed fix
 * reaches the stall on the next reload; cache is the offline fallback.
 * (Cache-first here is the bug that kept serving the pre-fix bundle.)
 */
async function networkFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put(request, response.clone());
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw new Error("offline and not cached");
  }
}

/** Cache-first for truly immutable bytes (MediaPipe, meme media). */
async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok) {
    cache.put(request, response.clone());
  }
  return response;
}

/** Stale-while-revalidate (pack JSON): serve cache, refresh in background. */
async function staleWhileRevalidate(request) {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response && response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => cached);
  return cached ?? network;
}

/** Network-first for navigations; fall back to cached "/" offline. */
async function navigationHandler(request) {
  try {
    const response = await fetch(request);
    const cache = await caches.open(STATIC_CACHE);
    cache.put("/", response.clone());
    return response;
  } catch {
    const cache = await caches.open(STATIC_CACHE);
    const shell = (await cache.match("/")) || (await cache.match(request));
    if (shell) return shell;
    return new Response("Offline — please reload once you're back online.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;
  const isBlobMedia =
    url.hostname.endsWith(".public.blob.vercel-storage.com") ||
    url.hostname === "public.blob.vercel-storage.com";

  // Navigations (SPA shell).
  if (request.mode === "navigate") {
    event.respondWith(navigationHandler(request));
    return;
  }

  // Vercel Blob meme media is cross-origin but content-addressed by stable
  // pathname; cache it like /api/media so a packed visitor can replay
  // offline after the first load.
  if (isBlobMedia) {
    event.respondWith(cacheFirst(request));
    return;
  }

  if (!sameOrigin) return; // let the network handle other cross-origin

  const path = url.pathname;

  // Live pack: stale-while-revalidate (fresh copy lands in background).
  if (path === "/api/pack") {
    event.respondWith(staleWhileRevalidate(request));
    return;
  }

  // Admin APIs must always hit the network (auth + writes).
  if (path.startsWith("/api/admin")) return;

  // App code: NETWORK-first (see networkFirst) — never mask a fix.
  // Legacy /packs/* (pre-/api/media dev builds) likewise network-first:
  // cache-first would keep serving stale bytes for paths that changed.
  if (
    path.startsWith("/_next/static/") ||
    path.startsWith("/packs/") ||
    path.endsWith(".woff2") ||
    path === "/manifest.webmanifest"
  ) {
    event.respondWith(networkFirst(request));
    return;
  }

  // MediaPipe model + wasm: immutable, self-hosted — cache-first.
  if (path.startsWith("/mediapipe/")) {
    event.respondWith(cacheFirst(request));
    return;
  }

  // Meme media via the fs driver route: cache-first (immutable per pack
  // bump — filenames are content-stable per meme id; the fps media route
  // sends Cache-Control: immutable).
  if (path.startsWith("/api/media/")) {
    event.respondWith(cacheFirst(request));
  }
});
