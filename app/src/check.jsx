// The connection check: whether the internet, the VPN and the plan are fine, in words that say what to do. And a test that
// sends a real request through every protocol, because a port that opens proves little on a filtered network.
import { h, Fragment } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { t, N, country, placeName, size, load } from "./i18n.js";
import { I, Sheet } from "./ui.jsx";
import { bridge } from "./bridge.js";
import { inPlace, buildConfig, readMetrics, DEFAULTS, PROTOCOLS } from "./engine.js";
import { doorsOf } from "./flux.js";
import { readTrace } from "./extras.jsx";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), limit = (p, ms) => Promise.race([Promise.resolve(p).catch(() => null), sleep(ms).then(() => null)]);

/** One entry per question, each {k, s, text}: s is run, ok, warn or bad. `say` is called with the list whenever it changes. */
export async function check({ st, native, sub, proto, own, ping: now }, say) {
  const l = [], on = st === "on", put = (k, s, text) => { const i = l.findIndex((x) => x.k === k), x = { k, s, text }; i < 0 ? l.push(x) : (l[i] = x); say([...l]); };
  put("Internet", "run"); put("VPN", "run"); put("Your address", "run");
  const hosts = [...new Map(sub.servers.flatMap((s) => (s.native ? [] : s.doors ? s.doors.filter((d) => d.route === "tcp").slice(0, 1) : s.udp ? [] : [s])).map((d) => [d.host, { host: d.host, port: d.port, quick: true }])).values()].slice(0, 6);
  // Straight to the internet, and what sites see, at the same time.
  const seen = limit(bridge.myIp?.(on && !native), 9000).then((x) => (x ? readTrace(x) : null)), out = bridge.clip ? seen.then((x) => !!x) : limit(bridge.ping([{ host: "1.1.1.1", port: 443, quick: true }, { host: "8.8.8.8", port: 443, quick: true }, ...hosts]), 5000).then((r) => (r || []).some((x) => x > 0));
  const net = (await out) || !!(await seen); put("Internet", net ? "ok" : "bad", net ? t("Works") : t("This device has no internet. Check Wi-Fi or mobile data."));
  let live = on, ms = 0;
  if (on) { if (native) live = (await limit(bridge.ikev2.status(), 6000)) !== false; else { const m = await limit(bridge.metrics().then(readMetrics), 4000); live = !!m && m.best >= 0; ms = now || m?.delays[m.best] || 0; } }
  put("VPN", live ? "ok" : "bad", live ? t("On") + (proto ? t(", ") + proto : "") + (ms > 0 ? t(", ") + N(ms) + " ms" : "") : on ? t("It is on, but no server answers. AcclineVPN is looking for another route.") : t("Off. Press the power button to connect."));
  const ip = await seen, real = own?.ip && ip?.ip === own.ip;
  put("Your address", !on || !ip || real ? "bad" : "ok", !ip ? t("No website answered.") : on && !real ? t("Hidden. Websites see {0}.", "\u2068" + ip.ip + (ip.c ? " (" + country(ip.c) + ")" : "") + "\u2069") : t("Websites see your real address, {0}.", "\u2068" + ip.ip + "\u2069"));
  if (on) {
    put("Websites", "run"); const t0 = performance.now(), r = bridge.clip ? ip : await limit(bridge.fetchText("https://www.gstatic.com/generate_204", { vpn: !native }), 9000), took = Math.round(performance.now() - t0);
    put("Websites", r ? (took > 3000 ? "warn" : "ok") : "bad", !r ? t("Nothing opens through the VPN. Choose another location or protocol.") : took > 3000 ? t("They open, but slowly. Try another location.") : t("They open quickly"));
  }
  // The panel's clock and plan.
  if (sub.url) {
    put("Clock", "run"); put("Your plan", "run");
    let now = 0; if (bridge.clip) now = (await limit(bridge.clip.time(), 6000)) || 0; else { const r = await limit(bridge.fetchText(sub.last || sub.url, { vpn: on && !native, pin: sub.homes?.find((x) => x.u === (sub.last || sub.url))?.pin || "" }), 12000), d = r?.headers && (r.headers.date || r.headers.Date); now = d ? Date.parse(d) : 0; }
    const off = now ? (Date.now() - now) / 1000 : 0, much = Math.abs(off) > 25;
    put("Clock", !now ? "warn" : much ? "bad" : "ok", !now ? t("Your provider did not answer, so it could not be compared.") : much ? t("This device's clock is {0} off. Shadowsocks and VMess then refuse to connect. Switch on automatic date and time in its settings.", Math.abs(off) > 90 ? t("{0} min", N(Math.round(Math.abs(off) / 60))) : t("{0} s", N(Math.round(Math.abs(off))))) : t("Right"));
    const left = sub.expire ? sub.expire * 1000 - Date.now() : 1, data = sub.total ? sub.total - sub.used : 1, bad = left <= 0 || data <= 0;
    put("Your plan", bad ? "bad" : left < 2592e5 && sub.expire ? "warn" : "ok", left <= 0 ? t("Your plan has ended") : data <= 0 ? t("Your data is used up") : [sub.total ? t("{0} left", size(data)) : t("No data limit"), sub.expire ? t("{0} days left", N(Math.ceil(left / 864e5))) : t("No end date")].join(t(", ")));
  }
  return l;
}

