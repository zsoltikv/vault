import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { pwaWorker } from "./pwa/build.ts";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const url = env.VITE_SUPABASE_URL || "";
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY || "";
  // Reject invalid input before substitution, never echo it into diagnostics or assets.
  if (
    (url || key) &&
    (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url) ||
      !/^sb_publishable_[a-zA-Z0-9_-]+$/.test(key))
  ) {
    throw new Error(
      "Expected a hosted Supabase URL and browser publishable key, or neither.",
    );
  }
  return {
    base: "/vault/",
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [{ name: "supabase", test: /node_modules\/@supabase\// }],
          },
        },
      },
    },
    envPrefix: [],
    define: {
      "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(url),
      "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(key),
    },
    plugins: [react(), tailwind(), pwaWorker()],
  };
});
