// Turns a subscription into servers, and servers into an Xray configuration.
import { serversAt, endOf } from "./special.js";
const b64 = (s) => { s = s.trim().replace(/\s/g, "").replace(/-/g, "+").replace(/_/g, "/"); return new TextDecoder().decode(Uint8Array.from(atob(s + "=".repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0))); };
const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

export function countryOf(name) {
  const m = name.match(/[\u{1F1E6}-\u{1F1FF}]{2}/u);
  if (m) return [...m[0]].map((c) => String.fromCharCode(c.codePointAt(0) - 0x1f1a5)).join("");
  return "";
}

function stream(q, host) {
  const net = { tcp: "raw", raw: "raw", ws: "ws", httpupgrade: "httpupgrade", xhttp: "xhttp", splithttp: "xhttp", grpc: "grpc" }[q.type || "tcp"];
  if (!net) return null;
  const s = { network: net, security: q.security || "none" }, sni = q.sni || q.host || host, path = q.path || "/";
  if (net === "ws") s.wsSettings = { path, host: q.host || sni };
  if (net === "httpupgrade") s.httpupgradeSettings = { path, host: q.host || sni };
  if (net === "grpc") s.grpcSettings = { serviceName: q.serviceName || "" };
  if (net === "xhttp") {
    s.xhttpSettings = { path, mode: q.mode || "auto" };
    if (q.host) s.xhttpSettings.host = q.host;
    if (q.extra) try { s.xhttpSettings.extra = JSON.parse(q.extra); } catch {}
  }
  if (s.security === "tls") { s.tlsSettings = { serverName: sni, fingerprint: q.fp || "firefox" }; if (q.alpn) s.tlsSettings.alpn = q.alpn.split(","); if (q.pcs) s.tlsSettings.pinnedPeerCertSha256 = q.pcs; }
  if (s.security === "reality") s.realitySettings = { serverName: sni, fingerprint: q.fp || "firefox", publicKey: q.pbk || "", shortId: q.sid || "", spiderX: q.spx || "/" };
  return s;
}

/** A flux:// link describes every door of one server. */
function parseFlux(u, q, id, name, host) {
  const list = (s) => (s || "").split(",").map(Number).filter((p) => p > 0 && p < 65536), doors = [];
  const vless = (address, port, ss, flow) => ({ protocol: "vless", settings: { vnext: [{ address, port, users: [{ id, encryption: "none", ...(flow ? { flow } : {}) }] }] }, streamSettings: ss });
  for (const port of list(q.tcp)) doors.push({ route: "tcp", host, port, out: vless(host, port, stream({ type: "tcp", security: "reality", sni: q.sni, fp: q.fp, pbk: q.pbk, sid: q.sid }, host), "xtls-rprx-vision") });
  for (const port of list(q.udp)) doors.push({ route: "udp", udp: true, host, port, out: hysteria(host, port, id, q.name, q.pin, q.obfs) });
  if (q.host) for (const a of [q.host, ...(q.edge || "").split(",").filter(Boolean)]) doors.push({ route: "cdn", via: q.host, host: a, port: 443, out: vless(a, 443, stream({ type: "ws", security: "tls", sni: q.host, host: q.host, path: q.path, fp: q.fp, alpn: "http/1.1" }, q.host)) });
  if (q.arvan) doors.push({ route: "cdn", own: "ArvanCloud", via: q.arvan, host: q.arvan, port: 443, out: vless(q.arvan, 443, stream({ type: "ws", security: "tls", sni: q.arvan, host: q.arvan, path: q.path, fp: q.fp, alpn: "http/1.1" }, q.arvan)) });
  return doors.length && id ? { name: name || host, kind: "Flux", host, port: +(u.port || 443), bridge: q.bridge === "1", doors } : null;
}
function hysteria(address, port, auth, sni, pin, obfs) {
  const tls = { serverName: sni || address, alpn: ["h3"] };
  if (pin) tls.pinnedPeerCertSha256 = pin.replace(/:/g, "").toLowerCase();
  const out = { protocol: "hysteria", settings: { version: 2, address, port }, streamSettings: { network: "hysteria", security: "tls", tlsSettings: tls, hysteriaSettings: { version: 2, auth }, finalmask: { quicParams: { congestion: "bbr" } } } };
  if (obfs !== undefined) out.streamSettings.finalmask.udp = [{ type: "salamander", settings: { password: obfs } }];
  return out;
}

