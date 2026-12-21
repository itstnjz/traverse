import { h, render, Fragment } from "preact";
import { useEffect, useRef, useState, useCallback } from "preact/hooks";
import { bridge } from "./bridge.js";
import { parseSubscription, groups, buildConfig, readMetrics } from "./engine.js";
import { startBeam } from "./beam.js";
import { t, N, lang, setLang, load, save, country, size, mbps, loc } from "./i18n.js";
import { I, Mark, Stat, Speed, LangSeg } from "./ui.jsx";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const Flag = ({ c }) => (c === "auto" ? <span class="fl"><I n="bolt" /></span> : c === "??" ? <span class="fl"><I n="globe" /></span> : <img class="fl" src={`flags/${c}.svg`} alt="" />);
const Bars = ({ ms }) => <span class={"bars q" + (ms > 0 ? (ms < 110 ? 3 : ms < 220 ? 2 : 1) : 0)} aria-hidden="true"><i /><i /><i /></span>;
const clock = (s) => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((x) => N(x).padStart(2, N(0))).join(":");
async function fetchSub(url) {
  let r;
  try { r = await bridge.fetchText(url); } catch { throw new Error(t("The link did not answer. Check your internet, or ask for a new link.")); }
  if (r.status !== 200) throw new Error(t("The link did not answer. Check your internet, or ask for a new link."));
  const s = parseSubscription(r.body, r.headers); if (!s.servers.length) throw new Error(t("This link has no usable servers. The subscription may have ended."));
  return { ...s, url, at: Date.now() };
}

function Welcome({ done }) {
  const cv = useRef(), [url, setU] = useState(""), [err, setE] = useState(""), [busy, setB] = useState(false), beam = useRef(), key = useState(0)[1];
  useEffect(() => { const b = (beam.current = startBeam(cv.current)), put = () => b.place(cv.current.clientWidth / 2, cv.current.clientHeight * 0.39, 58); put(); addEventListener("resize", put); b.set("on", 0.1); return () => { removeEventListener("resize", put); b.stop(); }; }, []);
  const add = async (e) => { e?.preventDefault(); const u = url.trim(); if (!/^https?:\/\/\S+$/i.test(u)) return setE(t("That is not a subscription link")); setB(true); setE(""); beam.current.set("connecting"); try { done(await fetchSub(u)); } catch (x) { setE(x.message); beam.current.set("error"); setTimeout(() => beam.current?.set("on", 0.1), 1600); } setB(false); };
  return <div class="welcome"><canvas ref={cv} aria-hidden="true" /><Mark /><div style="position:absolute;top:calc(var(--st) + 18px);inset-inline-end:20px"><LangSeg lang={lang} set={(l) => { setLang(l); key(Math.random()); }} /></div>
    <div><h1 class="h" style="margin-bottom:8px">{t("Add your subscription")}</h1><p class="mute" style="margin-bottom:20px">{t("Paste the link you were given. It adds every location at once.")}</p><form noValidate onSubmit={add}><div class="field"><input aria-label={t("Subscription link")} type="url" inputMode="url" autocomplete="off" spellcheck={false} placeholder="https://" value={url} onInput={(e) => { setU(e.target.value); setE(""); }} /><button type="button" onClick={async () => { try { setU((await bridge.clipboard()).trim()); setE(""); } catch {} }}>{t("Paste")}</button></div><p class="err" role="alert">{err}</p><button class="btn" disabled={busy || !url}>{busy ? t("Adding") : t("Add")}</button></form></div></div>;
}

