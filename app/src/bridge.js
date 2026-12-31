// One interface to the native side of each app.
import { registerPlugin, Capacitor, SystemBars } from "@capacitor/core";
export let bridge;
const E = globalThis.traverse;
// Errors arrive as text only; a code in front of it is taken off again.
const coded = (o) => Object.fromEntries(Object.entries(o).map(([k, f]) => [k, typeof f === "function" ? (...a) => { const r = f(...a); return r?.catch ? r.catch((e) => { const m = String(e.message).match(/^\[\[([A-Z]+)\]\]([\s\S]*)$/); throw m ? Object.assign(new Error(m[2]), { code: m[1] }) : e; }) : r; } : f && typeof f === "object" ? coded(f) : f]));
if (E) bridge = coded(E);
else if (Capacitor.getPlatform() === "android") {
  const P = registerPlugin("Vpn");
  bridge = {
    platform: "android", ...(/ AcclineTV/.test(navigator.userAgent) ? { tv: true, keyboard: () => P.keyboard(), phone: { start: () => P.phoneStart(), stop: () => P.phoneStop(), on: (f) => P.addListener("phone", f) } } : {}), online: async () => (await P.online()).on, theme: (dark, _, page) => { SystemBars.setStyle({ style: dark ? "DARK" : "LIGHT" }).catch(() => {}); P.page({ color: page }).catch(() => {}); }, fetchText: (url, o = {}) => P.fetchText({ url, ...o }), ping: async (l) => JSON.parse((await P.ping({ list: JSON.stringify(l) })).result), ports: async () => (await P.ports()).ports,
    start: (config, title, o = {}) => P.start({ config: JSON.stringify(config), title, appsMode: o.appsMode || "off", apps: JSON.stringify(o.apps || []), ipv6: o.ip === "both", fresh: o.fresh !== false, own: !!o.own }), apps: async () => JSON.parse((await P.apps()).result), vpnSettings: () => P.vpnSettings(),
    ikev2: { start: (s) => P.ikev2Start({ host: s.host, login: s.login, pass: s.pass, ca: s.ca, name: s.name }), stop: () => P.ikev2Stop(), status: async () => (await P.ikev2Status()).connected }, battery: async (ask) => (await P.battery({ ask: !!ask })).ok, openProfile: (name, text) => P.openProfile({ name, text }), stop: () => P.stop(), status: () => P.status(), metrics: async () => JSON.parse((await P.metrics()).result || "{}"),
    clipboard: async () => (await P.clipboard()).text || "", side: true, trips: async (pass, users, host) => JSON.parse((await P.trips({ pass, users: JSON.stringify(users), host })).result), race: async (pass, users) => JSON.parse((await P.race({ pass, users: JSON.stringify(users) })).result), testRoute: (on) => P.testRoute({ on }), onChange: (f) => P.addListener("state", f), openUrl: (url) => P.openUrl({ url }), back: (f) => P.addListener("back", f), exit: () => P.exit(),
    icon: (x) => P.icon({ k: x.k }), note: (c) => P.note({ card: JSON.stringify(c) }), alert: (a) => P.alert(a || {}), onAct: (f) => P.addListener("act", (x) => f(x.a)), myIp: async (vpn) => (await P.myIp({ vpn })).text, geo: { set: (p) => P.geoSet(p), stop: () => P.geoStop(), status: () => P.geoStatus(), settings: () => P.geoSettings() },
    update: { check: async (src, auto) => { const r = await P.updateCheck({ sources: JSON.stringify(src), ...(auto === undefined ? {} : { auto }) }); try { r.support = JSON.parse(r.support); } catch { r.support = null; } return r; }, install: () => P.updateInstall(), on: (f) => P.addListener("update", f) },
  };
} else if (Capacitor.getPlatform() === "ios") {
  const P = registerPlugin("Vpn"); let port = 0;
  bridge = {
    // The free version has no VPN permission: only its own browser uses the connection.
    free: !!globalThis.traverseFree, browse: () => P.browse(), platform: "ios", theme: (dark) => SystemBars.setStyle({ style: dark ? "DARK" : "LIGHT" }).catch(() => {}), fetchText: (url) => P.fetchText({ url }), ping: async (list) => (await P.ping({ list })).result, ports: async () => (await P.ports()).ports,
    start: (config, title) => { port = +config.metrics.listen.split(":")[1]; try { localStorage.setItem("mport", port); } catch {} return P.start({ config: JSON.stringify(config) }); },
    metrics: async () => { if (!port) try { port = +localStorage.getItem("mport"); } catch {} return (await P.metrics({ port })).result; },
    // While the VPN is on, everything on the phone uses it, this app included.
    testRoute: async () => {}, stop: () => P.stop(), status: () => P.status(), clipboard: async () => (await P.clipboard()).text || "", openProfile: (name, text) => P.openProfile({ name, text }), onChange: (f) => P.addListener("state", f), openUrl: (url) => P.openUrl({ url }), back() {}, exit() {},
  };
} else { // plain browser: a preview with invented servers, for design work only
  let on = false, t0 = 0, u = 0, d = 0; const cb = [];
  const names = ["DE 🇩🇪", "DE 🇩🇪", "NL 🇳🇱", "TR 🇹🇷", "US 🇺🇸", "US 🇺🇸", "FI 🇫🇮", "GB 🇬🇧", "AE 🇦🇪", "SG 🇸🇬"], kinds = ["type=tcp&flow=xtls-rprx-vision", "type=xhttp&path=%2Fa"];
  const flux = (h, c, n) => `flux://bbe44117-15ee-4d33-a6ff-31efc106ba0e@${h}:443?v=1&tcp=443,80&udp=443,53&sni=a.com&pbk=K&sid=a&name=x.com&obfs=o&pin=aa&host=${c}.trycloudflare.com&path=/p#${encodeURIComponent("Accountor.ac | " + n + " (12.4/50GB)")}`;
  const sub = btoa([flux("203.0.113.20", "a", "SE 🇸🇪"), flux("203.0.113.21", "b", "DE 🇩🇪"), "ikev2://sara:pw123@203.0.113.21?ca=AAAA&cn=X#" + encodeURIComponent("Accountor.ac | DE 🇩🇪"), "openvpn://sara:pw123@203.0.113.21:1194?proto=udp&file=https%3A%2F%2Fexample.com%2Fs%2Fx%2F1-2.ovpn#" + encodeURIComponent("Accountor.ac | DE 🇩🇪")].concat(names.map((n, i) => `vless://bbe44117-15ee-4d33-a6ff-31efc106ba0e@203.0.113.${i + 10}:443?security=reality&pbk=K&sid=a&sni=a.com&${kinds[i % 2]}#${encodeURIComponent("Accountor.ac | " + n + " (12.4/50GB)")}`)).join("\n"));
  const lag = [48, 61, 55, 39, 148, 171, 72, 83, 66, 190, 41, 44];
  const up = { state: "none", version: "", notes: "", p: 0, error: "", auto: true }, upCb = [], say = (n) => { Object.assign(up, n); upCb.forEach((f) => f({ ...up })); };
  bridge = {
    myIp: async () => { await new Promise((r) => setTimeout(r, 400)); return on ? "ip=203.0.113.21\nloc=DE" : "ip=5.160.139.27\nloc=IR"; },
    geo: globalThis.__desk ? { open: async () => {}, found: async () => true } : { ok: !globalThis.__geo0, set: async () => {}, stop: async () => {}, async status() { return { allowed: this.ok, developer: this.ok, on: false }; }, async settings() { this.ok = true; } },
    update: { on: (f) => upCb.push(f), async check(_, auto) { if (auto !== undefined) up.auto = auto; setTimeout(() => up.state === "none" && say({ state: "ready", version: "2.8.0", notes: { en: "Cities in every country.\nIKEv2 is more reliable.", fa: "شهرهای هر کشور.\nIKEv2 پایدارتر شده است." } }), 700); return { ...up }; }, async install() { say({ state: "installing" }); } },
    ...(globalThis.__tv ? { tv: true, phone: { start: async () => ({ url: "http://192.168.1.24:40213/k7f2qd" }), stop: async () => {}, on() {} } } : {}), ...(globalThis.__desk ? {} : { note: async () => { globalThis.__notes = (globalThis.__notes || 0) + 1; } }), alert: async (a) => { (globalThis.__alerts ||= []).push(a); }, platform: "preview", fetchText: async () => ({ status: 200, body: sub, headers: { date: new Date().toUTCString(), "profile-title": "Accountor.ac (12.4/50GB)", "traverse-places": btoa(JSON.stringify({ p: [["SE", "Stockholm"], ["DE", "Frankfurt"], ["DE", "Berlin"], ["NL", "Amsterdam"], ["TR", "Istanbul"], ["US", "New York"], ["US", "Los Angeles"], ["FI", ""], ["GB", "London"], ["AE", "Dubai"], ["SG", ""], ["DE", "Nuremberg"]], i: [0, 1, 1, 1, 2, 11, 3, 4, 5, 6, 7, 8, 9, 10], o: globalThis.__noOnion ? [] : [0, 1, 6, 10] })), "subscription-userinfo": `upload=0; download=${12.4 * 2 ** 30}; total=${50 * 2 ** 30}; expire=${Math.round(Date.now() / 1000) + 23 * 86400}` } }),
    ping: async (l) => { await new Promise((r) => setTimeout(r, 500)); return l.map((x) => lag[+x.host.split(".")[3] - 10] ?? 90); }, ports: async () => [1, 2],
    start: async () => { await new Promise((r) => setTimeout(r, globalThis.__fast ? 60 : 1900)); on = true; t0 = Date.now(); }, stop: async () => { on = false; u = d = 0; }, status: async () => ({ running: on, since: t0 }),
    metrics: async () => { const k = 0.7 + 0.3 * Math.sin(Date.now() / 1700); u += 1.4e6 * k; d += 8.6e6 * k; return { stats: { outbound: { "px-0": { uplink: u, downlink: d } } }, observatory: { "px-0": { alive: true, delay: 48 }, "px-1": { alive: true, delay: 61 } } }; },
    apps: async () => [{ id: "org.telegram.messenger", name: "Telegram" }, { id: "com.instagram.android", name: "Instagram" }, { id: "ir.mci.ecareapp", name: "Hamrah Aval" }, { id: "com.whatsapp", name: "WhatsApp" }], vpnSettings() {},
    side: true, trips: async (_, l) => l.map((x, i) => ({ ms: 41 + ((i * 17) % 60), jitter: 2, lost: 0 })), race: async () => [], login: async (v) => !!v,
    ikev2: { on: false, async start() { await new Promise((r) => setTimeout(r, 1200)); this.on = true; }, async stop() { this.on = false; }, async status() { return this.on; } }, async openProfile() {},
    clipboard: async () => "https://example.com/s/demo", testRoute: async () => {}, onChange: (f) => cb.push(f), openUrl: (x) => open(x), back() {}, exit() {},
  };
}