/** TUIC, AnyTLS and Mieru run in a small program next to Xray (see ../side). Only an app that has it takes such links. */
let beside = false; export const setSide = (v) => { beside = v; };
const viaSide = (r, side, udp) => ({ ...r, udp, side: { host: r.host, port: r.port, user: "", secret: "", sni: "", pin: "", fp: "", ...side }, out: { protocol: "socks", settings: { servers: [{ address: "127.0.0.1", port: 0, users: [{ user: "a", pass: "" }] }] } } });

/** Returns {name, kind, host, port, udp, country, out} or null when the link is not supported. */
export function parseLink(link) {
  link = link.trim();
  const scheme = link.split("://")[0].toLowerCase();
  let r;
  try {
    if (scheme === "vmess") {
      const j = JSON.parse(b64(link.slice(8))), q = { type: j.net, security: j.tls === "tls" ? "tls" : "none", host: j.host, path: j.path, sni: j.sni, fp: j.fp, alpn: j.alpn };
      const ss = stream(q, j.add);
      if (!ss) return null;
      r = { name: j.ps || j.add, kind: "VMess", host: j.add, port: +j.port, out: { protocol: "vmess", settings: { vnext: [{ address: j.add, port: +j.port, users: [{ id: j.id, security: j.scy || "auto" }] }] }, streamSettings: ss } };
    } else {
      // The browser parser rejects unknown schemes' ports, so read them as https.
      const hash = link.indexOf("#"), name = hash < 0 ? "" : dec(link.slice(hash + 1)), body = hash < 0 ? link : link.slice(0, hash);
      let rest = body.slice(scheme.length + 3);
      if (scheme === "ss" && !rest.includes("@")) rest = b64(rest.split("?")[0]);
      const at = rest.lastIndexOf("@"), user = rest.slice(0, at), u = new URL("https://" + rest.slice(at + 1)), q = Object.fromEntries(u.searchParams);
      const host = u.hostname.replace(/^\[|\]$/g, ""), port = +(u.port || 443), id = dec(user);
      if (at < 0 || !host) return null;
      r = { name: name || host, host, port };
      if (scheme === "flux") { r = parseFlux(u, q, id, name, host); if (!r) return null; }
      // IKEv2 and OpenVPN run in the device's own VPN, not in Xray.
      else if (scheme === "ikev2" || scheme === "openvpn") {
        const [login, pass] = user.split(":").map(dec);
        if (!login || !pass) return null;
        r = scheme === "ikev2" ? { ...r, port: 500, kind: "IKEv2", native: "ikev2", login, pass, ca: q.ca || "", cn: q.cn || "", file: q.file || "" } : { ...r, kind: "OpenVPN " + (q.proto === "tcp" ? "TCP" : "UDP"), native: "openvpn", login, pass, file: q.file || "", proto: q.proto === "tcp" ? "tcp" : "udp" };
      }
      else if (scheme === "vless") {
        const ss = stream(q, host); if (!ss) return null;
        const usr = { id, encryption: q.encryption || "none" }; if (q.flow) usr.flow = q.flow;
        r.kind = q.security === "reality" ? (ss.network === "xhttp" ? "XHTTP" : "REALITY") : "VLESS";
        r.out = { protocol: "vless", settings: { vnext: [{ address: host, port, users: [usr] }] }, streamSettings: ss };
      } else if (scheme === "trojan") {
        const ss = stream({ security: "tls", ...q }, host); if (!ss) return null;
        r.kind = "Trojan"; r.out = { protocol: "trojan", settings: { servers: [{ address: host, port, password: id }] }, streamSettings: ss };
      } else if (scheme === "ss") {
        const up = id.includes(":") ? id : b64(user), i = up.indexOf(":");
        if (q.plugin) return null;
        r.kind = "Shadowsocks"; r.out = { protocol: "shadowsocks", settings: { servers: [{ address: host, port, method: up.slice(0, i), password: up.slice(i + 1) }] } };
        // Inside something that looks like a website, UDP has to go along in the same connection.
        if (q.security === "reality" || q.type === "ws") { const ss = stream(q, host); if (!ss) return null; r.out.streamSettings = ss; r.out.mux = { enabled: true, concurrency: -1, xudpConcurrency: 16, xudpProxyUDP443: "reject" }; }
      } else if (scheme === "hysteria2" || scheme === "hy2") {
        r.kind = "Hysteria2"; r.udp = true;
        r.out = hysteria(host, port, id, q.sni, q.pinSHA256, q.obfs === "salamander" ? q["obfs-password"] || "" : undefined);
      } else if (scheme === "wireguard") {
        if (!q.publickey || !q.address) return null;
        r.kind = "WireGuard"; r.udp = true;
        // Left alone, it asks 1.1.1.1 for names by itself, unencrypted and through the tunnel, and stands still where that gets no answer.
        const way = (at) => ({ protocol: "wireguard", targetStrategy: "UseIPv4", settings: { secretKey: id, address: q.address.split(","), mtu: +q.mtu || 1280, noKernelTun: true, peers: [{ publicKey: q.publickey, endpoint: u.hostname + ":" + at, keepAlive: 25, allowedIPs: ["0.0.0.0/0", "::/0"] }] } });
        r.out = way(port);
        // The second door carries the same thing, made to look like noise: many networks drop WireGuard as soon as they recognise it.
        if (+q.hidden > 0 && q.mask) r.doors = [{ route: "udp", udp: true, host, port: +q.hidden, out: { ...way(+q.hidden), streamSettings: { finalmask: { udp: [{ type: "salamander", settings: { password: q.mask } }] } } } }, { route: "udp", udp: true, host, port, out: r.out }];
      } else if (beside && scheme === "tuic") {
        const [uuid, pass] = user.split(":").map(dec); if (!uuid || !pass) return null;
        r = viaSide({ ...r, kind: "TUIC" }, { kind: "tuic", user: uuid, secret: pass, sni: q.sni || "", pin: q.pin || "" }, true);
      } else if (beside && scheme === "anytls") {
        r = viaSide({ ...r, kind: "AnyTLS" }, { kind: "anytls", secret: id, sni: q.sni || "", pin: q.hpkp || "", fp: q.fp || "" }, false);
      } else if (beside && scheme === "mierus") {
        const [login, pass] = user.split(":").map(dec); if (!login || !pass || !(+q.port > 0) || (q.protocol || "TCP") !== "TCP") return null;
        r = viaSide({ ...r, port: +q.port, kind: "Mieru" }, { kind: "mieru", user: login, secret: pass }, false);
      } else return null;
    }
  } catch { return null; }
  if (!(r.port > 0 && r.port < 65536)) return null;
  r.country = countryOf(r.name);
  return r;
}

