import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  outputDir: "build/test-results",
  fullyParallel: true,
  workers: 4,
  timeout: 20_000,
  globalTimeout: 100_000,
  reporter: "list",
  use: { baseURL: "http://localhost:5298" },
  projects: [
    { name: "chromium", use: devices["Desktop Chrome"] },
    { name: "webkit", use: devices["Desktop Safari"] },
  ],
  webServer: [
    {
      command: "pnpm exec vite build && pnpm exec vite preview --port 5298 --strictPort",
      url: "http://localhost:5298",
      env: { VITE_API_URL: "http://localhost:5297" },
    },
    { command: "node e2e/telegram-server.ts", url: "http://localhost:5297/packs/TestPack" },
  ],
});
