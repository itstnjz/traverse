// A server that is known by its name has to be found before the VPN takes every lookup of the computer. Afterwards the
// question goes into the VPN, which cannot open until it is answered: connected, but nothing loads for a long while.
const dns = require("node:dns").promises, N = require("node:net");
const known = new Map(), isName = (h) => typeof h === "string" && h.includes(".") && !N.isIP(h) && !/\.(accline|onion)$/i.test(h);
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);
/** The address of a name. While another connection is up or everything is blocked, what was found before is good enough. */
async function find(name, lookup, ms, now = Date.now()) {
  const k = known.get(name); if (k && now - k.at < 18e5) return k.ip;
  try { const ip = (await within(lookup(name, { family: 4 }), ms)).address; if (N.isIP(ip) && !/^(0|10|127)\./.test(ip)) { known.set(name, { ip, at: now }); return ip; } } catch {}
  return k?.ip || "";
}
/** Puts addresses in the place of names, in a configuration and in what the small program is told. What cannot be found stays a name. */
exports.pin = async (cfg, side = [], { lookup = dns.lookup, ms = 3000 } = {}) => {
  const spots = [];
  for (const o of cfg.outbounds || []) {
    const ss = o.streamSettings || {}; if (/^in-/.test(ss.sockopt?.dialerProxy || "")) continue; // found by the server before it, not by this computer
    // Without a name anywhere else, the address is what the server is told as the website's name.
    if (ss.network === "xhttp" && !ss.xhttpSettings?.host && !ss.tlsSettings?.serverName && !ss.realitySettings?.serverName) continue;
    const s = o.settings || {};
    for (const x of [...(s.vnext || []), ...(s.servers || []), ...(o.protocol === "hysteria" ? [s] : [])]) if (isName(x.address)) spots.push([x.address, (ip) => (x.address = ip)]);
    for (const p of s.peers || []) { const m = /^(.+):(\d+)$/.exec(p.endpoint || ""); if (m && isName(m[1])) spots.push([m[1], (ip) => (p.endpoint = ip + ":" + m[2])]); }
  }
  for (const s of side) if (isName(s.host)) spots.push([s.host, (ip) => { if (!s.sni && s.kind !== "mieru") s.sni = s.host; s.host = ip; }]);
  const at = new Map(await Promise.all([...new Set(spots.map((x) => x[0]))].map(async (n) => [n, await find(n, lookup, ms)])));
  for (const [n, put] of spots) if (at.get(n)) put(at.get(n));
  return at;
};
exports.known = known;
