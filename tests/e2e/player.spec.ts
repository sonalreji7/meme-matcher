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
