import { h, render, Fragment } from "preact";
import { useEffect, useRef, useState, useCallback } from "preact/hooks";
import { bridge } from "./bridge.js";
import { parseSubscription, groups, buildConfig, readMetrics } from "./engine.js";
import { tries, learn, settle } from "./flux.js";
import { startSky } from "./sky.js";
import { mode, setTheme, onTheme } from "./theme.js";
import { t, N, lang, setLang, load, save, country, size, mbps } from "./i18n.js";
import { I, Num, Speed, Tabs, Seg, LangSeg, Sheet, Logo } from "./ui.jsx";
import { Rail, Places } from "./places.jsx";
import { Start } from "./start.jsx";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clock = (s) => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((x) => N(x).padStart(2, N(0))).join(":");
async function fetchSub(url) {
  let r;
  try { r = await bridge.fetchText(url); } catch { throw new Error(t("The link did not answer. Check your internet, or ask for a new link.")); }
  if (r.status !== 200) throw new Error(t("The link did not answer. Check your internet, or ask for a new link."));
  const s = parseSubscription(r.body, r.headers); if (!s.servers.length) throw new Error(t("This link has no usable servers. The subscription may have ended."));
  return { ...s, url, at: Date.now() };
}
const routeName = (d) => (!d ? "" : d.route === "cdn" ? "Cloudflare" : t(d.bridge ? "Bridge, port {0}" : d.route === "udp" ? "UDP, port {0}" : "Direct, port {0}", d.port));

function Home({ cls, st, seek, stat, route, since, err, toggle, shown, children }) {
  const cv = useRef(), pw = useRef(), sky = useRef(), [, tick] = useState(0);
  useEffect(() => { const b = (sky.current = startSky(cv.current)), put = () => { const c = cv.current.getBoundingClientRect(), p = pw.current.getBoundingClientRect(); if (p.width) b.place(p.left - c.left + p.width / 2, p.top - c.top + p.height / 2, pw.current.offsetWidth / 2); }, ro = new ResizeObserver(put); ro.observe(cv.current); ro.observe(pw.current.parentElement); put(); return () => { ro.disconnect(); b.stop(); }; }, []);
  useEffect(() => sky.current.set(st, Math.min(1, Math.log10(1 + stat.down) / 2.4)), [st, stat.down]);
  useEffect(() => { if (st !== "on" || !shown) return; const i = setInterval(() => tick(Date.now()), 1000); return () => clearInterval(i); }, [st, shown]);
  const word = { on: "Connected", connecting: "Connecting", error: "Could not connect", off: "Not connected" }[st], line = st === "on" ? <span class="ltr">{clock(Math.max(0, Math.round((Date.now() - since) / 1000)))}</span> : st === "connecting" ? t(seek > 1 ? "Looking for another open route" : "Finding the fastest route") : st === "error" ? err || t("Try another location, or check your internet.") : t("Tap to connect");
  return <div class={cls + " home"}><canvas ref={cv} aria-hidden="true" /><div class="bar"><Logo /></div><div class="sky" />
    <div class="base"><button ref={pw} class={"power " + st} onClick={toggle} aria-pressed={st === "on"} aria-label={t(st === "on" || st === "connecting" ? "Disconnect" : "Connect")}><span class="orbit" /><I n="power" /></button>
      <div class="info" role="status"><h1 key={st + lang}>{t(word)}</h1><p>{line}</p></div>
      <div class={"rates" + (st === "on" ? "" : " hid")} aria-hidden={st !== "on"}><span><I n="down" /><b><Num v={stat.down} f={mbps} /></b></span><span><I n="up" /><b><Num v={stat.up} f={mbps} /></b> Mbps</span><span>{routeName(route)}</span></div>{children}</div></div>;
}
const Toggle = ({ v, set, a, b }) => <button class="sw" role="switch" aria-checked={v} onClick={() => set(!v)}><span class="grow"><span class="b">{a}</span><br /><span class="mute small">{b}</span></span><span class="k" /></button>;
const TABS = [["globe", "Locations"], ["home", "Home"], ["gear", "Settings"], ["speed", "Speed"]], HOME = 1;

