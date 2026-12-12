/**
 * Meme Matcher service worker (PROJECT.md §14 Step 14).
 * Hand-written, no dependency. Strategy:
 *  - Precaches the app shell, fonts, MediaPipe assets and the sample pack
 *    at install (cache-first for versioned/static assets).
 *  - /api/pack: stale-while-revalidate (instant offline, fresh in bg).
 *  - Meme media (/api/media/*, /packs/*): cache-first.
 *  - Navigations: network-first, falling back to the cached shell, so a
 *    hard reload offline still reaches the player (index).
 * Cache version is bumped by the build id injected at registration
 * time (see ServiceWorkerRegister: ?v=<buildId> → cache name suffix).
 * MediaPipe wasm/model URLs are added at first successful load by the
 * registration code posting them, and precached opportunistically.
 */

const CACHE_PREFIX = "meme-matcher-";
const params = new URL(self.location.href).searchParams;
const VERSION = params.get("v") || "dev";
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
  "/packs/sample/pack.json",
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

/** Cache-first with background refresh for static-ish assets. */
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

  // Navigations (SPA shell).
  if (request.mode === "navigate") {
    event.respondWith(navigationHandler(request));
    return;
  }

  if (!sameOrigin) return; // let the network handle cross-origin

  const path = url.pathname;

  // Live pack: stale-while-revalidate (fresh copy lands in background).
  if (path === "/api/pack") {
    event.respondWith(staleWhileRevalidate(request));
    return;
  }

  // Admin APIs must always hit the network (auth + writes).
  if (path.startsWith("/api/admin")) return;

  // Model + wasm + fonts + bundled assets: cache-first (immutable-ish).
  if (
    path.startsWith("/mediapipe/") ||
    path.startsWith("/_next/static/") ||
    path.startsWith("/packs/") ||
    path.endsWith(".woff2") ||
    path === "/manifest.webmanifest"
  ) {
    event.respondWith(cacheFirst(request));
    return;
  }

  // Meme media via the fs driver: cache-first (immutable per pack bump).
  if (path.startsWith("/api/media/")) {
    event.respondWith(cacheFirst(request));
  }
});
