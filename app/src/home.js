// Finds the subscription when its address has changed or died: every other address of the panel is tried, directly and
// through the VPN. Inside the VPN the panel also answers at a name of its own, which needs no address at all.
export const INSIDE = "http://sub.traverse.internal";
const path = (u) => (/^https?:\/\/[^/?#]+(\/s\/[\w-]{8,})\/?(?:[?#]|$)/.exec(u || "") || [])[1];

/** The panel's own list of its addresses, sent along with every subscription. */
export function readHomes(headers, url) {
  try {
    const h = Object.entries(headers || {}).find(([k]) => k.toLowerCase() === "traverse-home"), p = path(url), l = h && JSON.parse(atob(h[1]));
    return Array.isArray(l) && p ? l.filter((x) => typeof x?.u === "string" && path(x.u) === p && (x.pin === undefined || /^[\da-f]{64}$/.test(x.pin))).slice(0, 6).map(({ u, pin }) => (pin ? { u, pin } : { u })) : [];
  } catch { return []; }
}
/** Everything worth trying, the address that answered last first. */
export function ways(sub, vpn) {
  const l = [], seen = new Set(), add = (x) => { const k = x.u + (x.vpn ? "|v" : ""); if (x.u && !seen.has(k)) { seen.add(k); l.push(x); } };
  const homes = sub.homes || [], pin = (u) => homes.find((h) => h.u === u) || { u };
  for (const u of [sub.last, sub.url]) if (u) add(pin(u)); homes.forEach(add);
  if (vpn) { const p = path(sub.url); if (p) add({ u: INSIDE + p, vpn: true }); for (const x of [pin(sub.url), ...homes]) add({ ...x, vpn: true }); }
  return l;
}
/** Starts with the first and adds the next one whenever the ones before fail or stay silent for a while. The first good answer wins. */
export function seek(list, ask, pause = 3500) {
  return new Promise((ok, no) => {
    let i = 0, open = 0, done = false, timer, first;
    const next = () => {
      clearTimeout(timer); if (done) return; if (i >= list.length) { if (!open) no(first || new Error("none")); return; }
      const w = list[i++]; open++; timer = setTimeout(next, pause);
      ask(w).then((r) => { if (!done) { done = true; clearTimeout(timer); ok([r, w]); } }, (e) => { first ||= e; open--; next(); });
    };
    next();
  });
}
/** What to remember after an answer. */
export function adopt(sub, way, headers) {
  const homes = readHomes(headers, sub.url), keep = homes.length ? homes : sub.homes || [];
  return { url: homes[0]?.u || sub.url, homes: keep, last: way.u.startsWith(INSIDE) ? "" : way.u };
}