function App() {
  const [sub, setSub] = useState(load("sub", null)), [page, setP] = useState(HOME), [sel, setSel] = useState(load("sel", "auto")), [st, setSt] = useState("off"), [seek, setSeek] = useState(0), [err, setErr] = useState(""), [since, setSince] = useState(0), [stat, setStat] = useState({ up: 0, down: 0, best: -1 }), [pings, setPings] = useState({}), [busy, setBusy] = useState(false), [opt, setOpt] = useState(load("opt", { ads: false, bypass: true })), [msg, setMsg] = useState(null), [ask, setAsk] = useState(""), [, force] = useState(0), [upd, setUpd] = useState(false);
  const run = useRef(0), used = useRef([]), prev = useRef(null), S = useRef({}); S.current = { st, page, ask };
  document.documentElement.lang = lang; document.documentElement.dir = lang === "fa" ? "rtl" : "ltr";
  const toast = (m, bad) => { const k = Math.random(); setMsg({ m, bad, k }); setTimeout(() => setMsg((x) => (x?.k === k ? null : x)), 3600); };
  const gs = sub ? groups(sub.servers) : [], cur = sel !== "auto" && !gs.some((g) => g.code === sel) ? "auto" : sel;
  const put = (s) => { setSub(s); save("sub", s); };
  const test = useCallback(async (s = sub) => {
    if (!s) return; setBusy(true);
    // A server counts as reachable if any of its direct ports opens.
    const l = s.servers.flatMap((x) => (x.doors ? x.doors.filter((d) => d.route === "tcp").slice(0, 3) : [x]).map((d) => ({ host: d.host, port: d.port, udp: !!d.udp, c: x.country || "??", more: !!x.doors })));
    try { const r = await bridge.ping(l.map(({ host, port, udp }) => ({ host, port, udp }))), o = {}; l.forEach(({ c, udp, more }, i) => { const v = r[i]; if (v > 0) o[c] = o[c] > 0 ? Math.min(o[c], v) : v; else if (!udp && !more && !(c in o)) o[c] = -1; }); setPings(o); } catch {}
    setBusy(false);
  }, [sub]);
  const update = async (quiet) => { setUpd(true); try { put({ ...(await fetchSub(sub.url)), app: 2 }); quiet || toast(t("Updated")); } catch (e) { quiet || toast(e.message, 1); } setUpd(false); };
  useEffect(() => onTheme((d, m) => bridge.theme?.(d, m)), []);
  useEffect(() => {
    if (!sub) return; test(); if (Date.now() - sub.at > sub.hours * 36e5 || sub.app !== 2) update(true);
    bridge.status().then((x) => { if (x.running) { used.current = load("used", []); setSince(x.since || Date.now()); setSt("on"); } });
    bridge.onChange((x) => { if (!x.running && S.current.st === "on") { setSt(x.error ? "error" : "off"); setErr(""); } });
    bridge.back(() => { S.current.ask ? setAsk("") : S.current.page !== HOME ? setP(HOME) : bridge.exit(); });
  }, [!!sub]);
  const metrics = async () => { try { return readMetrics(await bridge.metrics()); } catch { return null; } };
  const disconnect = async () => { run.current++; setSt("off"); setStat({ up: 0, down: 0, best: -1 }); await bridge.stop(); };
  /** Goes through sets of doors until one carries a real request. After a drop it keeps looking until told to stop. */
  const connect = async (to = cur, o = opt, lost = false) => {
    const id = ++run.current, live = () => run.current === id; setSt("connecting"); setSeek(lost ? 2 : 1); setErr(""); setStat({ up: 0, down: 0, best: -1 }); prev.current = null;
    const servers = to === "auto" ? sub.servers : gs.find((g) => g.code === to).list, title = to === "auto" ? t("Fastest location") : country(to);
    let geo = o.ads || o.bypass, why = "";
    const attempt = async (doors, wait, backup = []) => {
      const start = async () => bridge.start(buildConfig(doors, { platform: bridge.platform, ports: await bridge.ports(), ...o, geo, backup }), title);
      try { await start(); } catch (e) { if (!live() || e.code === "DENIED" || !geo) throw e; geo = false; await start(); toast(t("Some lists could not be loaded, so ads and Iranian sites are handled normally.")); }
      for (const end = Date.now() + wait; live() && Date.now() < end; await sleep(250)) { const m = await metrics(); if (m && m.best >= 0) return m; }
      return null;
    };
    try {
      for (let round = 0; live(); round++) {
        let n = 0;
        for await (const doors of tries(servers, { ping: bridge.ping, memory: load("doors", {}), pings })) {
          if (!live()) return; if (n++) setSeek(n);
          let m = await attempt(doors, n === 1 ? 8000 : 10000); if (!live()) return;
          if (!m) continue;
          // Give the slower doors a moment to answer too, then keep only the fastest kind of route.
          await sleep(1500); m = (live() && (await metrics())) || m; if (!live()) return;
          save("doors", learn(load("doors", {}), doors, m.delays));
          let keep = doors; const s = settle(doors, m.delays);
          if (s.main.length + s.backup.length < doors.length) {
            const r = await attempt(s.main, 7000, s.backup); if (!live()) return;
            if (r) { keep = s.main; m = r; } else if (!(m = await attempt(doors, 9000))) continue;
          }
          used.current = keep.map(({ country: c, route, port, bridge: b }) => ({ c: c || "??", route, port, bridge: b })); save("used", used.current);
          setStat({ up: 0, down: 0, best: m.best }); setSince(Date.now()); setSt("on"); navigator.vibrate?.(18); return;
        }
        if (!lost) break; await sleep(Math.min(30, 5 * (round + 1)) * 1000);
      }
    } catch (e) { why = e.code ? e.message : ""; if (live()) { bridge.stop().catch(() => {}); setErr(why); setSt("error"); } return; }
    if (live()) { bridge.stop().catch(() => {}); setErr(t("No open route was found. Try again in a minute, or on another network.")); setSt("error"); }
  };
  useEffect(() => {
    if (st !== "on") return; let off = false, dead = 0;
    (async () => { while (!off) { { const m = await metrics(), n = performance.now(), p = prev.current; if (m && !off) {
      if (p) { const s = (n - p.n) / 1000; setStat({ up: (Math.max(0, m.up - p.up) * 8) / s / 1e6, down: (Math.max(0, m.down - p.down) * 8) / s / 1e6, best: m.best }); }
      prev.current = { ...m, n }; dead = m.best < 0 && !(p && m.down - p.down > 2000) ? dead || n : 0;
      if (dead && n - dead > 9000) return connect(cur, opt, true); // every route closed: look for a new one
    } } await sleep(document.hidden && !dead ? 5000 : 1000); } })();
    return () => { off = true; };
  }, [st]);
  const choose = (c) => { setSel(c); save("sel", c); setP(HOME); if (c !== cur && (st === "on" || st === "connecting")) connect(c); };
  const option = (k) => (v) => { const o = { ...opt, [k]: v }; setOpt(o); save("opt", o); if (st === "on") toast(t("Changes apply the next time you connect")); }, again = () => force(Math.random());
  if (!sub) return <Start clip={bridge.clipboard} add={async (u) => { const s = { ...(await fetchSub(u)), app: 2 }; put(s); setSel("auto"); setP(HOME); test(s); }} />;
  const route = st === "on" && stat.best >= 0 ? used.current[stat.best] : null, real = cur === "auto" && route?.c ? route.c : cur, cls = (i) => "page " + (page === i ? "on" : i < page ? "l" : "r"), left = sub.expire ? Math.ceil((sub.expire * 1000 - Date.now()) / 864e5) : null, P = { gs, sel: cur, st, pings, choose };
  return <><div class="frame"><div class="stage">
    <Places cls={cls(0)} {...P} busy={busy} test={() => test()} />
    <Home cls={cls(HOME)} {...{ st, seek, stat, route, since, err }} shown={page === HOME} toggle={() => (st === "on" || st === "connecting" ? disconnect() : connect())}><Rail {...P} real={route?.c} shown={page === HOME} /></Home>
    <div class={cls(2)}><header class="top"><div><h1>{t("Settings")}</h1><p class="sub">{sub.title || t("Subscription")}</p></div><button class={"ib" + (upd ? " busy" : "")} aria-label={t("Update now")} onClick={() => update()}><I n="refresh" /></button></header><div class="set">
      <div class="card plan"><span class="small">{left === null ? t("No end date") : left < 0 ? t("Ended") : left === 0 ? t("Ends today") : left === 1 ? t("1 day left") : t("{0} days left", N(left))}</span><b>{sub.total ? t("{0} left", size(Math.max(0, sub.total - sub.used))) : t("{0} used", size(sub.used))}</b>{sub.total > 0 && <><div class="meter"><i style={{ transform: `scaleX(${page === 2 ? Math.max(0, 1 - sub.used / sub.total) : 0})` }} /></div><span class="small">{t("{0} of {1} used", size(sub.used), size(sub.total))}</span></>}<div class="two"><button onClick={() => setAsk("replace")}>{t("Replace link")}</button><button onClick={() => setAsk("remove")}>{t("Remove")}</button></div></div>
      <div class="card list"><Toggle v={opt.ads} set={option("ads")} a={t("Block ads and trackers")} b={t("Works in every app")} /><Toggle v={opt.bypass} set={option("bypass")} a={t("Open Iranian sites directly")} b={t("Banks and local services keep working")} /></div>
      <div class="card pair"><span class="grow b">{t("Appearance")}</span><Seg label={t("Appearance")} list={[["auto", t("Auto")], ["light", t("Light")], ["dark", t("Dark")]]} on={mode} set={(m) => { setTheme(m); again(); }} /></div>
      <div class="card pair"><span class="grow b">{t("Language")}</span><LangSeg set={(l) => { setLang(l); again(); }} /></div>
      {["win32", "darwin"].includes(bridge.platform) && <p class="mute small" style="padding:0 6px">{t("On this computer Traverse covers browsers and apps that follow the system proxy.")}</p>}</div></div>
    <div class={cls(3)}><Speed on={page === 3} label={() => (st === "on" ? t("Through {0}", country(real)) : t("Without VPN"))} before={() => bridge.testRoute(st === "on")} after={() => bridge.testRoute(false)} /></div>
  </div><Tabs list={TABS} on={page} set={setP} /></div>
  <Sheet open={!!ask} close={() => setAsk("")} title={ask === "replace" ? t("Replace link") : t("Remove this subscription?")}><p class="mute" style="margin-bottom:20px">{t("You will need a subscription link to connect again.")}</p><div class="duo"><button class="btn soft" onClick={() => setAsk("")}>{t("Cancel")}</button><button class={"btn" + (ask === "replace" ? "" : " red")} onClick={async () => { setAsk(""); if (st !== "off") await disconnect(); setPings({}); setP(HOME); put(null); }}>{ask === "replace" ? t("Continue") : t("Remove")}</button></div></Sheet>
  {msg && <div class={"toast" + (msg.bad ? " bad" : "")} key={msg.k} role="status">{msg.m}</div>}</>;
}
render(<App />, document.getElementById("app"));
