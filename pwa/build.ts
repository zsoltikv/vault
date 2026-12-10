import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Plugin } from "vite";

export function pwaWorker(): Plugin {
  return {
    name: "vault-pwa-worker",
    apply: "build",
    async generateBundle(_, bundle) {
      // Only immutable executable shell assets, not HTML, icons or media.
      const assets = Object.keys(bundle)
        .filter((name) => /^assets\/[\w-]+\.(?:js|css)$/.test(name))
        .sort();
      const worker = await readFile(
        new URL("./worker.js", import.meta.url),
        "utf8",
      );
      const metadata = await Promise.all(
        ["../index.html", "../public/manifest.webmanifest"].map((path) =>
          readFile(new URL(path, import.meta.url), "utf8"),
        ),
      );
      const version = createHash("sha256")
        .update(JSON.stringify([assets, worker, metadata]))
        .digest("hex")
        .slice(0, 20);
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: `const shell = ${JSON.stringify({ version, assets })};\n${worker}`,
      });
    },
  };
}
