// Flux: finds a way through and keeps to the quickest one.
//
// A server has several doors: TCP ports, UDP ports, Cloudflare, or a bridge inside the country. An open port
// proves little, because filters often accept a connection and then drop it. So doors are only sorted by how
// fast they open, and Xray then sends a real request through the best of them. The first to answer wins.

// Cloudflare's published address ranges. A tunnel's name can be reached through any of them, on these ports.
const CF = ["104.16.0.0/13", "104.24.0.0/14", "172.64.0.0/13", "162.159.0.0/16", "188.114.96.0/20", "141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "198.41.128.0/17", "173.245.48.0/20"];
const CF_PORTS = [443, 8443, 2053, 2083, 2087, 2096];

export function edgeAddresses(n, rnd = Math.random) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const [ip, bits] = CF[i % CF.length].split("/"), base = ip.split(".").reduce((a, b) => a * 256 + +b, 0), a = base + 1 + Math.floor(rnd() * (2 ** (32 - bits) - 2));
    out.push({ host: [24, 16, 8, 0].map((s) => Math.floor(a / 2 ** s) % 256).join("."), port: CF_PORTS[Math.floor(i / CF.length) % CF_PORTS.length] });
  }
  return out;
}

export const keyOf = (d) => `${d.udp ? "u" : "t"}/${d.host}/${d.port}/${d.via || ""}`;

/** Points a door's outbound at another address without touching its keys or names. */
function moved(d, host, port) {
  const out = structuredClone(d.out), n = out.settings.vnext?.[0]; n.address = host; n.port = port;
  return { ...d, host, port, out };
}

/** Every door of the chosen servers, with extra Cloudflare entrances to search. */
export function doorsOf(servers, { edges = 0, rnd } = {}) {
  const l = [];
  servers.forEach((s, group) => {
    const base = { country: s.country, city: s.city, kind: s.kind, group, bridge: !!s.bridge, srv: s.host };
    if (!s.doors) return l.push({ ...s, ...base, route: s.udp ? "udp" : "tcp" });
    for (const d of s.doors) {
      l.push({ ...base, ...d });
      if (d.route === "cdn" && !d.own && edges) for (const e of edgeAddresses(edges, rnd)) l.push({ ...base, ...moved(d, e.host, e.port), found: true });
    }
  });
  const seen = new Set();
  return l.filter((d) => { const k = keyOf(d); return !seen.has(k) && seen.add(k); });
}

/** For games: the nearest places first, and of each the ways that carry UDP as UDP before those that wrap it, never through a CDN. */
export function gameDoors(servers, pings = {}, max = 16) {
  const at = (d) => pings[d.country + "/" + d.city] ?? pings[d.country] ?? 0, per = new Map(), out = [], seen = new Set(), all = doorsOf(servers).filter((d) => d.route !== "cdn");
  for (const d of all.sort((a, b) => (at(a) > 0 ? at(a) : 9e5) - (at(b) > 0 ? at(b) : 9e5) || (a.udp ? 0 : 1) - (b.udp ? 0 : 1))) {
    const place = d.country + "/" + (d.city || "") + "/" + d.host, k = place + "/" + d.kind + "/" + d.route, n = per.get(place) || 0; if (seen.has(k) || n > 4) continue;
    seen.add(k); per.set(place, n + 1); out.push(d); if (out.length === max) break;
  }
  return out;
}
/** Which measured way feels best in a game: a short round trip that also stays the same. */
export const feel = (x) => (x && x.ms > 0 ? x.ms + x.jitter + x.lost * 60 : Infinity);

/** Takes turns between servers and kinds of route, so one blocked server or protocol cannot fill a whole try. */
export function mix(doors, max) {
  const q = new Map(), out = [];
  for (const d of doors) { const k = d.group + "/" + d.route; q.has(k) || q.set(k, []); q.get(k).push(d); }
  const rows = [...q.values()];
  while (out.length < max && rows.some((r) => r.length)) for (const r of rows) if (r.length && out.length < max) out.push(r.shift());
  return out;
}

/**
 * Yields sets of doors to try. The first needs no testing: what worked here lately, then the usual ports.
 * Meanwhile the search runs, and later sets use what it found.
 */
export async function* tries(servers, { ping, memory = {}, pings = {}, rnd, rounds = 3, wide: WIDE = 16, first: ask = null }) {
  const near = [...servers].sort((a, b) => (pings[a.country] > 0 ? pings[a.country] : 9e5) - (pings[b.country] > 0 ? pings[b.country] : 9e5));
  const used = new Set(), take = (l) => { l.forEach((d) => used.add(keyOf(d))); return l; };
  const plain = doorsOf(near), known = plain.concat(remembered(near, memory)).filter((d) => memory[keyOf(d)]).sort((a, b) => memory[keyOf(b)] - memory[keyOf(a)]);
  const search = async (edges) => {
    const l = doorsOf(near.slice(0, 8), { edges, rnd }).filter((d) => !used.has(keyOf(d))), tcp = l.filter((d) => !d.udp).slice(0, 160), udp = l.filter((d) => d.udp);
    let ms = []; try { ms = await ping(tcp.map(({ host, port }) => ({ host, port, quick: true }))); } catch {}
    return [...tcp.map((d, i) => ({ d, ms: ms[i] || -1 })).filter((x) => x.ms > 0).sort((a, b) => a.ms - b.ms).map((x) => x.d), ...udp];
  };
  const first = ask?.length ? ask : [...new Map([...known.slice(0, 6), ...mix(plain, WIDE)].map((d) => [keyOf(d), d])).values()].slice(0, WIDE);
  take(first); let next = search(24); next.catch(() => {});
  yield first;
  for (let i = 1; i < rounds; i++) {
    const l = take(mix(await next, WIDE)); next = search(36); next.catch(() => {});
    if (l.length) yield l;
  }
}
/**
 * What to go through until something answers: the usual ways, then, when a network closes all of them, the ones that are
 * otherwise used only when chosen, and at last the usual ones with their greeting cut into pieces, which hides the name in it
 * from filters. What helped here last time comes first for a few hours.
 */
