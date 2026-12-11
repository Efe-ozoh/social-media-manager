/*
 * CodeSync Hub service worker.
 *
 * Safety rules, because this app holds a login session and private social
 * media data:
 *   - Never cache /api/*, HTML pages, or anything that needs a session.
 *   - Never cache non-GET requests.
 *   - Only cache hashed build assets (/ _next/static), the app icons, the
 *     manifest and the offline page.
 *
 * A navigation request goes to the network every time. If it fails (offline)
 * the cached offline page answers instead, so no stale dashboard HTML and no
 * private data is ever served from the cache.
 */

const VERSION = "v1";
const STATIC_CACHE = `codesync-static-${VERSION}`;
const OFFLINE_CACHE = `codesync-offline-${VERSION}`;
const CACHE_PREFIX = "codesync-";
const KEEP_CACHES = [STATIC_CACHE, OFFLINE_CACHE];

const OFFLINE_URL = "/offline";
const PRECACHE_URLS = [
  OFFLINE_URL,
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(OFFLINE_CACHE);
      // One failed file must not fail the whole install.
      await Promise.all(
        PRECACHE_URLS.map((url) =>
          cache.add(new Request(url, { cache: "reload" })).catch(() => {}),
        ),
      );

      // First install: take over at once so the offline page works right away.
      // Later versions wait for the page to send SKIP_WAITING, so an update
      // never swaps code under the user's feet.
      if (!self.registration.active) {
        await self.skipWaiting();
      }
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith(CACHE_PREFIX) && !KEEP_CACHES.includes(name))
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;

  // Writes, uploads and anything not a plain GET are never touched.
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // API responses can carry session data: network only, always.
  if (url.pathname.startsWith("/api/")) return;

  // HTML, including the dashboard: network only, with the offline page as the
  // only fallback. Nothing is written to a cache here.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() =>
        caches
          .match(OFFLINE_URL)
          .then((cached) => cached || new Response("You are offline.", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          })),
      ),
    );
    return;
  }

  // Hashed build output and the icons: safe to serve from the cache first.
  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest"
  ) {
    event.respondWith(cacheFirst(request));
  }
});

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response.ok && response.type === "basic") {
    cache.put(request, response.clone());
  }
  return response;
}