/** Loads one or two doors of every protocol of a place at once and lets Xray send a request through each. Returns {kind: ms or -1}. */
export async function everyProtocol(all, at, say, wait = 14000) {
  const kinds = new Map(); for (const s of inPlace(all, at).filter((x) => !x.native)) { const l = kinds.get(s.kind) || kinds.set(s.kind, []).get(s.kind); l.push(s); }
  const doors = [...kinds].flatMap(([k, l]) => { const d = doorsOf(l), a = d.filter((x) => x.route === "tcp"), b = d.filter((x) => x.route === "udp"), c = d.filter((x) => x.route === "cdn"); return (k === "Flux" ? [a[0], b[0], c[0]] : [...a, ...b, ...c].slice(0, 3)).filter(Boolean).map((x) => ({ ...x, kind: k })); }).slice(0, 24);
  const r = Object.fromEntries([...kinds.keys()].map((k) => [k, 0])); say({ ...r }); if (!doors.length) return r;
  const o = { ...DEFAULTS, ads: false, bypass: false, sysProxy: false, whole: false, kill: false }, end = Date.now() + wait;
  try {
    await bridge.start(buildConfig(doors, { ...o, platform: bridge.platform, free: bridge.free, ports: await bridge.ports(0), geo: false }), t("Connection check"), { ...o, dnsIp: "1.1.1.1", fresh: true });
    while (Date.now() < end) {
      await sleep(400); const m = await bridge.metrics().then(readMetrics).catch(() => null); if (!m) continue;
      doors.forEach((d, i) => { const v = m.delays[i]; if (v > 0 && !(r[d.kind] > 0 && r[d.kind] <= v)) r[d.kind] = v; }); say({ ...r });
      if (Object.values(r).every((v) => v > 0)) break;
    }
  } finally { await bridge.stop().catch(() => {}); }
  for (const k in r) if (!r[k]) r[k] = -1; say({ ...r }); return r;
}