export function parseSubscription(text, headers = {}) {
  let t = text.trim();
  if (!/^[a-z0-9]+:\/\//i.test(t)) try { t = b64(t); } catch {}
  const h = {};
  for (const k in headers) h[k.toLowerCase()] = headers[k];
  // The panel says which country and city each line belongs to. Links of other panels carry only a flag in their name.
  let pl = null; try { pl = JSON.parse(b64(h["traverse-places"] || "")); } catch {}
  const servers = t.split(/\r?\n/).map((l, i) => { const s = l.trim() && parseLink(l), at = pl?.p?.[pl.i?.[i]]; if (s && at) { if (/^[A-Z]{2}$/.test(at[0])) s.country = at[0]; if (typeof at[1] === "string" && at[1]) s.city = at[1].slice(0, 40); } if (s && pl?.o?.includes(i)) s.onion = true; return s; }).filter(Boolean);
  let title = h["profile-title"] || "";
  if (title.startsWith("base64:")) try { title = b64(title.slice(7)); } catch {}
  const told = /\bsites\b/.test(h["traverse-notes"] || "");
  const i = Object.fromEntries((h["subscription-userinfo"] || "").split(";").map((x) => x.trim().split("=")).filter((x) => x[1]).map(([k, v]) => [k, +v]));
  return { told, days: h["traverse-days"] || "", servers, title: title.replace(/\s*\([^)]*\)\s*$/, ""), used: (i.upload || 0) + (i.download || 0), total: i.total || 0, expire: i.expire || 0, hours: Math.max(1, +h["profile-update-interval"] || 6) };
}

