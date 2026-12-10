/* ============================================================
   Pak Printer — service worker (offline app shell)
   ============================================================ */

const CACHE = "pak-printer-v1.1.0-13";

const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/app.css",
  "./js/app.js",
  "./js/runtime.js",
  "./js/store.js",
  "./js/ui.js",
  "./js/pdf-logo.js",
  "./js/pdf.js",
  "./js/merge.js",
  "./js/sheets.js",
  "./js/sync.js",
  "./js/pin.js",
  "./js/auth.js",
  "./js/privacy.js",
  "./js/tasks.js",
  "./js/config.js",
  "./js/appsscript.js",
  "./js/views/home.js",
  "./js/views/parties.js",
  "./js/views/reports.js",
  "./js/views/settings.js",
  "./js/views/entries.js",
  "./js/views/scriptguide.js",
  "./js/views/reminders.js",
  "./js/views/orders.js",
  "./js/views/stock.js",
  "./assets/new-pak-printer-logo.png",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/icon-maskable-512.png",
  "./assets/icons/apple-touch-icon.png",
  "./assets/icons/favicon-64.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
      .catch((err) => console.warn("precache failed", err))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  // never cache Google APIs / auth — always live
  if (url.origin !== self.location.origin) return;

  // app navigation: network first, fall back to offline shell
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put("./index.html", copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match("./index.html").then((r) => r || caches.match("./")))
    );
    return;
  }

  // static files: cache first, then network
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
    })
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "skipWaiting") self.skipWaiting();
});
