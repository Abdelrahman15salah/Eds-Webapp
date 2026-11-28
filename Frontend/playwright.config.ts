import { defineConfig } from "@playwright/test";

// Browser tests run against their own copy of everything, on their own ports, so they never touch your dev servers:
//  - the API on 4100 with a throwaway in-memory database (fresh demo data every run)
//  - the website on 3100, built for production (the real thing users get)
// Run them with:  npm run test:e2e      (from the Frontend folder)
const SITE = 3100;
const API = 4100;

export default defineConfig({
  testDir: "./e2e",
  // The tests tell one story (a student buys, learns, gets a certificate, the admin revokes it), so they run in order.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  globalSetup: "./e2e/global-setup.ts",
  // Everything runs in dark mode (the look the tests were written for); the layout and theme files run again in light mode.
  projects: [
    { name: "dark", use: { colorScheme: "dark" } },
    { name: "light", testMatch: /0[56]-.*.spec.ts/, use: { colorScheme: "light" } },
  ],
  use: {
    baseURL: `http://localhost:${SITE}`,
    channel: "chrome", // the Chrome already on this computer, so nothing needs downloading
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: "node scripts/dev-memory.js",
      cwd: "../Backend",
      env: { DEV_PORT: String(API), DEV_FRONTEND_URL: `http://localhost:${SITE}` },
      url: `http://localhost:${API}/health`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `npx next build && npx next start -p ${SITE}`,
      env: { NEXT_DIST_DIR: ".next-e2e", BACKEND_URL: `http://localhost:${API}` },
      url: `http://localhost:${SITE}/signin`,
      reuseExistingServer: false,
      timeout: 300_000,
    },
  ],
});
