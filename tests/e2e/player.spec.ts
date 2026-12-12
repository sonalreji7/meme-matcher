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
    await expect(page.getByRole("alert")).toContainText(/wrong password/i);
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