function Home({ on, st, place, sel, stat, since, err, toggle, pick, title }) {
  const cv = useRef(), pw = useRef(), beam = useRef(), [, tick] = useState(0), kind = { off: "off", connecting: "connecting", on: "on", error: "error" }[st];
  useEffect(() => { const b = (beam.current = startBeam(cv.current)), put = () => { const a = cv.current.getBoundingClientRect(), p = pw.current, r = p.offsetWidth / 2, s = p.parentElement; b.place(s.offsetLeft + s.offsetWidth / 2, s.offsetTop + s.offsetHeight - r, r); }, ro = new ResizeObserver(put); ro.observe(cv.current); ro.observe(pw.current.parentElement); put(); return () => { ro.disconnect(); b.stop(); }; }, []);
  useEffect(() => beam.current.set(kind, Math.min(1, Math.log10(1 + stat.down) / 2.4)), [kind, stat.down]);
  useEffect(() => { if (st !== "on" || !on) return; const i = setInterval(() => tick(Date.now()), 1000); return () => clearInterval(i); }, [st, on]);
  const name = place === "auto" ? t("Fastest location") : country(place), line = st === "on" ? clock(Math.max(0, Math.round((Date.now() - since) / 1000))) : st === "connecting" ? t(sel === "auto" ? "Finding the fastest server" : "Connecting") : st === "error" ? t("Could not connect") : t("Tap to connect");
  return <div class={"page home " + (on ? "on" : "l")}><canvas ref={cv} aria-hidden="true" /><div class="bar"><Mark /><span class="one">{title || "Traverse"}</span></div><div class="sky"><button ref={pw} class={"power " + st} onClick={toggle} aria-pressed={st === "on"} aria-label={st === "on" ? t("Connected") : t("Connect")}><span class="orbit" /><I n="power" /></button></div>
    <div class="info"><div class="state" role="status"><span class="swap" key={st + lang}>{line}</span></div><h1 class={"place" + (st === "on" ? " on" : "")}><span class="swap" key={name}>{name}</span></h1>
      {st === "error" ? <p class="mute small" style="min-height:58px;padding-top:12px">{err || t("Try another location, or check your internet.")}</p> : <div class={"stats" + (st === "on" ? "" : " hid")}><Stat l="Download" v={stat.down} f={mbps} u="Mbps" /><Stat l="Upload" v={stat.up} f={mbps} u="Mbps" /><Stat l="Ping" v={stat.ping || (st === "on" ? null : 0)} f={(v) => N(Math.round(v))} u="ms" /></div>}</div>
    <button class="choose" onClick={pick}><Flag c={sel} /><span class="grow"><span class="b">{sel === "auto" ? t("Fastest") : country(sel)}</span><br /><span class="mute small">{sel === "auto" ? t("Always moves to the quickest server") : t("Locations")}</span></span><I n="next" c={lang === "fa" ? "flip" : ""} /></button></div>;
}

function Places({ on, side, gs, sel, pings, choose, test, busy }) {
  const [q, setQ] = useState(""), ms = (g) => pings[g.code] || 0, l = gs.filter((g) => (country(g.code) + g.code).toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => (ms(a) > 0 ? ms(a) : 9e5) - (ms(b) > 0 ? ms(b) : 9e5)), best = l[0] && ms(l[0]) > 0 ? l[0] : null;
  return <div class={"page " + (on ? "on" : side)}><h1 class="h">{t("Locations")}<button class={"ib" + (busy ? " busy" : "")} aria-label={t("Test pings")} onClick={test}><I n="refresh" /></button></h1>
    <button class="card auto" aria-pressed={sel === "auto"} onClick={() => choose("auto")}><Flag c="auto" /><span class="grow"><span class="b">{t("Fastest")}</span><br /><span class="mute small">{best ? `${t("Lowest ping")}: ${country(best.code)}, ${N(ms(best))} ms` : t("Always moves to the quickest server")}</span></span>{sel === "auto" && <I n="check" />}</button>
    {gs.length > 6 && <input class="search" type="search" placeholder={t("Search countries")} aria-label={t("Search countries")} value={q} onInput={(e) => setQ(e.target.value)} />}
    <div class="list">{l.map((g) => <button class="row" key={g.code} aria-pressed={sel === g.code} onClick={() => choose(g.code)}><Flag c={g.code} /><span class="grow"><span class="b">{country(g.code)}</span><br /><span class="mute small">{g.list.length === 1 ? t("1 server") : t("{0} servers", N(g.list.length))}</span></span><span class="mute small">{ms(g) > 0 ? N(ms(g)) + " ms" : ms(g) < 0 ? t("Unavailable") : ""}</span><Bars ms={ms(g)} /></button>)}{!l.length && <p class="mute" style="padding:24px 4px">{t("No match")}</p>}</div></div>;
}
const Toggle = ({ v, set, a, b }) => <button class="sw" role="switch" aria-checked={v} onClick={() => set(!v)}><span class="grow"><span class="b">{a}</span><br /><span class="mute small">{b}</span></span><span class="k" /></button>;

