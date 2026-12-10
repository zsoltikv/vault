import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  use: { baseURL: "http://127.0.0.1:4173/vault/" },
  projects: [
    { name: "desktop", use: devices["Desktop Chrome"] },
    {
      name: "iphone",
      // WebKit's intercepted Auth fixtures cannot route cross-origin fetches
      // from SW-controlled pages. The PWA suite opts back into real workers.
      use: { ...devices["iPhone 13"], serviceWorkers: "block" },
    },
  ],
  webServer: [
    {
      command: "npm run preview -- --host 127.0.0.1 --port 4173 --strictPort",
      url: "http://127.0.0.1:4173/vault/",
    },
    // Isolated fixture server; never part of the production artifact.
    {
      command:
        "npm run build -- --outDir node_modules/.cache/vault-e2e --emptyOutDir && npm run preview -- --outDir node_modules/.cache/vault-e2e --bypass-lock --host 127.0.0.1 --port 4174 --strictPort",
      url: "http://127.0.0.1:4174/vault/",
      env: {
        VITE_SUPABASE_URL: "https://fixture.supabase.co",
        VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_only",
      },
    },
  ],
});
