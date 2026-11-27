// Service worker Urueta: HTML network-first, recursos estáticos stale-while-revalidate.
// Nunca cachea Supabase (datos y autenticación siempre en vivo).
const VERSION = "urueta-v2.1";
const BASE = new URL(self.registration.scope).pathname;
const CORE = [BASE, BASE + "manifest.webmanifest", BASE + "favicon.svg", BASE + "icons/icon-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.hostname.endsWith("supabase.co")) return;

  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req, { cache: "no-store" })
        .then((res) => { const cp = res.clone(); caches.open(VERSION).then((c) => c.put(BASE, cp)); return res; })
        .catch(() => caches.match(BASE))
    );
    return;
  }

  const cacheable = url.origin === location.origin || /fonts\.(googleapis|gstatic)\.com|images\.unsplash\.com/.test(url.hostname);
  if (!cacheable) return;
  e.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const hit = await cache.match(req);
      const net = fetch(req).then((res) => { if (res.ok || res.type === "opaque") cache.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    })
  );
});
