"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** Admin login (PROJECT §9): password → signed httpOnly cookie via /api/admin/login. */
export default function AdminLoginPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Lazy initializer reads ?next= once at mount (client-only page);
  // no effect-synced state (React 19 lint: set-state-in-effect).
  const [nextPath] = useState<string>(() => {
    if (typeof window === "undefined") return "/admin/dashboard";
    const next = new URLSearchParams(window.location.search).get("next");
    return next && next.startsWith("/admin") ? next : "/admin/dashboard";
  });

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) {
        setError(data.message ?? "Login failed. Please try again.");
        setBusy(false);
        return;
      }
      router.push(nextPath);
      router.refresh();
    } catch {
      setError("Could not reach the server. Check the connection and try again.");
      setBusy(false);
    }
  }

  return (
    <main
      style={{
        minHeight: "100dvh",
        display: "grid",
        placeItems: "center",
        padding: 24,
        background: "#0e3b2e",
        color: "#fff7e0",
        fontFamily: "system-ui, sans-serif",
      }}
    >
      <form
        onSubmit={onSubmit}
        style={{ width: "min(420px, 100%)", display: "flex", flexDirection: "column", gap: 14 }}
      >
        <h1 style={{ textAlign: "center", margin: 0 }}>Meme Matcher — Admin</h1>
        <p style={{ textAlign: "center", color: "#e0b44c", margin: 0 }}>
          Organizers only. Visitors never need this page.
        </p>
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          Admin password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
            autoFocus
            style={{
              fontSize: 18,
              padding: "12px 14px",
              borderRadius: 10,
              border: "2px solid #e0b44c",
              background: "#164d3c",
              color: "#fff7e0",
            }}
          />
        </label>
        {error ? (
          <p role="alert" style={{ color: "#ffb4a2", margin: 0 }}>
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={busy || !password}
          style={{
            fontSize: 19,
            fontWeight: 700,
            padding: "14px 20px",
            borderRadius: 999,
            border: "2px solid #e0b44c",
            background: "#d6402f",
            color: "#fff7e0",
            cursor: "pointer",
          }}
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </main>
  );
}
