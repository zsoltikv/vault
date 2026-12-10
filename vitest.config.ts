import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: [
      "src/**/*.test.tsx",
      "tests/database/*.test.ts",
      "tests/tmdb/*.test.ts",
      "tests/igdb/*.test.ts",
      "tests/steam/*.test.ts",
      "tests/pwa/*.test.ts",
    ],
  },
});
