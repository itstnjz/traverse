// Keeps the app on the phone. It opens from the kept copy at once, on any network, and gets the newest one in the background
// for the next time.
const C = "traverse-5";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => { for (const k of await caches.keys()) if (k !== C) await caches.delete(k); await clients.claim(); })()));
self.addEventListener("message", (e) => e.data && e.data.keep && e.waitUntil(page(new Request(e.data.keep)).catch(() => {}))); // the first time, the page came past this worker
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url), p = u.pathname;
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (/\/home\/$/.test(p)) {
    const fresh = page(e.request); e.waitUntil(fresh.catch(() => {}));
    e.respondWith(caches.match(u.origin + p).then((x) => x || fresh));
  } else if (/\/home\/[\w./-]+\.\w+$/.test(p)) e.respondWith(caches.match(e.request).then((x) => x || file(e.request)));
});
async function file(req) { const r = await fetch(req); if (r.ok) await (await caches.open(C)).put(req, r.clone()); return r; }
/** A new page is kept only together with the program it belongs to, so the two always match. */
async function page(req) {
  const r = await fetch(req, { cache: "no-store" }); if (!r.ok) return r;
  const u = new URL(req.url), c = await caches.open(C), text = await r.clone().text(), want = [...text.matchAll(/(?:src|href)="((?:app|onest)\.[^"]+)"/g)].map((m) => new URL(m[1], u.origin + u.pathname).href);
  for (const x of want) if (!(await c.match(x))) await file(new Request(x));
  await c.put(u.origin + u.pathname, r.clone());
  for (const k of await c.keys()) { const v = new URL(k.url); if (/\/app\.(js|css)$/.test(v.pathname) && !want.includes(k.url)) await c.delete(k); }
  return r;
}
// The server says that the VPN ended. iOS wants every message shown.
self.addEventListener("push", (e) => {
  let m = {}; try { m = e.data.json(); } catch { /* shown without words of its own */ }
  e.waitUntil(self.registration.showNotification(m.title || "AcclineVPN", { body: m.body || "", tag: "vpn", icon: self.registration.scope + "icon.png", lang: m.lang || "en", dir: m.lang === "fa" ? "rtl" : "ltr" }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil((async () => { const l = await clients.matchAll({ type: "window", includeUncontrolled: true }), w = l.find((x) => x.url.startsWith(self.registration.scope)); if (w) return w.focus(); return clients.openWindow(self.registration.scope); })());
});