function App() {
  const [sub, setSub] = useState(load("sub", null)), [page, setP] = useState(0), [sel, setSel] = useState(load("sel", "auto")), [st, setSt] = useState("off"), [err, setErr] = useState(""), [since, setSince] = useState(0), [stat, setStat] = useState({ up: 0, down: 0, ping: 0, best: -1 }), [pings, setPings] = useState({}), [busy, setBusy] = useState(false), [opt, setOpt] = useState(load("opt", { ads: false, bypass: true })), [msg, setMsg] = useState(null), [ask, setAsk] = useState(""), [, force] = useState(0), [upd, setUpd] = useState(false);
  const run = useRef(0), used = useRef([]), prev = useRef(null), S = useRef({}); S.current = { st, page, ask };
  document.documentElement.lang = lang; document.documentElement.dir = lang === "fa" ? "rtl" : "ltr";
  const toast = (m, bad) => { const k = Math.random(); setMsg({ m, bad, k }); setTimeout(() => setMsg((x) => (x?.k === k ? null : x)), 3600); };
  const gs = sub ? groups(sub.servers) : [], cur = sel !== "auto" && !gs.some((g) => g.code === sel) ? "auto" : sel;
  const put = (s) => { setSub(s); save("sub", s); };
  const test = useCallback(async (s = sub) => { if (!s) return; setBusy(true); try { const r = await bridge.ping(s.servers.map(({ host, port, udp }) => ({ host, port, udp: !!udp }))), o = {}; s.servers.forEach((x, i) => { const v = r[i], c = x.country || "??"; if (v > 0) o[c] = o[c] > 0 ? Math.min(o[c], v) : v; else if (!x.udp && !(c in o)) o[c] = -1; }); setPings(o); } catch {} setBusy(false); }, [sub]);
  const update = async (quiet) => { setUpd(true); try { put(await fetchSub(sub.url)); quiet || toast(t("Updated")); } catch (e) { quiet || toast(e.message, 1); } setUpd(false); };
  useEffect(() => {
    if (!sub) return; test(); if (Date.now() - sub.at > sub.hours * 36e5) update(true);
    bridge.status().then((x) => { if (x.running) { used.current = load("used", []); setSince(x.since || Date.now()); setSt("on"); } });
    bridge.onChange((x) => { if (!x.running && S.current.st === "on") { setSt(x.error ? "error" : "off"); setErr(""); } });
    bridge.back(() => { S.current.ask ? setAsk("") : S.current.page ? setP(0) : bridge.exit(); });
  }, [!!sub]);
  const metrics = async () => { try { return readMetrics(await bridge.metrics()); } catch { return null; } };
  const disconnect = async () => { run.current++; setSt("off"); setStat({ up: 0, down: 0, ping: 0, best: -1 }); await bridge.stop(); };
  const connect = async (to = cur, o = opt) => {
    const id = ++run.current, live = () => run.current === id; setSt("connecting"); setErr(""); prev.current = null;
    let l = to === "auto" ? sub.servers : gs.find((g) => g.code === to).list;
    if (l.length > 24) l = [...l].sort((a, b) => (pings[a.country] > 0 ? pings[a.country] : 9e5) - (pings[b.country] > 0 ? pings[b.country] : 9e5)).slice(0, 24);
    used.current = l.map((s) => s.country || "??"); save("used", used.current);
    try {
      const title = to === "auto" ? t("Fastest location") : country(to), start = async (geo) => bridge.start(buildConfig(l, { platform: bridge.platform, ports: await bridge.ports(), ...o, geo }), title);
      try { await start(true); } catch (e) { if (!live() || e.code === "DENIED" || !(o.ads || o.bypass)) throw e; await start(false); toast(t("Some lists could not be loaded, so ads and Iranian sites are handled normally.")); }
      // "Connected" is shown only after a real request has gone through a server.
      for (let i = 0; live(); i++) { const m = await metrics(); if (m && m.best >= 0) { setStat({ up: 0, down: 0, ping: m.delays[m.best], best: m.best }); break; } if (i > 45) throw new Error(""); await sleep(350); }
      if (live()) { setSince(Date.now()); setSt("on"); navigator.vibrate?.(18); }
    } catch (e) { if (live()) { bridge.stop().catch(() => {}); setErr(e.message && e.code ? e.message : ""); setSt("error"); } }
  };
  useEffect(() => {
    if (st !== "on") return; let off = false;
    (async () => { while (!off) { if (!document.hidden) { const m = await metrics(), n = performance.now(), p = prev.current; if (m && !off) { if (p) { const s = (n - p.n) / 1000; setStat({ up: (Math.max(0, m.up - p.up) * 8) / s / 1e6, down: (Math.max(0, m.down - p.down) * 8) / s / 1e6, ping: m.best >= 0 ? m.delays[m.best] : 0, best: m.best }); } prev.current = { ...m, n }; } } await sleep(1000); } })();
    return () => { off = true; };
  }, [st]);
  const choose = (c) => { setSel(c); save("sel", c); setP(0); if (c !== cur && (st === "on" || st === "connecting")) connect(c); };
  const option = (k) => (v) => { const o = { ...opt, [k]: v }; setOpt(o); save("opt", o); if (st === "on") toast(t("Changes apply the next time you connect")); };
  if (!sub) return <Welcome done={(s) => { put(s); setSel("auto"); test(s); }} />;
  const place = cur === "auto" && st === "on" && stat.best >= 0 ? used.current[stat.best] || "auto" : cur, side = (i) => (i < page ? "l" : "r"), left = sub.expire ? Math.ceil((sub.expire * 1000 - Date.now()) / 864e5) : null, tabs = [["home", "Home"], ["globe", "Locations"], ["speed", "Speed"], ["gear", "Settings"]], dir = lang === "fa" ? -1 : 1, wide = innerWidth >= 860;
  return <><div class="frame"><div class="stage">
    <Home on={page === 0} {...{ st, place, sel: cur, stat, since, err, title: sub.title }} toggle={() => (st === "on" || st === "connecting" ? disconnect() : connect())} pick={() => setP(1)} />
    <Places on={page === 1} side={side(1)} {...{ gs, sel: cur, pings, choose, busy }} test={() => test()} />
    <div class={"page " + (page === 2 ? "on" : side(2))}><Speed on={page === 2} label={() => (st === "on" ? `${t("Through Traverse")}, ${country(place)}` : t("Without VPN"))} before={() => bridge.testRoute(st === "on")} after={() => bridge.testRoute(false)} /></div>
    <div class={"page " + (page === 3 ? "on" : side(3))}><h1 class="h">{t("Settings")}</h1><div class="set">
      <div class="card"><div style="display:flex;align-items:center"><span class="grow b one">{sub.title || t("Subscription")}</span><button class={"ib" + (upd ? " busy" : "")} style="background:var(--card2)" aria-label={t("Update now")} onClick={() => update()}><I n="refresh" /></button></div>
        <div class="b" style="font-size:22px;letter-spacing:-.02em">{sub.total ? t("{0} of {1}", size(sub.used), size(sub.total)) : t("{0} used", size(sub.used))}</div>{sub.total > 0 && <div class="meter"><i style={{ transform: `scaleX(${page === 3 ? Math.min(1, sub.used / sub.total) : 0})` }} /></div>}
        <div class="mute small">{left === null ? t("No end date") : left < 0 ? t("Ended") : left === 0 ? t("Ends today") : t("{0} days left", N(left))}</div><div class="two"><button class="btn soft" style="background:var(--card2)" onClick={() => setAsk("replace")}>{t("Replace link")}</button><button class="btn red" onClick={() => setAsk("remove")}>{t("Remove")}</button></div></div>
      <div class="card" style="padding-block:4px"><Toggle v={opt.ads} set={option("ads")} a={t("Block ads and trackers")} b={t("Works in every app")} /><Toggle v={opt.bypass} set={option("bypass")} a={t("Open Iranian sites directly")} b={t("Banks and local services keep working")} /></div>
      <div class="card" style="display:flex;align-items:center"><span class="grow b">{t("Language")}</span><LangSeg lang={lang} set={(l) => { setLang(l); force(Math.random()); }} /></div>
      {["win32", "darwin"].includes(bridge.platform) && <p class="mute small" style="padding:0 6px">{t("On this computer Traverse covers browsers and apps that follow the system proxy.")}</p>}</div></div>
  </div><nav style={{ "--n": 4 }}><div class="pill" style={{ transform: wide ? `translateY(${page * 76}px)` : `translateX(${page * 100 * dir}%)` }}><i /></div>{tabs.map(([i, l], k) => <button key={i} aria-current={page === k ? "page" : undefined} onClick={() => setP(k)}><I n={i} />{t(l)}</button>)}</nav></div>
  <div class={"veil" + (ask ? " on" : "")} onClick={() => setAsk("")} /><div class={"sheet" + (ask ? " on" : "")} role="dialog" aria-label={t("Subscription")}><h1 class="h" style="font-size:21px">{ask === "replace" ? t("Replace link") : t("Remove this subscription?")}</h1><div class="two"><button class="btn soft" onClick={() => setAsk("")}>{t("Cancel")}</button><button class={"btn" + (ask === "replace" ? "" : " red")} onClick={async () => { setAsk(""); if (st !== "off") await disconnect(); setPings({}); setP(0); put(null); }}>{ask === "replace" ? t("Replace link") : t("Remove")}</button></div></div>
  {msg && <div class={"toast" + (msg.bad ? " bad" : "")} key={msg.k} role="status">{msg.m}</div>}</>;
}
render(<App />, document.getElementById("app"));
