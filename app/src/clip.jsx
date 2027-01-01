// The app on an iPhone's Home Screen. Apple allows VPN apps only from paid accounts, so this is the same app as on Android,
// Windows and Mac, opened full screen from its own icon, and the iPhone's own IKEv2 client carries the traffic. This file is
// its native side: it starts and ends that VPN and asks the panel (home.go) what is going on.
import "./clip-first.js"; // before anything reads the settings
import { h, render } from "preact";
import { Install } from "./clip-install.jsx";
const D = globalThis.D, BASE = location.pathname.replace(/\/home\/.*$/, ""), q = new URLSearchParams(location.search), dev = /^iphone-[\da-f]{10}$/.test(q.get("d")) ? q.get("d") : "", me = dev ? `d=${dev}&` : "", sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const keep = { get(k) { try { return JSON.parse(localStorage.getItem("tv-" + k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem("tv-" + k, JSON.stringify(v)); } catch { /* private window */ } } };
const alone = navigator.standalone || matchMedia("(display-mode: standalone)").matches || q.has("app");
const timed = async (u, ms, o) => { const c = new AbortController(), i = setTimeout(() => c.abort(), ms); try { return await fetch(u, { cache: "no-store", ...o, signal: c.signal }); } finally { clearTimeout(i); } };

let S = D.now, tried = 0, seen = "", asked = 0, run = 0, known = false; const pace = []; if (S.ip && Date.now() / 1000 - D.at < 20) keep.set("own", keep.get("own") || S.ip); // the page may be a kept copy
const own = () => encodeURIComponent(keep.get("own") || "");
/** The address other sites see, and how long they take to answer. */
async function trace(at = "www") { const t = performance.now(), r = await timed(`https://${at}.cloudflare.com/cdn-cgi/trace`, 3000), s = await r.text(); pace.push(performance.now() - t); if (pace.length > 6) pace.shift(); seen = /^ip=(\S+)/m.exec(s)?.[1] || ""; return s; }
/** Something small that goes through the VPN if it is on, which shows the server that the phone is really there. */
const prod = () => { fetch(`https://p${Date.now().toString(36)}.cloudflare.com/`, { mode: "no-cors", cache: "no-store" }).catch(() => {}); };
/* Without the panel: an expired certificate, a blocked address, or a server that cannot say. The address that websites see tells
   enough, when it is one that the locations come out at. Another name each time, since a connection from before the VPN would
   tell the old address; "off" therefore counts only when two in a row say so. */
const HOSTS = ["www", "speed", "blog", "radar", "developers"]; let turn = 0, offs = 0;
const outs = () => { const l = keep.get("outs") || []; return [...(D.outs || []), ...l.filter((x) => !(D.outs || []).some((y) => y.out === x.out))]; };
const note = (s) => { if (s.on && s.out && s.addr && !outs().some((x) => x.out === s.out)) keep.set("outs", [{ out: s.out, addr: s.addr, cc: s.cc, city: s.city }, ...(keep.get("outs") || [])].slice(0, 40)); };
async function guess() {
  const l = outs(), s = l.length ? await trace(HOSTS[turn++ % HOSTS.length]).catch(() => trace()).catch(() => "") : ""; if (!s || !seen) throw new Error("state");
  const x = l.find((y) => y.out === seen), { on, addr, cc, city, secs, up, down, held, try: _, ...rest } = S;
  if (x) { offs = 0; return { ...rest, ...(on ? { secs, up, down } : {}), ...x, on: true, exit: x.addr, loc: x.cc }; }
  if (++offs < 2 && on) return S; return { ...rest, on: false, out: seen, loc: /^loc=(\S+)/m.exec(s)?.[1] || "" };
}
/** Whether this phone comes through one of the servers, from the panel, or by the address that websites see. */
async function look() {
  const n = ++asked, take = (s) => { if (n === asked) { S = s; known = true; } return s; };
  try { return await ask(n); } catch (e) { if (n !== asked) throw e; return take(await guess()); }
}
async function ask(n, again = 0) {
  const t = trace().catch(() => { seen = ""; }); await (dev ? Promise.race([t, sleep(1200)]) : t);
  if (dev && S.held && !hushed) prod(); // a quiet session: is the phone still there?
  // Seen with the old address? Either the VPN is off, or iOS used a connection from before it. A name that nobody looked up yet goes through the VPN if it is on, and the server notices.
  if (dev && seen && seen === keep.get("own")) { prod(); await sleep(300); } // it also passes through the VPN, which shows the server that the phone is really there
  const r = await timed(`${BASE}/state?${me}exit=${encodeURIComponent(seen)}&ip=${own()}`, 4000); if (!r.ok) throw new Error("state"); const s = await r.json(); if (s.unsure) throw new Error("state"); offs = 0;
  // There is a session, but nothing came through it just now: a phone that was asleep needs a moment. It is asked for something before the answer counts.
  if (dev && s.held && !hushed && again < 2 && n === asked) { prod(); await sleep(again ? 900 : 350); return ask(n, again + 1); }
  if (s.try) tried = Date.now(); if (n === asked) { S = s; known = true; note(s); if (!S.on) keep.set("own", S.ip); } return s;
}
/** The address other sites see. iOS goes on using connections that were open before the VPN, so a site can still answer with
 *  the old one for minutes. The server knows for certain where the traffic comes out. */
async function address() {
  const s = await look().catch(() => null); if (!s?.out) return trace();
  let loc = s.loc; if (!loc && !s.on) loc = /^loc=(\S+)/m.exec(await trace().catch(() => ""))?.[1] || ""; return `ip=${s.out}\nloc=${loc}\n`;
}
const server = (s) => (s.on ? { host: s.addr, country: s.cc || "??", city: s.city, since: Date.now() - (s.secs || 0) * 1000 } : null);
/** The server sends this phone's traffic out through another location. The VPN itself stays as it is. */
async function go(to) { if (!to || (known && S.exit === to)) return; const r = await timed(`${BASE}/go?${me}to=${encodeURIComponent(to)}`, 12000, { method: "POST" }).catch(() => null); if (!r?.ok) throw new Error("The location could not be changed. Check your internet and try again."); S = { ...S, exit: to }; }
// Opening an address that exists only inside the VPN makes iOS start it. A new name each time, so no old answer is reused.
const log = { knocks: [], asked: 0, heard: 0, go: "" }, door = () => { const n = ((keep.get("door") || 0) + 1) % 40; keep.set("door", n); return `https://k${n}.${D.trigger}/`; };
/* iOS holds such a request back while it is connecting. As long as one waits, it is still at it, and another one could only make
   it start over. When the search ends, all of them are taken back, or one of them could switch the VPN on much later. */
let waiting = 0, calls = null, hushed = false;
const settle = () => { calls?.abort(); calls = null; waiting = 0; for (const f of document.querySelectorAll(".knock")) f.remove(); };
const knock = () => {
  calls ||= new AbortController(); const mine = calls, t = Date.now(), u = door(); waiting++; fetch(u, { mode: "no-cors", cache: "no-store", signal: mine.signal }).catch(() => {}).then(() => { if (calls !== mine) return; waiting--; log.knocks.push(Date.now() - t); if (log.knocks.length > 6) log.knocks.shift(); });
  // The same as a picture and as a page: iOS opens each of them in another way.
  for (const k of ["img", "iframe"]) { const f = document.createElement(k); f.className = "knock"; f.hidden = true; f.src = door(); document.body.append(f); }
}, shortcut = () => { location.href = "shortcuts://run-shortcut?name=" + (keep.get("sc") === true ? "Traverse" : "AcclineVPN"); };
/** Waits for iOS to start the VPN. Only the server is asked, for it sees the phone arrive, and the next question does not wait for the
 *  answer to the last one: some of them get lost while the phone changes over. */
async function started(secs, each) {
  const mine = ++run, from = Date.now(); let got = null; tried = 0; hushed = false;
  // Longer as long as the phone is seen trying: then Settings says "Connecting" too.
  for (let i = 0; !got && Date.now() - from < (waiting || Date.now() - tried < 4000 ? 50 : secs) * 1000; i++) {
    if (each(i, Date.now() - from) === false) break; if (i) prod();
    log.asked++; timed(`${BASE}/state?${me}exit=&ip=${own()}`, 4000).then((r) => (r.ok ? r.json() : null)).then((x) => { if (x) log.heard++; if (x?.try) { tried = Date.now(); log.tried = true; } if (x?.on && mine === run) got ||= x; }).catch(() => {});
    if (!log.heard && i > 5 && !(i % 4)) guess().then((x) => { if (x.on && mine === run && !log.heard) got ||= x; }).catch(() => {}); // the panel says nothing at all
    for (let k = 0; k < 5 && !got; k++) await sleep(80); if (mine !== run) throw new Error("replaced");
  }
  if (got) { asked++; S = got; known = true; } return got;
}
async function until(want, secs, each) { const mine = ++run; for (let i = 0, end = Date.now() + secs * 1000; Date.now() < end; i++) { each?.(i); await sleep(400); if (mine !== run) throw new Error("replaced"); const s = await look().catch(() => null); if (mine !== run) throw new Error("replaced"); if (s && s.on === want) return s; } return null; }

/* The app updates itself like the others. The page is replaced by a newer one; the profile, with the VPN's own settings, only by
   the person, so the page notices when it no longer fits and shows how. The icon says which profile it came with. */
const profile = q.get("v") || "", UP = { state: "none", version: "", notes: "", p: 0, error: "", auto: keep.get("auto") !== false, profile: false }, told = [], tell = (n) => { Object.assign(UP, n); told.forEach((f) => f({ ...UP })); return { ...UP }; };
const outdated = (now) => !!dev && !!now && (profile ? now !== profile : now.split(".")[0] !== "1"); // icons from before 2.19 do not say it
async function newest(auto) {
  if (auto !== undefined) { keep.set("auto", auto); UP.auto = auto; }
  const r = await timed(`${BASE}/home/ver?${me}`, 8000); if (!r.ok) throw new Error("ver"); const x = await r.json(), page = !!x.v && !!D.v && x.v !== D.v, old = outdated(x.profile) && x.mine !== x.profile; // the icon keeps saying the profile that it was made with, so the server's memory of the last one counts too
  if (page && UP.auto && performance.now() < 12000 && sessionStorage.getItem("tv-re") !== x.v) { sessionStorage.setItem("tv-re", x.v); return renew(); }
  return tell({ state: page || old ? "ready" : "none", version: page ? x.version : __VERSION__, notes: page ? x.notes : "", profile: old && !page });
}
let guide = null, polled = Date.now(); document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - polled > 36e5) { polled = Date.now(); newest().catch(() => {}); } });
async function renew() { for (const k of await caches.keys()) await caches.delete(k); location.reload(); return { ...UP }; }
/* The Home Screen icon has the color that it was installed with; another one comes with the profile, too. */
const color = () => (keep.get("palette") || {}).icon || "sky", worn = /^[a-z]{3,12}$/.test(q.get("c")) ? q.get("c") : "sky";
function wear() { document.querySelector("link[rel=apple-touch-icon]")?.setAttribute("href", "icon.png?c=" + color()); const p = new URLSearchParams(location.search); p.set("c", color()); document.querySelector("link[rel=manifest]")?.setAttribute("href", "manifest.json?" + p); } // for icons added from Safari
const profileLink = () => `${location.origin}${BASE}/acclinevpn.mobileconfig?${me}c=${color()}&l=${keep.get("lang") || "en"}`;
/* Notifications come from the server through Apple, so they arrive while this page is closed. */
const canPush = () => "Notification" in globalThis && "PushManager" in globalThis && "serviceWorker" in navigator && !!D.push && !!dev;
async function push(lang) {
  if (!canPush()) throw Object.assign(new Error("push"), { code: "SETUP" });
  const ok = Notification.permission === "granted" ? "granted" : await Notification.requestPermission(); if (ok !== "granted") throw new Error("Notifications are off for AcclineVPN. Switch them on in the iPhone's Settings, under Notifications.");
  const w = await navigator.serviceWorker.ready, raw = Uint8Array.from(atob(D.push.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (D.push.length % 4)) % 4)), (c) => c.charCodeAt(0));
  const make = () => w.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw }), s = await make().catch(async () => { await (await w.pushManager.getSubscription())?.unsubscribe(); return make(); }), j = s.toJSON();
  const r = await timed(`${BASE}/push?${me}`, 25000, { method: "POST", body: JSON.stringify({ endpoint: j.endpoint, key: j.keys.p256dh, auth: j.keys.auth, lang }) }).catch(() => null); if (!r?.ok) throw new Error("Notifications could not be switched on. Try again in a minute.");
}
async function unpush() { const r = await timed(`${BASE}/push?${me}`, 9000, { method: "POST", body: "{}" }).catch(() => null); if (!r?.ok) throw new Error("This setting could not be saved. Check your internet and try again."); try { await (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.unsubscribe(); } catch { /* the server no longer sends any */ } }

globalThis.traverse = {
  icon: async () => wear(), update: { on: (f) => { told.push(f); }, check: (_, auto) => newest(auto), install: async () => { if (UP.profile) guide?.(); else await renew(); } },
  platform: "clip", clip: { old: () => UP.profile, bySafari: () => { location.href = door().replace(/^https:/, "x-safari-https:"); },
    /** What support needs to see why the VPN did not start. Nothing in it is secret. */
    report: () => [`AcclineVPN ${__VERSION__}`, `profile ${profile || "none"}${UP.profile ? " (old)" : ""}`, `iOS ${/OS ([\d_]+)/.exec(navigator.userAgent)?.[1] || "?"} / ${/Version\/([\d.]+)/.exec(navigator.userAgent)?.[1] || "?"}`, `icon ${navigator.standalone ? "yes" : "no"}, name ${dev ? "yes" : "no"}`, `start ${log.knocks.join(",") || "no answer"} ms`, `server ${log.heard}/${log.asked}, place ${log.go || "waiting"}, phone seen ${log.tried ? "yes" : "no"}`, `shortcut ${keep.get("sc") ? "yes" : "no"}`].join("\n"),
    color, worn: dev ? worn : "", wear, canPush, push, unpush, profileLink, onProfile: (f) => { guide = f; }, here: () => `${location.origin}${BASE}/home/?d=${dev}&v=${profile}&c=${color()}`, newProfile: () => { location.href = profileLink().replace(/^https:/, "x-safari-https:"); }, time: async () => ((await look()).time || 0) * 1000, safari: () => { location.href = BASE; }, server: D.server, shortcut: () => !!keep.get("sc"), setShortcut: (v) => keep.set("sc", v && "AcclineVPN"), makeShortcut: () => { location.href = "shortcuts://create-shortcut"; }, now: async () => server(await look()), more: async () => { const r = await timed(`${BASE}/home/more?${me}`, 9000); if (!r.ok) throw new Error("more"); return r.json(); }, tell: async (body) => { const r = await timed(`${BASE}/set?${me}`, 9000, { method: "POST", body }).catch(() => null); if (!r?.ok) throw new Error("This setting could not be saved. Check your internet and try again."); }, dead: () => (S.can || !known ? "" : S.status), direct: !!dev, link: location.origin + BASE },
  theme() {}, // the page's own color is behind the clock
  fetchText: async (u) => { if (!u.startsWith(location.origin + BASE)) throw new Error("elsewhere"); const r = await timed(`${BASE}/home/sub?${me}tz=${-new Date().getTimezoneOffset()}`, 9000); if (!r.ok) return { status: r.status, body: "", headers: {} }; const s = await r.json(); return { status: 200, body: s.body, headers: s.headers }; },
  ping: async (l) => l.map(() => 0), ports: async () => [0, 0], start: async () => {}, stop: async () => {}, testRoute: async () => {}, myIp: address,
  status: async () => { const s = server(await look().catch(() => S)); return s ? { running: true, native: s, since: s.since } : { running: false }; },
  // The page is asked for these a little less often than an app would be, since every answer comes from the server.
  metrics: async () => { if (!S.on || !S.secs) throw new Error("unknown"); const l = [...pace].sort((a, b) => a - b); return { stats: { outbound: { "px-0": { uplink: S.up, downlink: S.down } } }, observatory: { "px-0": { alive: true, delay: Math.round(l[0] || 0) } } }; },
  ikev2: {
    speed: true, every: 1000,
    /* iOS starts the VPN first. The location is told to the server meanwhile, which may be out of reach until the VPN is on, so a
       failure there never stops the VPN from starting: it is told once more as soon as it is on. */
    async start(to, _, round) {
      const place = to?.host, sc = keep.get("sc"), was = S.on ? (dev ? await look().catch(() => null) : S) : null;
      if (was?.on) { if (dev && place && was.exit !== place) { await go(place); return server((await look().catch(() => null)) || S); } return server(was); }
      Object.assign(log, { knocks: [], asked: 0, heard: 0, go: "", tried: false }); const told = dev && place ? go(place).then(() => ((log.go = "yes"), true), () => ((log.go = "no"), false)) : Promise.resolve(true);
      /* iOS starts only the VPN that is ticked in its Settings, and no page can move the tick. Another VPN app takes it for itself.
         Then the server hears nothing from the phone although the internet works, and that is clear within seconds. Apple's own
         Shortcuts app can start any VPN, ticked or not, so with a shortcut it goes on from there. */
      /* A request that iOS holds back means the opposite: it is connecting. */
      let handed = 0; const refused = () => !waiting && log.heard >= 3 && !tried;
      const each = (i, ms) => {
        if (sc && !round && !handed && !tried && (!dev || ms > (refused() ? 5000 : 14000))) { handed = Date.now(); settle(); shortcut(); return; }
        if (handed) return; if (!sc && dev && ms > 9000 && refused()) return false;
        (i % 5 || (waiting && (i % 40 || Date.now() - tried < 4000))) || knock();
      };
      let s = await (dev ? started : until.bind(null, true))(sc ? 45 : 16, each).finally(settle);
      if (!s) throw Object.assign(new Error("The VPN didn't start"), { code: "TICK" });
      if (!(await Promise.race([told, sleep(1500).then(() => null)])) || (dev && place && s.exit !== place)) { known = false; await go(place).catch(() => {}); s = (await look().catch(() => null)) || s; }
      return server(s.on ? s : { ...s, on: true });
    },
    async stop() { run++; settle(); if (known && !S.on) return; await timed(`${BASE}/off?${me}exit=${encodeURIComponent(seen)}&ip=${own()}`, 5000, { method: "POST" }).catch(() => {}); if (!(await until(false, 16))) throw Object.assign(new Error("still"), { code: "STILL" }); },
    status: async () => (await look()).on,
    /** Whether the iPhone is just connecting, as far as the server can see. */
    trying: () => !S.on && !!S.try,
    /* Cancelled while it was still connecting. iOS cannot be told to stop, so the server ends the VPN if it comes up after all.
       A little longer than iOS needs, unless somebody presses the button again. */
    async quiet() {
      const mine = ++run; settle(); hushed = true; const off = () => timed(`${BASE}/off?${me}exit=&ip=${own()}`, 5000, { method: "POST" }).catch(() => {});
      if (!dev) return; await off();
      for (let calm = Date.now(), end = calm + 45000; Date.now() < end && Date.now() - calm < 7000 && mine === run; ) { await sleep(900); if (mine !== run) return; const s = await look().catch(() => null); if (mine !== run) return; if (s?.on || s?.held) { await off(); calm = Date.now(); } else if (s?.try) calm = Date.now(); }
      if (mine === run) hushed = false;
    },
  },
  clipboard: async () => "", onChange() {}, openUrl: (u) => { location.href = u; }, back() {}, exit() {},
};

if (alone) {
  import("./engine.js").then(({ parseSubscription }) => { // the plan came with the page, so the app never starts empty
    const s = parseSubscription(D.sub.body, D.sub.headers), url = location.origin + BASE, old = keep.get("sub");
    if (!old || old.url !== url || old.at < D.at * 1000) keep.set("sub", { ...s, servers: s.servers.length || !old ? s.servers : old.servers, url, homes: [], app: 2, at: D.at * 1000 }); if (!keep.get("proto")) keep.set("proto", "IKEv2"); return import("./app.jsx");
  });
} else import("./theme.js").then(() => { document.getElementById("boot")?.remove(); render(<Install d={D} base={BASE} />, document.getElementById("app")); });
if ("serviceWorker" in navigator) navigator.serviceWorker.register(BASE + "/home-sw.js", { scope: BASE + "/home/" }).then(() => navigator.serviceWorker.ready).then((r) => alone && r.active?.postMessage({ keep: location.href })).catch(() => {});