export function plans(usual, asked, { fragment, last, now = Date.now() } = {}) {
  const l = usual.map((s, i) => ({ k: "usual" + i, s }));
  if (asked.length) l.push({ k: "asked", s: asked, rounds: 1, wide: 8 });
  if (!fragment) l.push({ k: "cut", s: usual[0], rounds: 2, more: { fragment: "all" } });
  const first = last && now - last.at < 216e5 && l.findIndex((x) => x.k === last.k);
  if (first > 0) l.unshift(...l.splice(first, 1));
  return l;
}
/** Rebuilds Cloudflare entrances that worked before; they are not part of the subscription. */
function remembered(servers, memory) {
  const l = [];
  servers.forEach((s, group) => s.doors?.filter((d) => d.route === "cdn" && !d.own).forEach((d) => { for (const k in memory) { const [p, host, port, via] = k.split("/"); if (p === "t" && via && via === d.via && host !== d.host) l.push({ country: s.country, city: s.city, kind: s.kind, group, bridge: !!s.bridge, srv: s.host, ...moved(d, host, +port), found: true }); } }));
  return l;
}
/** The name of a way: a door, or with a way in of its own both of them. */
export const wayOf = (d) => (d.through ? keyOf(d.through) + ">" : "") + keyOf(d);
const FRESH = 3 * 864e5;
/** Finds doors again by their names, in the same order. Entrances to Cloudflare that were found by searching count too. */
export function named(servers, keys) {
  const m = new Map([...doorsOf(servers), ...remembered(servers, Object.fromEntries(keys.map((k) => [k, 1])))].map((d) => [keyOf(d), d]));
  return keys.map((k) => m.get(k)).filter(Boolean);
}
/** The ways that carried this place last time, so that nothing has to be searched. Null when they are old or gone. */
export function recall(servers, win, now = Date.now()) {
  if (!win?.m?.length || !(now - win.at < FRESH)) return null;
  const main = named(servers, win.m); return main.length ? { main, backup: named(servers, win.b || []) } : null;
}
/** Notes them down. Kept for the places used last. */
export const noteWin = (all, key, main, backup, more = {}, now = Date.now()) => Object.fromEntries([[key, { m: main.map(wayOf), b: backup.map(wayOf), at: now, ...more }], ...Object.entries(all || {}).filter(([k]) => k !== key).sort((a, b) => b[1].at - a[1].at)].slice(0, 30));

// The same ping can hide very different speeds: Cloudflare adds a hop, and UDP is often slowed in Iran.
// Direct REALITY is what other clients use, so it wins unless it is much slower to answer.
// Shadowsocks without a disguise answers soonest, but it is also what filters recognise first, so it has to be clearly quicker.
const WEIGHT = { tcp: 1, udp: 1.6, cdn: 2.3 }, plain = (d) => d.out?.protocol === "shadowsocks" && !["tls", "reality"].includes(d.out.streamSettings?.security);
export const weight = (d) => (WEIGHT[d.route] || 1) * (plain(d) ? 1.7 : 1);
/**
 * Narrows a working set to the doors that should carry traffic: the best kind of route on one server
 * (a few ports of it, so a blocked port is left at once), plus one other kind as a backup.
 */
export function settle(doors, delays) {
  const ok = doors.map((d, i) => ({ d, s: delays[i] > 0 ? delays[i] * weight(d) : 0 })).filter((x) => x.s > 0).sort((a, b) => a.s - b.s);
  if (!ok.length) return { main: doors, backup: [] };
  const top = ok[0].d, main = ok.filter((x) => x.d.group === top.group && x.d.route === top.route && x.s < ok[0].s * 1.6).slice(0, 4).map((x) => x.d);
  const other = ok.find((x) => x.d.route !== top.route || x.d.group !== top.group);
  return { main, backup: other ? [other.d] : [] };
}

/** The best door of each kind of route on each server, for measuring: at most four, so it takes seconds. */
export function racers(doors, delays, max = 4) {
  const m = new Map();
  doors.map((d, i) => ({ i, k: d.group + "/" + d.route, s: delays[i] > 0 ? delays[i] * weight(d) : 0 })).filter((x) => x.s).sort((a, b) => a.s - b.s).forEach((x) => m.has(x.k) || m.set(x.k, x));
  return [...m.values()].slice(0, max).map((x) => x.i);
}
/** Remembers doors that carried traffic, newest last, for two weeks. */
export function learn(memory, doors, delays, now = Date.now()) {
  const m = { ...memory }; doors.forEach((d, i) => { if (delays[i] > 0) m[keyOf(d)] = now; else if (delays[i] < 0) delete m[keyOf(d)]; });
  return Object.fromEntries(Object.entries(m).filter(([, t]) => now - t < 12096e5).sort((a, b) => b[1] - a[1]).slice(0, 24));
}
