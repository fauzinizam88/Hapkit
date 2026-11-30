/**
 * End-to-end tests: drive the real app in Chromium.
 * Run with: npm run test:e2e   (first time: npx playwright install chromium)
 */
import { defineConfig } from "@playwright/test";

const PORT = 5174; // separate from the dev server (3000) so both can run

export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,          // software WebGL is slow; scenes take a few seconds
  expect: { timeout: 15_000 },
  workers: 1,                // one 3D page at a time keeps timing predictable
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1440, height: 900 },
    launchOptions: {
      // render the three.js scene without a GPU
      args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: `npx vite --port ${PORT} --strictPort --host 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