/** Countries in the order they appear, each with its servers. */
/** Identifies one server in a subscription, even as the traffic in its name changes. */
export const skey = (s) => (s.country || "??") + "|" + s.kind + "|" + s.host + ":" + s.port;

/** Tried when they are chosen, or when a network closes everything else: the others start faster and are enough on most networks. */
const ASKED = ["WireGuard", "TUIC", "AnyTLS", "Mieru"];
export const asked = (l) => l.filter((s) => ASKED.includes(s.kind));
/** Every protocol, in the order they are offered. `core` ones are shown even when a subscription lacks them. */
export const PROTOCOLS = [
  { k: "Flux", d: "Finds an open route by itself. Best choice", core: 1 }, { k: "REALITY", d: "Fast, looks like a normal website", core: 1 }, { k: "Hysteria2", d: "For weak or mobile internet", core: 1 },
  { k: "XHTTP", d: "For networks that cut long connections" }, { k: "Shadowsocks", d: "Light and simple" }, { k: "VLESS", d: "Usually through Cloudflare" }, { k: "Trojan", d: "Usually through Cloudflare" }, { k: "VMess", d: "Usually through Cloudflare" },
  { k: "WireGuard", d: "Fast and light, but easy to recognise" }, { k: "TUIC", d: "Like Hysteria2, light on phones" }, { k: "AnyTLS", d: "Looks like ordinary secure websites" }, { k: "Mieru", d: "Has no pattern that filters could learn" },
  { k: "IKEv2", d: "This device's own VPN", core: 1, vpn: 1 }, { k: "OpenVPN UDP", d: "Opens in the OpenVPN app", core: 1, vpn: 1 }, { k: "OpenVPN TCP", d: "Opens in the OpenVPN app", core: 1, vpn: 1 },
];
/** Servers of a place: "auto", a country ("DE"), a city in it ("DE/Berlin"), or one address in it ("DE|1.2.3.4"). */
export const inPlace = serversAt;
/** The country in which the traffic comes out. */
export const countryIn = (at) => endOf(at).split(/[|/]/)[0];
/** The cities of a list of servers, in the order they appear. */
export const citiesIn = (l) => [...new Set(l.map((s) => s.city).filter(Boolean))];
/** The servers to use for a place and a protocol. A protocol the place does not have counts as automatic. */
export function choice(all, at, proto) {
  const here = inPlace(all, at), plain = here.filter((s) => !ASKED.includes(s.kind)), base = plain.length ? plain : here, l = ASKED.includes(proto) ? here.filter((s) => s.kind === proto) : proto === "auto" ? [] : base.filter((s) => s.kind === proto);
  return l.length ? { list: l, proto } : { list: base, proto: "auto" };
}
/** Saved choices of versions before 2.5 named one server: "DE|IKEv2|1.2.3.4:500". */
export function oldChoice(sel) { const p = String(sel).split("|"); return p.length === 3 ? { sel: p[0], proto: p[1] } : null; }

export function groups(servers) {
  const m = new Map();
  servers.forEach((s) => { const k = s.country || "??"; m.has(k) || m.set(k, []); m.get(k).push(s); });
  return [...m].map(([code, list]) => ({ code, list }));
}

const PROBE = "https://www.gstatic.com/generate_204";
// Xray's check never looks a name up through targetStrategy, so WireGuard would ask 1.1.1.1 over plain UDP and look dead. An address needs no lookup.
// Through Tor every step takes long, and Xray waits five seconds, so the question is asked without a TLS greeting.
const PROBE_TOR = "http://www.gstatic.com/generate_204";
const PROBE_AT = "https://1.1.1.1/cdn-cgi/trace";

