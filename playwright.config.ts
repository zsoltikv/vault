import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  use: { baseURL: "http://127.0.0.1:4173/vault/" },
  projects: [
    { name: "desktop", use: devices["Desktop Chrome"] },
    { name: "iphone", use: devices["iPhone 13"] },
  ],
  webServer: {
    command: "npm run preview -- --host 127.0.0.1 --port 4173 --strictPort",
    url: "http://127.0.0.1:4173/vault/",
  },
});
