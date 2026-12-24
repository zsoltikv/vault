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

// An older waiting/active worker must not advertise push support.
self.addEventListener("message", (event) => {
  if (event.data === "vault-push-capability") event.ports[0]?.postMessage(1);
});

function releaseTarget(value) {
  return (
    typeof value === "string" &&
    /^(steam\/[1-9]\d{0,9}|game\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.test(
      value,
    )
  );
}
function releaseDay(value) {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
self.addEventListener("push", (event) => {
  let payload;
  try {
    payload = event.data?.json();
  } catch {
    return;
  }
  if (
    (payload?.type !== "vault-test" && payload?.type !== "vault-release") ||
    typeof payload.id !== "string" ||
    !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(payload.id)
  )
    return;
  if (payload.type === "vault-release") {
    const { target, title, before, after, kind } = payload;
    if (
      !releaseTarget(target) ||
      typeof title !== "string" ||
      !title.trim() ||
      title.length > 200 ||
      !releaseDay(before) ||
      !releaseDay(after) ||
      before === after ||
      kind !== (after > before ? "delayed" : "advanced")
    )
      return;
    event.waitUntil(
      self.registration.showNotification(title, {
        body:
          (kind === "delayed" ? "Release delayed" : "Release moved earlier") +
          ": " +
          before +
          " → " +
          after,
        icon: new URL("icon-192.png", scope).href,
        tag: "vault-release:" + payload.id,
        data: target,
      }),
    );
    return;
  }
  event.waitUntil(
    self.registration.showNotification("VAULT", {
      body: "Test notification from VAULT.",
      icon: new URL("icon-192.png", scope).href,
      tag: "vault-test:" + payload.id,
      data: "vault-test",
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  const route = event.notification.data;
  if (route !== "vault-test" && !releaseTarget(route)) return;
  event.notification.close();
  event.waitUntil(
    (async () => {
      const target = new URL(
        route === "vault-test" ? "#settings" : "#" + route,
        scope,
      );
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const client of windows) {
        const current = new URL(client.url);
        if (
          current.origin !== target.origin ||
          current.pathname !== target.pathname ||
          current.search
        )
          continue;
        try {
          const ready =
            current.href === target.href
              ? client
              : await client.navigate(target.href);
          if (ready) return await ready.focus();
        } catch {
          // The window may have closed while we were selecting it.
        }
      }
      await self.clients.openWindow(target.href);
    })(),
  );
});