/** Name servers people can choose. Remote ones are reached through the VPN; local ones answer for Iranian sites. */
export const DNS = {
  cloudflare: { n: "Cloudflare", ip: "1.1.1.1", doh: "https://1.1.1.1/dns-query" },
  google: { n: "Google", ip: "8.8.8.8", doh: "https://8.8.8.8/dns-query" },
  quad9: { n: "Quad9", ip: "9.9.9.9", doh: "https://9.9.9.9/dns-query" },
  adguard: { n: "AdGuard", ip: "94.140.14.14", doh: "https://94.140.14.14/dns-query", note: "Also blocks ads" },
  cleanbrowsing: { n: "CleanBrowsing", ip: "185.228.168.9", doh: "https://doh.cleanbrowsing.org/doh/security-filter/", note: "Blocks harmful sites" },
};
export const LOCAL_DNS = { isp: { n: "Your internet provider", ip: "localhost" }, shecan: { n: "Shecan", ip: "178.22.122.100" }, electro: { n: "Electro", ip: "78.157.42.100" }, radar: { n: "Radar", ip: "10.202.10.10" }, begzar: { n: "Begzar", ip: "185.55.226.26" } };
export const DEFAULTS = { ads: false, bypass: true, route: "auto", dns: "cloudflare", dnsVia: "doh", dnsCustom: "", local: "isp", localCustom: "", ip: "v4", quic: false, fragment: false, mux: false, lan: false, port: 0, sysProxy: true, appsMode: "off", apps: [],
  // turbo: choose routes by measured speed and use several at once. whole: every program on a computer, not only those that follow the system proxy.
  turbo: true, whole: false, kill: false, sitesVpn: [], sitesDirect: [], auto: false, login: false, again: true,
  // game: "" or a region of GAMES. Then the way with the shortest measured round trip to that region is used, and nothing that adds delay.
  game: "" };
/** Where the servers of online games stand, and an address there that answers a tiny question at once: name, address. */
export const GAMES = { eu: ["Europe", "dynamodb.eu-central-1.amazonaws.com"], me: ["Middle East", "dynamodb.me-central-1.amazonaws.com"], in: ["India", "dynamodb.ap-south-1.amazonaws.com"], as: ["East Asia", "dynamodb.ap-southeast-1.amazonaws.com"], us: ["North America", "dynamodb.us-east-1.amazonaws.com"] };
const ipRe = /^(\d{1,3}\.){3}\d{1,3}$|^[0-9a-f:]+$/i;
/** The address Xray uses for one name server, or "" if what was typed is not usable. */
export function dnsAddress(o) {
  if (o.dns === "custom") {
    const c = (o.dnsCustom || "").trim();
    if (/^https:\/\/[^\s/]+\/\S*$/.test(c)) return c;
    if (!ipRe.test(c)) return "";
    return o.dnsVia === "tcp" ? "tcp://" + c : c;
  }
  const d = DNS[o.dns] || DNS.cloudflare;
  return o.dnsVia === "doh" ? d.doh : o.dnsVia === "tcp" ? "tcp://" + d.ip : d.ip;
}
/** The plain address a computer asks for names; Xray answers it through the chosen server. */
const dnsIp = (o) => { const a = dnsAddress(o).replace("tcp://", ""), d = DNS[o.dns]; return d ? d.ip : ipRe.test(a) ? a : "1.1.1.1"; };
export { dnsIp };
/** "https://www.Example.com/page" -> "example.com", or "" for something that is not a site. */
export function site(x) {
  const h = String(x || "").trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^\*?\./, "").split(/[/?#:]/)[0].replace(/^www\./, "");
  try { const u = new URL("http://" + h).hostname; return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z0-9-]{2,}$/.test(u) && !ipRe.test(u) ? u : ""; } catch { return ""; }
}
const localAddress = (o) => (o.local === "custom" ? (ipRe.test((o.localCustom || "").trim()) ? o.localCustom.trim() : "localhost") : (LOCAL_DNS[o.local] || LOCAL_DNS.isp).ip);

// macOS takes any route that begins at 0.0.0.0 for the default route, whatever its size, and then loses the real one.
// These cover the internet without it: 1.0.0.0/9, 1.128.0.0/9, 2.0.0.0/8 ... 128.0.0.0/2, 192.0.0.0/2.
export const MAC_ROUTES = [...Array(8)].flatMap((_, i) => [`${2 ** i}.0.0.0/${9 - i}`, i ? `${2 ** i + 2 ** (i - 1)}.0.0.0/${9 - i}` : "1.128.0.0/9"]).concat("2000::/4", "3000::/4");

/**
 * All chosen servers are loaded at once. Xray measures them continuously and moves new
 * connections to the quickest one, so a server that slows down or dies is left without reconnecting.
 */
