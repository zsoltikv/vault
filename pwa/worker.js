/* global self, caches, shell, Request, Response, URL, fetch */

const scope = self.registration.scope;
const prefix = `vault-shell:${scope}:`;
const cacheName = prefix + shell.version;
const assets = new Set(shell.assets.map((path) => new URL(path, scope).href));

const offline = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>VAULT — Connection unavailable</title>
<style>
  body { margin: 0; padding: 2rem; background: #080809; color: #f5f5f5; font: 1rem/1.5 system-ui, sans-serif; }
  main { max-width: 32rem; margin: 10vh auto 0; }
  a { color: inherit; display: inline-flex; align-items: center; min-height: 44px; }
</style>
<main>
  <h1>Connection unavailable</h1>
  <p>VAULT needs a connection to open your private archive.</p>
  <a href="./">Try again</a>
</main>
</html>`;

self.addEventListener("install", (event) => {
  // A failed precache never replaces the working worker. Do not skip waiting:
  // open tabs may still need lazy assets from their original release.
  event.waitUntil(
    caches
      .open(cacheName)
      .then((cache) =>
        cache.addAll(
          [...assets].map(
            (url) =>
              new Request(url, {
                credentials: "omit",
                cache: "no-store",
                redirect: "error",
              }),
          ),
        ),
      )
      .catch(async (error) => {
        await caches.delete(cacheName);
        throw error;
      }),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then(async (names) => {
      await Promise.all(
        names
          .filter((name) => name.startsWith(prefix) && name !== cacheName)
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    }),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (
    request.method !== "GET" ||
    request.headers.has("authorization") ||
    request.headers.has("apikey") ||
    request.headers.has("range")
  )
    return;

  // Match the exact root, not PKCE callbacks, other query URLs or arbitrary pages.
  if (request.mode === "navigate" && request.url === scope) {
    event.respondWith(
      fetch(request, { cache: "no-cache" }).catch(
        () =>
          new Response(offline, {
            headers: {
              "Content-Type": "text/html; charset=utf-8",
              "Cache-Control": "no-store",
              "Content-Security-Policy":
                "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
            },
          }),
      ),
    );
  } else if (
    (request.destination === "script" || request.destination === "style") &&
    assets.has(request.url)
  ) {
    event.respondWith(
      caches.match(request, { cacheName }).then(
        (response) => response ?? fetch(request),
        () => fetch(request),
      ),
    );
  }
});
