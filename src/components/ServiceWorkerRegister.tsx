"use client";

import { useEffect } from "react";

/**
 * Registers the offline service worker (Step 14). The cache version is
 * the Next build id, so each deploy gets fresh static caches while the
 * worker's runtime cache keeps the pack + media for offline play.
 * Renders nothing; mounts in the root layout.
 */
/** True when a service worker controller is active (offline-ready). */
export function isOfflineReady(): boolean {
  return (
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator &&
    !!navigator.serviceWorker.controller
  );
}

export function ServiceWorkerRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    // Build id is injected by Next at compile time where available;
    // timestamp fallback keeps dev simple (worker still caches).
    const buildId =
      (window as unknown as { __NEXT_DATA__?: { buildId?: string } }).__NEXT_DATA__?.buildId ??
      "dev";
    navigator.serviceWorker
      .register(`/sw.js?v=${encodeURIComponent(buildId)}`, { scope: "/" })
      .catch(() => {
        // Offline support is progressive enhancement — never break play.
      });
  }, []);
  return null;
}
