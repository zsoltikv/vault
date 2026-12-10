import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));
const dependencies = fileURLToPath(
  new URL("../../node_modules", import.meta.url),
);
const address = { host: "127.0.0.1", port: 4174, strictPort: true };
const headers = {
  "Content-Security-Policy":
    "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'; worker-src 'none'",
  "Referrer-Policy": "no-referrer",
};

export default defineConfig({
  root,
  base: "/",
  envDir: false,
  envPrefix: "MEMORY_CORE_UNUSED_",
  publicDir: false,
  cacheDir: `${dependencies}/.cache/memory-core`,
  server: {
    ...address,
    headers,
    hmr: false,
    ws: false,
    fs: { allow: [root, dependencies] },
  },
  preview: { ...address, headers },
  build: {
    outDir: `${dependencies}/.cache/memory-core-build`,
    emptyOutDir: true,
    modulePreload: { polyfill: false },
    assetsInlineLimit: 0,
  },
});
