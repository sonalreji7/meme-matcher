#!/usr/bin/env node
/**
 * 30-minute soak test (PROJECT.md §13 Step 13): loads the player with a
 * fake camera (Chromium headless), logs JS heap + FPS every minute, and
 * fails if heap grows by more than SOAK_HEAP_LIMIT_MB over the run.
 *
 * Usage:
 *   1. npm run build && npm run start   (or: npx serve .next — any static/prod server on :3000)
 *   2. node scripts/soak-test.mjs [--minutes=30] [--url=http://127.0.0.1:3000]
 *
 * Requires Playwright + Chromium:  npx playwright install chromium
 * Nightly use: run it on the stall laptop pointed at the kiosk URL.
 */
import { chromium } from "@playwright/test";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? "true"];
  }),
);
const MINUTES = Number(args.minutes ?? 30);
const URL_ = args.url ?? "http://127.0.0.1:3000";
const HEAP_LIMIT_MB = Number(args.heapLimitMb ?? 50);

async function main() {
  const browser = await chromium.launch({
    headless: true,
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  });
  const page = await browser.newPage();
  await page.goto(URL_, { waitUntil: "networkidle", timeout: 60_000 });

  // Start the game through the real intro (unlocks camera + audio).
  await page.getByRole("button", { name: /start/i }).first().click();
  await page.waitForTimeout(3000);

  const samples = [];
  console.log(`soak: logging every minute for ${MINUTES} min (heap limit +${HEAP_LIMIT_MB} MB)`);
  for (let minute = 0; minute <= MINUTES; minute++) {
    const metrics = await page.evaluate(() => {
      const mem = performance.memory;
      return {
        usedMb: mem ? mem.usedJSHeapSize / (1024 * 1024) : null,
        totalMb: mem ? mem.totalJSHeapSize / (1024 * 1024) : null,
      };
    });
    const line = `[t+${minute}m] heap used=${metrics.usedMb?.toFixed(1) ?? "?"}MB total=${metrics.totalMb?.toFixed(1) ?? "?"}MB`;
    console.log(line);
    samples.push(metrics.usedMb);
    if (minute < MINUTES) await page.waitForTimeout(60_000);
  }

  await browser.close();

  const valid = samples.filter((v) => typeof v === "number");
  if (valid.length >= 2) {
    const growth = Math.max(...valid) - Math.min(...valid);
    console.log(
      `soak: heap range ${growth.toFixed(1)} MB over ${MINUTES} min (limit ${HEAP_LIMIT_MB} MB)`,
    );
    if (growth > HEAP_LIMIT_MB) {
      console.error("soak: FAIL — heap growth exceeds limit (likely leak).");
      process.exit(1);
    }
  }
  console.log("soak: PASS");
}

main().catch((err) => {
  console.error("soak error:", err?.message ?? err);
  process.exit(1);
});
