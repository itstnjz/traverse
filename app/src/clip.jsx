// The app on an iPhone's Home Screen. Apple allows VPN apps only from paid accounts, so this is the same app as on Android,
// Windows and Mac, opened full screen from its own icon, and the iPhone's own IKEv2 client carries the traffic. This file is
// its native side: it starts and ends that VPN and asks the panel (home.go) what is going on.
import { h, render } from "preact";
import { Install } from "./clip-install.jsx";
const D = globalThis.D, BASE = location.pathname.replace(/\/home\/.*$/, ""), q = new URLSearchParams(location.search), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const keep = { get(k) { try { return JSON.parse(localStorage.getItem("tv-" + k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem("tv-" + k, JSON.stringify(v)); } catch { /* private window */ } } };
const alone = navigator.standalone || matchMedia("(display-mode: standalone)").matches || q.has("app");
const timed = async (u, ms, o) => { const c = new AbortController(), i = setTimeout(() => c.abort(), ms); try { return await fetch(u, { cache: "no-store", ...o, signal: c.signal }); } finally { clearTimeout(i); } };

let S = D.now, seen = "", asked = 0, run = 0; const pace = []; if (!S.on && S.ip) keep.set("own", S.ip);
const own = () => encodeURIComponent(keep.get("own") || "");
/** The address other sites see, and how long they take to answer. */
async function trace() { const t = performance.now(), r = await timed("https://www.cloudflare.com/cdn-cgi/trace", 3000), s = await r.text(); pace.push(performance.now() - t); if (pace.length > 6) pace.shift(); seen = /^ip=(\S+)/m.exec(s)?.[1] || ""; return s; }
/** Whether this phone comes through one of the servers, from the panel. Throws when the panel can't be reached. */
async function look() {
  const n = ++asked; await trace().catch(() => { seen = ""; });
  const r = await timed(`${BASE}/state?exit=${encodeURIComponent(seen)}&ip=${own()}`, 4000); if (!r.ok) throw new Error("state"); const s = await r.json();
  if (n === asked) { S = s; if (!S.on) keep.set("own", S.ip); } return s;
}
const server = (s) => (s.on ? { host: s.addr, country: s.cc || "??", city: s.city, since: Date.now() - (s.secs || 0) * 1000 } : null);
// Opening an address that exists only inside the VPN makes iOS start it. A new name each time, so no old answer is reused.
const knock = () => fetch(`https://c${Date.now().toString(36)}.${D.trigger}/`, { mode: "no-cors", cache: "no-store" }).catch(() => {}), shortcut = () => { location.href = "shortcuts://run-shortcut?name=Traverse"; };
async function until(want, secs, each) { const mine = ++run; for (let i = 0, end = Date.now() + secs * 1000; Date.now() < end; i++) { each?.(i); await sleep(700); if (mine !== run) throw new Error("replaced"); const s = await look().catch(() => null); if (mine !== run) throw new Error("replaced"); if (s && s.on === want) return s; } return null; }

globalThis.traverse = {
  platform: "clip", clip: { safari: () => { location.href = BASE; }, server: D.server, shortcut: () => !!keep.get("sc"), setShortcut: (v) => keep.set("sc", v), makeShortcut: () => { location.href = "shortcuts://create-shortcut"; }, now: async () => server(await look()), dead: () => (S.can ? "" : S.status) },
  theme() {}, // the page's own color is behind the clock
  fetchText: async (u) => { if (!u.startsWith(location.origin + BASE)) throw new Error("elsewhere"); const r = await timed(BASE + "/home/sub", 9000); if (!r.ok) return { status: r.status, body: "", headers: {} }; const s = await r.json(); return { status: 200, body: s.body, headers: s.headers }; },
  ping: async (l) => l.map(() => 0), ports: async () => [0, 0], start: async () => {}, stop: async () => {}, testRoute: async () => {}, myIp: trace,
  status: async () => { const s = server(S.on ? S : await look().catch(() => S)); return s ? { running: true, native: s, since: s.since } : { running: false }; },
  // The page is asked for these a little less often than an app would be, since every answer comes from the server.
  metrics: async () => { if (!S.on || !S.secs) throw new Error("unknown"); const l = [...pace].sort((a, b) => a - b); return { stats: { outbound: { "px-0": { uplink: S.up, downlink: S.down } } }, observatory: { "px-0": { alive: true, delay: Math.round(l[0] || 0) } } }; },
  ikev2: {
    speed: true, every: 1000,
    async start() { const s = S.on ? S : await until(true, keep.get("sc") ? 20 : 16, keep.get("sc") ? (i) => i || shortcut() : (i) => i % 5 || knock()); if (!s) throw Object.assign(new Error("The VPN didn't start"), { code: "TICK" }); return server(s); },
    async stop() { run++; if (!S.on) return; if (keep.get("sc")) shortcut(); else await timed(`${BASE}/off?exit=${encodeURIComponent(seen)}&ip=${own()}`, 5000, { method: "POST" }).catch(() => {}); if (!(await until(false, 10))) throw Object.assign(new Error("still"), { code: "STILL" }); },
    status: async () => (await look()).on,
  },
  clipboard: async () => "", onChange() {}, openUrl: (u) => { location.href = u; }, back() {}, exit() {},
};

if (!keep.get("lang")) keep.set("lang", /^(fa|en)$/.test(q.get("l")) ? q.get("l") : navigator.language.startsWith("fa") ? "fa" : "en");
if (alone) {
  import("./engine.js").then(({ parseSubscription }) => { // the plan came with the page, so the app never starts empty
    const s = parseSubscription(D.sub.body, D.sub.headers), url = location.origin + BASE, old = keep.get("sub");
    keep.set("sub", { ...s, servers: s.servers.length || !old ? s.servers : old.servers, url, homes: [], app: 2, at: Date.now() }); if (!keep.get("proto")) keep.set("proto", "IKEv2"); return import("./app.jsx");
  });
} else import("./theme.js").then(() => { document.getElementById("boot")?.remove(); render(<Install d={D} base={BASE} />, document.getElementById("app")); });
if ("serviceWorker" in navigator) navigator.serviceWorker.register(BASE + "/home-sw.js", { scope: BASE + "/home/" }).catch(() => {});