export function buildConfig(servers, opts) {
  const o = { ...DEFAULTS, ...opts }, { platform, ports, backup = [], race, lanes } = o, ios = platform === "ios", geo = o.geo !== false && !ios, android = platform === "android", inApp = ios && o.free, desk = ["win32", "darwin", "linux"].includes(platform), whole = desk && !!o.whole, phone = android || (ios && !inApp), tun = phone || whole;
  // An iPhone gives a VPN about 50 MB of memory, so it goes without the large site lists and the local proxy.
  // A route with a way in of its own (Double VPN, Onion) is a chain: its outbound is opened through that of the way in. Ways in are shared.
  const into = [], behind = (s, x) => { if (!s.through) return x; let i = into.findIndex((y) => y.of === s.through.out); if (i < 0) i = into.push({ of: s.through.out, door: s.through, x: { ...structuredClone(s.through.out), tag: "in-" + into.length } }) - 1; x.streamSettings = { ...x.streamSettings, sockopt: { ...x.streamSettings?.sockopt, dialerProxy: "in-" + i } }; return x; };
  const out = servers.map((s, i) => behind(s, { ...structuredClone(s.out), tag: "px-" + i })), spare = backup.map((s, i) => behind(s, { ...structuredClone(s.out), tag: "bk-" + i })), first = into.map((y) => y.x), tor = servers.some((s) => s.tor);
  // Each server that Xray does not speak to itself gets a door on this device, behind which the small program stands.
  const sides = [], word = () => Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  [...servers.map((s, i) => [s, out[i]]), ...backup.map((s, i) => [s, spare[i]]), ...into.map((y) => [y.door, y.x])].forEach(([s, x]) => {
    if (!s.side || s.through) return; const listen = ports[3 + sides.length], pass = word();
    if (!listen) { x.protocol = "blackhole"; x.settings = {}; return; }
    x.settings.servers[0].port = listen; x.settings.servers[0].users[0].pass = pass; sides.push({ listen, pass, ...s.side });
  });
  const many = out.length > 1 || spare.length > 0, to = o.hold ? { outboundTag: "block" } : many ? { balancerTag: "best" } : { outboundTag: "px-0" }, extra = [];
  for (const x of [...out, ...spare, ...first]) {
    const ss = x.streamSettings; if (ss?.sockopt?.dialerProxy) continue; // already inside another connection
    // Splitting the TLS greeting hides the site name from filters that read it. REALITY and QUIC do not need it.
    if (o.fragment && !o.game && (ss?.security === "tls" || (o.fragment === "all" && ss?.security === "reality")) && ss.network !== "hysteria") ss.sockopt = { ...ss.sockopt, dialerProxy: "frag" };
    // Several requests share one connection: fewer handshakes through Cloudflare. Vision cannot be shared.
    if (o.mux && !o.game && ["ws", "httpupgrade", "grpc"].includes(ss?.network) && ["vless", "vmess", "trojan"].includes(x.protocol)) x.mux = { enabled: true, concurrency: 8, xudpConcurrency: 16, xudpProxyUDP443: "reject" };
  }
  if (o.fragment) extra.push({ tag: "frag", protocol: "freedom", settings: { fragment: { packets: "tlshello", length: "100-200", interval: "10-20" } } });
  const sniffing = { enabled: true, destOverride: ["http", "tls", "quic"], routeOnly: true };
  const inbounds = [{ tag: "local", listen: o.lan && !android && !ios ? "0.0.0.0" : "127.0.0.1", port: ports[0], protocol: "mixed", settings: { auth: "noauth", udp: true }, sniffing }];
  // A large MTU lets the phone hand Xray bigger pieces, which costs far less work per megabyte.
  if (ios && !inApp) inbounds.length = 0;
  if (whole) inbounds.push({ tag: "tun", port: 0, protocol: "tun", sniffing, settings: {
    // Many small routes instead of one default route, each more specific than the kill switch's. IPv6 is taken too, or it would go around the VPN.
    name: platform === "darwin" ? "utun233" : "Traverse", mtu: 9000, gateway: ["172.19.0.1/30", "fdfe:dcba:9876::1/126"], dns: [dnsIp(o)], autoOutboundsInterface: "auto",
    autoSystemRoutingTable: platform === "darwin" ? MAC_ROUTES : ["0.0.0.0/2", "64.0.0.0/2", "128.0.0.0/2", "192.0.0.0/2", "::/2", "4000::/2", "8000::/2", "c000::/2"], ...(platform === "win32" ? { autoSystemWfpBlockLeak: ["dns"] } : {}) } });
  if (phone) inbounds.push({ tag: "tun", port: 0, protocol: "tun", settings: { name: "xray0", mtu: ios ? 1500 : 9000 }, sniffing });
  // Tor carries only TCP, so names are asked for over it as well.
  const ask = dnsAddress(o) || DNS.cloudflare.doh, rules = [], remote = tor && ipRe.test(ask) ? "tcp://" + (ask.includes(":") ? `[${ask}]` : ask) : ask, local = localAddress(o), irDomains = ["regexp:\\.ir$", ...(geo ? ["geosite:category-ir"] : [])];
  // Answer the phone's name lookups from Xray's cache, through the chosen name servers.
  // Measures each route on its own: the user name of a request to this port picks the route.
  if (race?.port) {
    inbounds.push({ tag: "race", listen: "127.0.0.1", port: race.port, protocol: "mixed", settings: { auth: "password", accounts: [...out, ...spare].map((x) => ({ user: x.tag, pass: race.pass })), udp: false } });
    for (const x of [...out, ...spare]) rules.push({ type: "field", inboundTag: ["race"], user: [x.tag], outboundTag: x.tag });
  }
  if (whole && sides.length) rules.push({ type: "field", inboundTag: ["tun"], process: ["acclinevpn-side"], outboundTag: "direct" }); // its own connections must not come back in
  if (tun) rules.push({ type: "field", inboundTag: ["tun"], port: "53", outboundTag: "dns-out" });
  // Browsers that look names up by themselves also get IPv6 addresses. Most servers have none, so such a connection goes on by the
  // website's name, which the server can always open. What has no name is closed, or it would slip past the VPN.
  const six = whole && o.ip !== "both";
  if (six) rules.push({ type: "field", inboundTag: ["tun"], ip: ["::/0"], network: "tcp", outboundTag: "six" });
  if ((ios || whole) && o.ip !== "both") rules.push({ type: "field", ip: ["::/0"], outboundTag: "block" });
  const sites = (l) => (l || []).map(site).filter(Boolean).map((d) => "domain:" + d), sv = sites(o.sitesVpn), sd = sites(o.sitesDirect);
  // A person's own choices come first, sites before apps.
  if (sv.length) rules.push({ type: "field", domain: sv, ...to });
  if (sd.length) rules.push({ type: "field", domain: sd, outboundTag: "direct" });
  if (whole && o.appsMode === "skip" && o.apps.length) rules.push({ type: "field", inboundTag: ["tun", "six"], process: o.apps, outboundTag: "direct" });
  rules.push({ type: "field", ip: ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "127.0.0.0/8", "169.254.0.0/16", "fc00::/7", "fe80::/10"], outboundTag: "direct" });
  if (o.bypass && local !== "localhost") rules.push({ type: "field", ip: [local], port: "53", outboundTag: "direct" });
  if (o.ads && geo) rules.push({ type: "field", domain: ["geosite:category-ads-all"], outboundTag: "block" });
  if (o.bypass) {
    rules.push({ type: "field", domain: irDomains, outboundTag: "direct" });
    if (geo) rules.push({ type: "field", ip: ["geoip:ir"], outboundTag: "direct" });
  }
  // Tor has no way for UDP. What cannot go through it must not go at all.
  if (tor) rules.push({ type: "field", network: "udp", outboundTag: "block" });
  // QUIC inside a TCP route is slow, and Vision refuses it, which leaves some sites hanging. Without it, apps use TCP at once.
  if (o.quic || !servers.some((s) => s.udp)) rules.push({ type: "field", network: "udp", port: "443", outboundTag: "block" });
  if (whole && o.appsMode === "only" && o.apps.length) rules.push({ type: "field", inboundTag: ["tun", "six"], process: o.apps, ...to }, { type: "field", inboundTag: ["tun", "six"], network: "tcp,udp", outboundTag: "direct" });
  rules.push({ type: "field", network: "tcp,udp", ...to });
  const dns = { servers: [remote], queryStrategy: o.ip === "both" ? "UseIP" : o.ip === "prefer4" ? "UseIP" : "UseIPv4", disableFallbackIfMatch: true, tag: "dns" };
  // A name server that is itself known by a name: that one name is asked for at an address, or the question would wait for its own answer.
  const asked = /^https:\/\/([^\s/:]+)/.exec(remote)?.[1]; if (asked && !ipRe.test(asked)) dns.servers.push({ address: DNS.cloudflare.doh, domains: ["full:" + asked], skipFallback: true });
  if (o.bypass) dns.servers.push({ address: local, domains: irDomains, skipFallback: true });
  const c = {
    log: { loglevel: globalThis.__log || "warning", access: "none" }, stats: {}, policy: { system: { statsOutboundUplink: true, statsOutboundDownlink: true, ...(whole ? { statsInboundUplink: true } : {}) } },
    metrics: { tag: "metrics", listen: "127.0.0.1:" + ports[1] }, inbounds, dns,
    outbounds: [...out, ...spare, ...first, { tag: "direct", protocol: "freedom", settings: { domainStrategy: o.ip === "v4" ? "UseIPv4" : o.ip === "prefer4" ? "UseIPv4v6" : "AsIs" } }, { tag: "block", protocol: "blackhole" }, ...extra, ...(tun ? [{ tag: "dns-out", protocol: "dns", settings: { nonIPQuery: "skip" } }] : []), ...(six ? [{ tag: "six", protocol: "loopback", settings: { inboundTag: "six", sniffing: { enabled: true, destOverride: ["http", "tls"] } } }] : [])],
    routing: { domainStrategy: "AsIs", rules },
    // One probe even for a single server, because it also provides the ping on screen.
    observatory: { subjectSelector: ["px-", "bk-"], probeURL: o.probe || (tor ? PROBE_TOR : [...out, ...spare].some((x) => x.protocol === "wireguard") ? PROBE_AT : PROBE), probeInterval: tor ? "10s" : backup.length ? "1m" : "15s", enableConcurrency: true },
  };
  if (tor && tun) {
    // Names that end in .onion exist only inside Tor. Apps that look them up get a stand-in address, which leads back to the name.
    c.fakedns = [{ ipPool: "198.18.0.0/16", poolSize: 4096 }]; dns.servers.push({ address: "fakedns", domains: ["domain:onion"], skipFallback: true });
    for (const i of inbounds) if (i.tag === "tun") i.sniffing = { ...i.sniffing, destOverride: [...i.sniffing.destOverride, "fakedns"] };
  }
  if (sides.length) c.side = sides; // taken out again before Xray sees it
  if (many) c.routing.balancers = [{ tag: "best", selector: ["px-"], strategy: { type: lanes ? "roundRobin" : "leastPing" }, fallbackTag: spare.length ? "bk-0" : "px-0" }];
  return c;
}

