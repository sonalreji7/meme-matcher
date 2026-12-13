import { expect, test } from "@playwright/test";

/**
 * Player e2e (Step 9). Chromium runs with a fake camera
 * (--use-fake-device-for-media-stream) and fake UI (--use-fake-ui-for-media-stream)
 * from playwright.config.ts, so getUserMedia resolves without a real camera
 * and without a permission prompt.
 */

test.describe("player", () => {
  test("intro → ready with fake camera", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /meme matcher/i })).toBeVisible();
    await page.getByRole("button", { name: /start/i }).first().click();

    // Loading states are transient; the fake camera + self-hosted model
    // should carry us to ready ("Pull a face!") or holding if the fake
    // stream happens to produce a face-like frame. Either proves the loop.
    await expect(page.getByText(/pull a face|hold it/i).first()).toBeVisible({ timeout: 60_000 });
  });

  test("denied camera shows the denied screen with a fix step", async ({ browser }) => {
    const context = await browser.newContext({
      permissions: [], // no camera permission grant
    });
    const page = await context.newPage();
    // Force denial: override getUserMedia to reject with NotAllowedError.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "mediaDevices", {
        value: {
          getUserMedia: () => Promise.reject(new DOMException("denied", "NotAllowedError")),
        },
        configurable: true,
      });
    });

    await page.goto("/");
    await expect(page.getByRole("heading", { name: /meme matcher/i })).toBeVisible();
    await page.getByRole("button", { name: /start/i }).first().click();

    await expect(page.getByRole("heading", { name: /camera blocked/i })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText(/address bar/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /retry/i })).toBeVisible();

    await context.close();
  });

  test("offline reload still reaches the player (service worker)", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /meme matcher/i })).toBeVisible();
    // Wait for the SW to control the page (precache + claim).
    await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, {
      timeout: 30_000,
    });
    await page.context().setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" });
    // Shell served from cache: intro renders without network.
    await expect(page.getByRole("heading", { name: /meme matcher/i })).toBeVisible({
      timeout: 30_000,
    });
    await page.context().setOffline(false);
  });

  test("admin login rejects a wrong password", async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto("/admin/login");
    await expect(page.getByRole("heading", { name: /admin/i })).toBeVisible();
    await page.getByLabel(/password/i).fill("definitely-wrong-password");
    await page.getByRole("button", { name: /sign in/i }).click();
    // Scoped to <p> — Next's hidden route announcer is also role="alert".
    await expect(page.locator("p[role='alert']")).toContainText(/wrong password/i);
    await context.close();
  });

  test("admin upload rejects an oversized file (server re-validation)", async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    // Sign in via the API (cookie lands in this context).
    const login = await page.request.post("/api/admin/login", {
      data: { password: process.env.E2E_ADMIN_PASSWORD ?? "e2e-test-password" },
    });
    expect(login.ok()).toBeTruthy();

    // 200 KB of zeros named .jpg: exceeds the 150 KB cap. The server
    // sniffs before trusting extensions, so either size or MIME rejection
    // proves re-validation happened (§9).
    const meme = {
      id: "e2e-oversized",
      title: "Oversized",
      film: "Test Film",
      caption: "too big",
      tags: [],
      enabled: true,
      image: { src: "e2e-oversized.jpg", width: 10, height: 10 },
      audio: { src: "e2e-oversized.mp3", durationMs: 1000 },
      signature: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    };
    const res = await page.request.post("/api/admin/upload", {
      multipart: {
        image: { name: "e2e-oversized.jpg", mimeType: "image/jpeg", buffer: Buffer.alloc(200_000) },
        audio: { name: "e2e-oversized.mp3", mimeType: "audio/mpeg", buffer: Buffer.alloc(1024) },
        meme: JSON.stringify(meme),
      },
    });
    expect(res.status()).toBe(400);
    const body = (await res.json()) as { error?: string; issues?: string[] };
    expect(body.error).toBe("validation_failed");
    expect(body.issues?.some((i) => /too_large|mime/.test(i))).toBeTruthy();
    await context.close();
  });

  test("uploaded media is served at the player URL, not /packs/ (flash-bug regression)", async ({
    browser,
  }) => {
    // Regression: the player resolved media against static /packs/<id>/
    // while dashboard uploads live in data/packs/<id>/ served only by
    // /api/media/[...path] — every upload 404'd, audio errored instantly,
    // and reveals flashed past unseen. This test uploads a real meme via
    // the admin API, then asserts BOTH URLs the player/admin would use
    // resolve with the sniffed content types.
    const context = await browser.newContext();
    const page = await context.newPage();
    const login = await page.request.post("/api/admin/login", {
      data: { password: process.env.E2E_ADMIN_PASSWORD ?? "e2e-test-password" },
    });
    expect(login.ok()).toBeTruthy();

    // Minimal valid PNG 600x600 (magic + IHDR dims) and WAV (RIFF/WAVE).
    const png = Buffer.alloc(96);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    png.writeUInt32BE(13, 8);
    png.write("IHDR", 12, "ascii");
    png.writeUInt32BE(600, 16);
    png.writeUInt32BE(600, 20);
    const wav = Buffer.alloc(80);
    wav.write("RIFF", 0, "ascii");
    wav.writeUInt32LE(72, 4);
    wav.write("WAVE", 8, "ascii");
    wav.write("fmt ", 12, "ascii");
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(22050, 24);
    wav.writeUInt32LE(22050 * 2, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write("data", 36, "ascii");
    wav.writeUInt32LE(32, 40);

    const meme = {
      id: "e2e-media-check",
      title: "Media Check",
      film: "Test Film",
      caption: "can you hear me",
      tags: [],
      enabled: true,
      image: { src: "e2e-media-check.png", width: 600, height: 600 },
      audio: { src: "e2e-media-check.wav", durationMs: 1000 },
      signature: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    };
    const up = await page.request.post("/api/admin/upload", {
      multipart: {
        image: { name: "e2e-media-check.png", mimeType: "image/png", buffer: png },
        audio: { name: "e2e-media-check.wav", mimeType: "audio/wav", buffer: wav },
        meme: JSON.stringify(meme),
        replace: "1",
      },
    });
    expect(up.ok(), await up.text()).toBeTruthy();

    // The exact URLs the player resolves (pack-client mediaBase) and the
    // admin dashboard uses (repo.mediaUrl) must both serve the bytes.
    for (const [path, type] of [
      ["/api/media/sample/e2e-media-check.png", "image/png"],
      ["/api/media/sample/e2e-media-check.wav", "audio/wav"],
      ["/api/admin/pack", "application/json"],
    ] as const) {
      const res = await page.request.get(path);
      expect(res.ok(), `${path} -> ${res.status()}`).toBeTruthy();
      expect(res.headers()["content-type"] ?? "").toContain(type);
    }
    const adminPack = (await (await page.request.get("/api/admin/pack")).json()) as {
      memes: Array<{ id: string; imageUrl?: string; audioUrl?: string }>;
    };
    const stored = adminPack.memes.find((m) => m.id === "e2e-media-check");
    expect(stored?.imageUrl).toBe("/api/media/sample/e2e-media-check.png");
    expect(stored?.audioUrl).toBe("/api/media/sample/e2e-media-check.wav");

    await context.close();
  });

  test("keyboard: Space starts from intro", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /meme matcher/i })).toBeVisible();
    await page.keyboard.press("Space");
    // Should leave the intro (loading or ready).
    await expect(page.getByRole("heading", { name: /meme matcher/i })).toBeHidden({
      timeout: 30_000,
    });
  });
});
