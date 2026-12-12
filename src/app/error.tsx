"use client";

import { useEffect } from "react";

/**
 * Global error boundary (PROJECT §9): a friendly screen instead of a
 * blank page. No alerts, no stack traces shown to visitors.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Console only — never surface internals to stall visitors.
    console.error("Meme Matcher error boundary:", error.message);
  }, [error]);

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: 24,
        textAlign: "center",
        background: "#0e3b2e",
        color: "#fff7e0",
        fontFamily: "system-ui, sans-serif",
      }}
    >
      <div>
        <span aria-hidden="true" style={{ fontSize: 56 }}>
          ⚠️
        </span>
        <h1 style={{ fontSize: "clamp(28px, 5vw, 44px)" }}>Something went wrong</h1>
        <p style={{ maxWidth: 520, margin: "12px auto" }}>
          The game hit a snag. Press Retry — if it keeps happening, reload the page once.
        </p>
        <button
          type="button"
          onClick={reset}
          style={{
            fontSize: 20,
            padding: "14px 36px",
            borderRadius: 999,
            border: "none",
            background: "#d6402f",
            color: "#fff7e0",
            cursor: "pointer",
          }}
        >
          Retry
        </button>
      </div>
    </main>
  );
}
