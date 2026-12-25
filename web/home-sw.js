// Keeps the page's last copy, so the Connect button is there even on a network that blocks the server.
const C = "traverse-1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(clients.claim()));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (/\/home$/.test(u.pathname)) e.respondWith(page(u.origin + u.pathname, e.request));
  else if (/\/page\//.test(u.pathname)) e.respondWith(caches.match(e.request).then((x) => x || net(e.request, e.request)));
});
async function net(req, key) { const r = await fetch(req); if (r.ok) (await caches.open(C)).put(key, r.clone()); return r; }
async function page(key, req) {
  const late = new Promise((_, no) => setTimeout(no, 3500)); late.catch(() => {});
  try { return await Promise.race([net(req, key), late]); }
  catch { return (await caches.match(key)) || fetch(req); }
}
