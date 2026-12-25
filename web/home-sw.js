// Keeps the app's last copy, so that it opens at once, also on a network that blocks the server.
const C = "traverse-3";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => { for (const k of await caches.keys()) if (k !== C) await caches.delete(k); await clients.claim(); })()));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url), p = u.pathname;
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (/\/home\/$/.test(p)) e.respondWith(page(u.origin + p, e.request));
  else if (/\/home\/[\w./-]+\.\w+$/.test(p)) e.respondWith(caches.match(e.request).then((x) => x || net(e.request, e.request, p)));
});
async function net(req, key, p) {
  const r = await fetch(req);
  if (r.ok) { const c = await caches.open(C); if (/app\.(js|css)$/.test(p || "")) for (const k of await c.keys()) if (new URL(k.url).pathname === p) await c.delete(k); await c.put(key, r.clone()); } // the build before this one is no longer needed
  return r;
}
async function page(key, req) {
  const late = new Promise((_, no) => setTimeout(no, 3500)); late.catch(() => {});
  try { return await Promise.race([net(req, key), late]); }
  catch { return (await caches.match(key)) || fetch(req); }
}