/** The same for a search beside the connection: the ways are only asked whether they answer, and nothing on the computer can go through. */
export function scoutConfig(doors, o) {
  const c = buildConfig(doors, { ...o, platform: "linux", whole: false, lan: false, geo: false, ads: false, bypass: false, hold: true, race: null });
  c.inbounds = []; return c;
}

/** Keeps the kind of route a person chose, where a server has it. */
export function preferRoute(servers, route) {
  if (!route || route === "auto") return servers;
  return servers.map((s) => {
    if (!s.doors) return s;
    const d = s.doors.filter((x) => x.route === route);
    return d.length ? { ...s, doors: d } : s;
  });
}

/** Reads totals and the current best server from Xray's metrics. */
export function readMetrics(m) {
  const o = m?.stats?.outbound || {}, ob = m?.observatory || {}, d = {};
  let up = 0, down = 0;
  for (const k in o) if (k.startsWith("px-") || k.startsWith("bk-")) { up += o[k].uplink || 0; down += o[k].downlink || 0; }
  for (const k in ob) { const v = ob[k], tag = v.outbound_tag || k; if (tag.startsWith("px-")) d[+tag.slice(3)] = v.alive ? v.delay || 0 : -1; }
  let best = -1;
  for (const k in d) if (d[k] > 0 && (best < 0 || d[k] < d[best])) best = +k;
  return { up, down, delays: d, best };
}
