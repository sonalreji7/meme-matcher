import { defineConfig } from "@playwright/test";

/**
 * E2E (Step 9/16): Chromium with a fake camera device.
 * Real tests are added in Step 9; this is install + config only for now.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000",
    trace: "on-first-retry",
    launchOptions: {
      args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
    },
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        // E2E admin password: pw used by the upload-rejection test. In CI
        // the workflow sets ADMIN_PASSWORD to match; locally reuseExistingServer
        // may attach to a dev server started with different env — export
        // ADMIN_PASSWORD=e2e-test-password npm run dev, or let the config
        // build+start its own server (default when port 3000 is free).
        command: "npm run build && npm run start",
        env: {
          ADMIN_PASSWORD: process.env.ADMIN_PASSWORD ?? "e2e-test-password",
          SESSION_SECRET: process.env.SESSION_SECRET ?? "e2e-test-session-secret-not-for-production",
        },
        url: "http://127.0.0.1:3000",
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
      },
});
