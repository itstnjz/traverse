// Special locations. Their code stands where the code of a country usually does:
//   "2:SE>DE/Berlin"  Double VPN: in through Sweden, out through Berlin
//   "onion:DE"        through Germany and from there through the Tor network
//   "obf:DE"          Germany, only by ways that look like visits to ordinary websites
// The place after the colon may be "auto". The second place of a Double VPN is always a real one.

export const SPECIAL = ["double", "onion", "obf"];
export function modeOf(at) {
  const m = /^(2|onion|obf):(.+)$/.exec(at || ""); if (!m) return { k: "", at: at || "auto" };
  if (m[1] !== "2") return { k: m[1], at: m[2] };
  const [a, b] = m[2].split(">"); return b ? { k: "double", at: a, to: b } : { k: "", at: "auto" };
}
export const codeOf = ({ k, at, to }) => (k === "double" ? `2:${at}>${to}` : k ? k + ":" + at : at);
/** Where the traffic comes out, as an ordinary place. */
export const endOf = (at) => { const m = modeOf(at); return m.to || m.at; };

const plainPlace = (all, at) => { if (at === "auto") return all; const [area, host] = at.split("|"), [c, city] = area.split("/"); return all.filter((s) => (s.country || "??") === c && (!city || s.city === city) && (!host || s.host === host)); };
const tls = (o) => ["tls", "reality"].includes(o?.streamSettings?.security) && o.streamSettings.network !== "hysteria";

/** A way whose every packet looks like a visit to a website: TLS over TCP, directly or through a CDN. */
const looksPlain = (s) => (s.side ? s.kind === "AnyTLS" : !s.udp && tls(s.out));
function obfuscated(s) {
  if (s.native) return null;
  if (!s.doors) return looksPlain(s) ? s : null;
  const doors = s.doors.filter((d) => !d.udp && d.route !== "udp" && tls(d.out)); return doors.length ? { ...s, doors } : null;
}
/** The ways that can stand at the end of a chain: Xray speaks them itself. Those that go straight to the server over TCP come first. */
const endDoors = (s) => (s.native || s.side ? [] : (s.doors || [{ ...s, route: s.udp ? "udp" : "tcp" }]).filter((d) => !d.bridge && !d.side && LAST(d) < 9));
/** How far back in the row a way out stands: through a CDN is a detour, and UDP inside another connection is slow. */
const LAST = (d) => (d.out?.protocol === "wireguard" ? 9 : d.route === "cdn" ? 6 : d.udp || d.route === "udp" || d.out?.protocol === "hysteria" ? 8 : 0);
const hostOf = (s) => s.host;
/** Addresses at which a place lets traffic out. */
const endHosts = (all, at) => new Set(plainPlace(all, at).filter((s) => endDoors(s).length).map(hostOf));

/** Whether two places can be one after the other: they need two different servers. */
export function pairOk(all, a, b) {
  const out = endHosts(all, b); if (!out.size) return false;
  const into = new Set(plainPlace(all, a).filter((s) => !s.native).map(hostOf)); return [...into].some((x) => [...out].some((y) => x !== y));
}
/** The servers that a place code stands for, special or not. For a Double VPN these are the ones to go in through. */
export function serversAt(all, at) {
  const m = modeOf(at), l = plainPlace(all, m.at); if (!m.k) return l;
  if (m.k === "obf") return l.map(obfuscated).filter(Boolean);
  // WireGuard carries only addresses, and Tor's door on the server is known by a name.
  if (m.k === "onion") return l.filter((s) => s.onion && !s.native && s.kind !== "WireGuard");
  const out = endHosts(all, m.to); if (!out.size) return [];
  // With one way out, that server cannot also be the way in. With several, each way in is paired with another server.
  return l.filter((s) => !s.native && [...out].some((h) => h !== s.host));
}
/** The places that have a special kind, as groups of country codes and cities. */
export const placesWith = (all, k) => all.filter((s) => (k === "obf" ? obfuscated(s) : k === "onion" ? s.onion && !s.native && s.kind !== "WireGuard" : !s.native));

const ORDER = ["Flux", "REALITY", "XHTTP", "Shadowsocks", "Trojan", "VLESS", "VMess"];
/** The ways out at the second place, the lightest first, taking turns between its servers. */
export function exitsAt(all, at) {
  const by = new Map(); for (const s of plainPlace(all, endOf(at))) for (const d of endDoors(s)) { const i = ORDER.indexOf(s.kind), x = { country: s.country, city: s.city, kind: s.kind, srv: s.host, ...d, r: LAST(d) * 10 + (i < 0 ? 9 : i) }; by.has(s.host) || by.set(s.host, []); by.get(s.host).push(x); }
  const rows = [...by.values()].map((l) => l.sort((a, b) => a.r - b.r)), out = []; while (rows.some((r) => r.length)) for (const r of rows) if (r.length) out.push(r.shift()); return out;
}
/** Some of them, all of one server so that the address people see stays the same, and of as many kinds as there are: what one
 *  network closes, another kind passes. The next turn takes the next server and other ports. */
export function waysOut(ends, turn = 0, n = 4) {
  const hosts = [...new Set(ends.map((d) => d.srv))]; if (!hosts.length) return [];
  const l = ends.filter((d) => d.srv === hosts[turn % hosts.length]), by = new Map(), round = Math.floor(turn / hosts.length), out = [];
  for (const d of l) { const k = d.kind + "/" + d.route; by.has(k) || by.set(k, []); by.get(k).push(d); }
  const rows = [...by.values()].map((r) => r.map((_, i) => r[(i + round) % r.length])); while (out.length < n && rows.some((r) => r.length)) for (const r of rows) if (r.length && out.length < n) out.push(r.shift());
  return out;
}
/** WireGuard knows one device by one address, so only one of its doors can be open at a time. */
const alone = (l) => { const w = l.findIndex((d) => d.kind === "WireGuard"); return l.filter((d, i) => d.kind !== "WireGuard" || i === w); };
/** Puts a way out behind each way in. Every pair becomes one route that Xray measures from end to end. Each way in and each way
 *  out gets its turn before any of them comes twice, and in the end every possible pair is there. */
export function chain(entries, exits, max = 6) {
  entries = alone(entries); const l = [], E = entries.length, X = exits.length;
  for (let step = 0; step < Math.max(E, X); step++) for (let i = 0; i < Math.max(E, X); i++) {
    const a = entries[i % E], b = exits[(i + step) % X]; if (!a || !b || (a.srv || a.host) === (b.srv || b.host) || l.some((x) => x.a === a && x.b === b)) continue;
    l.push({ a, b }); if (l.length === max) step = i = 1e9;
  }
  return l.map(({ a, b }) => ({ ...b, udp: false, through: a }));
}

/** The name under which a server passes a connection on to its own Tor. */
export const ONION_HOST = "onion.accline";
/** Tor behind each way in. Each login gets its own path through the Tor network, so a new one means a new identity. */
export const onion = (entries, id) => entries.map((a) => ({ ...a, udp: false, through: a, tor: true, out: { protocol: "socks", settings: { servers: [{ address: ONION_HOST, port: 9050, users: [{ user: id, pass: "x" }] }] } } }));
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");

/** The places used lately, newest first. The same one is kept once. */
export const remember = (l, at, now = Date.now()) => [{ at, t: now }, ...(l || []).filter((x) => x.at !== at)].slice(0, 12);