const SIGN = { ok: "check", bad: "x", warn: "alert", run: "refresh" };
export function CheckSheet({ open, close, ctx, all, at, pause, toast }) {
  const [l, setL] = useState([]), [busy, setB] = useState(false), [k, setK] = useState(null), [testing, setT] = useState(false), n = useRef(0), was = useRef(false), on = busy || !l.length ? ctx.st === "on" : was.current; // the verdict stays while the test below moves the VPN
  const go = async () => { const id = ++n.current; was.current = ctx.st === "on"; setB(true); setL([]); await check(ctx, (x) => n.current === id && setL(x)).catch(() => {}); if (n.current === id) setB(false); };
  useEffect(() => { if (open) go(); else { n.current++; setB(false); } }, [open]);
  const every = async () => { setT(true); setK({}); try { await pause(() => everyProtocol(all, at, setK)); } catch (e) { setK(null); if (e.code !== "DENIED") toast(t(e.message), 1); } setT(false); };
  const bad = l.find((x) => x.s === "bad" && x.k !== "VPN") || l.find((x) => x.s === "bad"), done = !busy && l.length > 0, fine = done && !bad;
  const kinds = k ? Object.entries(k).sort((a, b) => (b[1] > 0) - (a[1] > 0) || a[1] - b[1]) : [], report = () => [`AcclineVPN ${__VERSION__} (${bridge.platform})`, ...l.map((x) => `${{ ok: "+", bad: "-", warn: "!" }[x.s] || "?"} ${x.k}: ${x.text || ""}`), ...kinds.map(([a, b]) => `${b > 0 ? "+" : "-"} ${a}: ${b > 0 ? b + " ms" : "no answer"}`), new Date().toISOString()].join("\n").replace(/[\u2066-\u2069]/g, "");
  const copy = async () => { try { await navigator.clipboard.writeText(report()); toast(t("Copied")); } catch { toast(t("It could not be copied"), 1); } };
  return <Sheet open={open} close={close} title={t("Connection check")} c="tall">
    <div class={"safe" + (!done ? "" : fine ? " on" : " no")} role="status"><I n={!done || fine ? "safe" : "unsafe"} /><span class="grow"><b>{t(!done ? "Checking your connection" : fine ? "Everything works" : on ? "Something needs attention" : "You are not protected")}</b><br /><span class="small">{done && bad ? t(bad.k) + ": " + bad.text : done ? t("You are protected") : t("This takes a few seconds")}</span></span></div>
    <div class="card checks">{l.map((x) => <div class={"ck " + x.s} key={x.k}><I n={SIGN[x.s]} /><span class="grow"><b>{t(x.k)}</b><br /><span class="small">{x.text || t("Checking")}</span></span></div>)}</div>
    {!bridge.clip && all.some((s) => !s.native) && <section class="grp"><h3>{t("Every protocol")}</h3><p class="mute small">{t(on ? "Sends a real request through each one. The VPN stops for a few seconds and then comes back. Location: {0}" : "Sends a real request through each one. Location: {0}", placeName(at))}</p>
      {k && <div class="card checks">{kinds.map(([a, v]) => <div class={"ck " + (v > 0 ? "ok" : v < 0 ? "bad" : "run")} key={a}><I n={v > 0 ? "check" : v < 0 ? "x" : "refresh"} /><b class="grow ltr">{a}</b><span class="small">{v > 0 ? <span class="ltr">{N(v)} ms</span> : v < 0 ? t("Doesn't work on this network") : t("Checking")}</span></div>)}</div>}
      {k && !testing && k.Shadowsocks < 0 && <p class="mute small hint">{t("Shadowsocks: filters recognise it, or its port is closed on the server. Ask your provider for the version inside REALITY or a CDN.")}</p>}
      <button class="btn soft" style="margin-top:12px" disabled={testing || busy} onClick={every}>{t(testing ? "Testing" : k ? "Test them again" : "Test every protocol")}</button></section>}
    <div class="duo" style="margin-top:14px"><button class="btn soft" disabled={!done} onClick={copy}><I n="copy" />{t("Copy report")}</button><button class="btn" disabled={busy || testing} onClick={go}>{t(busy ? "Checking" : "Check again")}</button></div></Sheet>;
}
/** The line on the home screen: green with a tick while protected, red with a cross while not. */
export const Protected = ({ on, net = true, tap }) => <button class={"prot" + (on && net ? " on" : "")} onClick={tap} aria-haspopup="dialog"><I n={!net ? "nonet" : on ? "safe1" : "unsafe1"} /><span>{t(!net ? "You are not connected to the internet" : on ? "You are protected" : "You are not protected")}</span></button>;
