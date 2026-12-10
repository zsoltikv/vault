import { defineConfig, devices } from "@playwright/test";

const chromium = {
  ...devices["Desktop Chrome"],
  launchOptions: {
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
    ],
  },
};

export default defineConfig({
  testDir: "./tests",
  outputDir: "../../test-results/memory-core-playwright",
  workers: 2,
  timeout: 45_000,
  use: {
    baseURL: "http://127.0.0.1:4174/",
  },
  projects: [
    {
      name: "desktop-1440",
      use: { ...chromium, viewport: { width: 1440, height: 900 } },
    },
    {
      name: "desktop-1920",
      use: { ...chromium, viewport: { width: 1920, height: 1080 } },
    },
    {
      name: "iphone-390",
      use: { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } },
    },
    {
      name: "iphone-430",
      use: {
        ...devices["iPhone 15 Pro Max"],
        viewport: { width: 430, height: 932 },
      },
    },
  ],
  webServer: {
    command:
      "node_modules/.bin/vite build --config prototypes/memory-core/vite.config.ts && node_modules/.bin/vite preview --config prototypes/memory-core/vite.config.ts",
    cwd: "../..",
    url: "http://127.0.0.1:4174/",
  },
});
