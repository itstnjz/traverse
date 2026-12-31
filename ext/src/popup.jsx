// The extension's window. Its screens are the app's own, from app/src: this file only joins them to the background (bg.js).
import { h, render, Fragment } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { WHY } from "./words.js";
import { bridge } from "../../app/src/bridge.js";
import { mode, pick, isDark, setPalette, setAuto, onTheme } from "../../app/src/theme.js";
import { t, lang, setLang, load, save, placeName } from "../../app/src/i18n.js";
import { parseSubscription, groups, inPlace, citiesIn } from "../../app/src/engine.js";
import { server } from "../../app/src/usage.js";
import { useOnline } from "../../app/src/net.js";
import { I, Tabs, LangSeg, Sheet } from "../../app/src/ui.jsx";
import { Home, Maker } from "../../app/src/homepage.jsx";
import { PlaceField, Places, PlaceSheet } from "../../app/src/places.jsx";
import { LinkCard, UsageCard, UsageSheet, PlanCard } from "../../app/src/stats.jsx";
import { Toggle, LooksRow, LooksSheet } from "../../app/src/settings.jsx";
import { DetailsSheet, readTrace, geoPoint } from "../../app/src/extras.jsx";
import { Speed } from "../../app/src/speed.jsx";
import { Start } from "../../app/src/start.jsx";
const api = globalThis.browser || globalThis.chrome, HOME = 1, TABS = [["globe", "Locations"], ["home", "Home"], ["gear", "Settings"], ["speed", "Speed"]], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NONE = { up: 0, down: 0, best: -1 };

/** What the panel says about the plan: the same answer that the apps get, with the days that the chart shows. */
async function readPlan(link) {
  const r = await fetch(`${link}?usage&tz=${-new Date().getTimezoneOffset()}`, { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw Error("status"); return parseSubscription("", Object.fromEntries(r.headers));
}
/** The typeface that the apps use for Persian is licensed, so it is not in this package. The customer's own panel has it. */
let dressed = false; const dress = (link) => { if (dressed || !link) return; dressed = true; new FontFace("Kalameh", `url(${JSON.stringify(link + "/page/kalameh.ttf")})`, { unicodeRange: "U+0600-06FF,U+0750-077F,U+200C-200E,U+2010-2011,U+FB50-FDFF,U+FE80-FEFC" }).load().then((f) => document.fonts.add(f), () => {}); };

function App() {
  const [v, setV] = useState(null), [page, setP] = useState(HOME), [sheet, setSheet] = useState(""), [ask, setAsk] = useState(""), [msg, setMsg] = useState(null), [, force] = useState(0), [plan, setPlan] = useState(() => load("plan", null)), [ip, setIp] = useState(null), [ms, setMs] = useState(0), [upd, setUpd] = useState(false), [closed, setClosed] = useState(false), turn = useRef(0), net = useOnline();
  document.documentElement.lang = lang; document.documentElement.dir = lang === "fa" ? "rtl" : "ltr";
  const again = () => force(Math.random()), toast = (m, bad, time = 3600) => { const k = Math.random(); setMsg({ m, bad, k }); setTimeout(() => setMsg((x) => (x?.k === k ? null : x)), time); };
  /** Only the newest answer counts: an older one may still say what was before the last tap. */
  const send = async (m) => { const id = ++turn.current, x = await bridge.ask(m); if (x && id === turn.current) setV(x); return x; };
  const st = !v ? "off" : v.busy ? "connecting" : v.on ? "on" : v.error && v.link ? "error" : "off", link = v?.link && (v.data?.link || v.link);

  useEffect(() => { onTheme(again); send({ do: "state" }).then((x) => x?.link && !x.busy && send({ do: "refresh" })); api.extension.isAllowedIncognitoAccess?.().then((ok) => setClosed(!ok)); }, []);
  useEffect(() => { if (!v?.busy) return; const i = setInterval(() => send({ do: "state" }), 500); return () => clearInterval(i); }, [v?.busy]); // it may have been connecting already when this window was opened
  const usage = async () => { const l = [...new Set([link, v?.link].filter(Boolean))]; for (const u of l) try { const x = { ...(await readPlan(u)), of: v.link }; setPlan(x); save("plan", x); return; } catch { /* the other address */ } };
  useEffect(() => { if (!link) return; dress(link); let off = false; (async () => { while (!off) { await usage(); await sleep(sheet === "usage" ? 12000 : 30000); } })(); return () => { off = true; }; }, [link, sheet === "usage"]);
  useEffect(() => { if (st === "connecting" || !v) return; let off = false; setIp(null); (async () => { for (let i = 0; !off; i++) { try { const r = readTrace(await bridge.myIp()); if (off) return; if (r) { setIp(r); if (st !== "on") save("mine", r.c); return; } } catch { /* again */ } await sleep(Math.min(10000, 1500 * (i + 1))); } })(); return () => { off = true; }; }, [st === "on", st === "connecting", v?.user, !v, net]);
  useEffect(() => { setMs(0); if (st !== "on") return; let off = false; (async () => { while (!off) { const x = await bridge.trip(); if (off) return; if (x) setMs(x); await sleep(9000); } })(); return () => { off = true; }; }, [st, v?.user]);

  const d = v?.data || {}, own = plan?.of === v?.link ? plan : null, sub = { url: v?.link, title: d.brand || "", used: d.used || 0, total: d.quota || 0, expire: d.expires || 0, days: "", ...(own ? { used: own.used, total: own.total, expire: own.expire, days: own.days, told: own.told } : {}) };
  useEffect(() => { if (v?.link) server(sub.days, v.link); }, [sub.days, v?.link]);
  if (!v) return null;
  if (!v.link) return <Start clip={bridge.clipboard} add={async (u) => { const x = await bridge.ask({ do: "add", text: u }); if (!x?.link) throw Error(t(WHY[x?.error] || WHY.badlink)); setP(HOME); setV(x); }} />;

  // The locations of the plan, in the form that the app's list knows.
  const all = (d.servers || []).map((s) => ({ country: s.cc || "??", city: s.city || "", kind: "HTTPS", host: s.user, port: d.port })), gs = groups(all), cur = all.find((s) => s.host === v.user) || all[0], near = cur ? gs.find((g) => g.code === cur.country).list : [];
  const sel = !cur ? "auto" : near.length < 2 ? cur.country : cur.city && citiesIn(near).length > 1 ? cur.country + "/" + cur.city : cur.country + "|" + cur.host, spot = cur ? [cur.country, cur.city].filter((x) => x && x !== "??").join("/") : "", here = st === "on" ? spot : "";
  const connect = () => { setV({ ...v, busy: "connecting", on: false, error: "" }); return send({ do: "connect" }); }, disconnect = () => { setV({ ...v, busy: "", on: false, error: "" }); return send({ do: "disconnect" }); };
  const choose = (at) => { const s = inPlace(all, at).find((x) => x.host === v.user) || inPlace(all, at)[0]; setP(HOME); setSheet(""); if (!s || s.host === v.user) return; const live = st === "on" || st === "connecting"; setV({ ...v, user: s.host, error: "", busy: live ? "connecting" : "", on: false }); send({ do: "place", user: s.host }); };
  const update = async () => { setUpd(true); await Promise.all([send({ do: "refresh" }), usage()]); setUpd(false); toast(t("Updated")); };
  const pings = ms && spot ? { [spot]: ms, [spot.slice(0, 2)]: ms } : {}, cls = (i) => "page " + (page === i ? "on" : i < page ? "l" : "r"), P = { all, gs, sel: cur?.country, cur: sel, here, st, pings, choose, use: choose, recent: [] }, close = () => setSheet("");
  const mine = geoPoint(load("mine", "")), target = geoPoint(st === "on" || st === "connecting" ? spot : "");
  return <><div class={"frame" + (page === HOME ? " at-home" : "")}><div class="stage">
    <Places cls={cls(0)} {...P} busy={upd} test={update} />
    <Home net={net} busy={!!sheet} check={() => setSheet("details")} cls={cls(HOME)} to={target} from={mine} st={st} seek={1} stat={NONE} since={v.since || Date.now()} err={v.error ? t(WHY[v.error] || WHY.offline) : ""} shown={page === HOME} link={<LinkCard net={net} st={st} ip={ip} proto="HTTPS" route="" ms={ms} tap={() => setSheet("details")} />} toggle={() => (st === "on" || st === "connecting" ? disconnect() : connect())}>
      <div class="cards">{cur && <PlaceField cur={sel} gs={gs} pings={{}} real="" ms={ms} open={() => setSheet("places")} />}<UsageCard sub={sub} st={st} stat={NONE} live={false} open={() => setSheet("usage")} /></div></Home>
    <div class={cls(2)}><header class="top"><div><h1>{t("Settings")}</h1><p class="sub">{sub.title || t("Subscription")}</p></div><button class={"ib" + (upd ? " busy" : "")} aria-label={t("Update now")} onClick={update}><I n="refresh" /></button></header><div class="set">
      <PlanCard sub={sub} name={sub.title} shown={page === 2} open={() => setSheet("usage")} replace={() => setAsk("replace")} remove={() => setAsk("remove")} />
      <div class="card list"><Toggle i="web" v={v.direct} set={(on) => { setV({ ...v, direct: on }); send({ do: "direct", on }); }} a={t("Open Iranian sites directly")} b={t("Sites ending in .ir skip the VPN")} /></div>
      <div class="card rows"><LooksRow mode={mode} pick={pick} dark={isDark()} go={() => setSheet("looks")} /></div>
      <div class="card pair"><span class="grow b">{t("Language")}</span><LangSeg set={(l) => { setLang(l); again(); }} /></div>
      <p class="mute small" style="padding:0 6px">{t("This extension protects this browser only. For the whole computer, use the AcclineVPN app.")}</p>
      {closed && <p class="mute small" id="private" style="padding:0 6px">{t(bridge.firefox ? "Private windows: allow this extension in private windows in Add-ons." : "Private windows: allow this extension in Incognito in its settings.")}</p>}
      {sub.told && <p class="mute small told"><I n="lock" /><span>{t("{0} counts how much data each site uses on your plan. It keeps the names of the sites for 30 days, but not the pages or what you do there.", sub.title || t("Your provider"))}</span></p>}
      <Maker /></div></div>
    <div class={cls(3)}><Speed on={page === 3} live={st === "on" ? ms : 0} ping={st === "on" ? async () => ms || bridge.trip() : null} label={() => (st === "on" && spot ? t("Through {0}", placeName(spot, true)) : t("Without VPN"))} /></div>
  </div><Tabs list={TABS} on={page} set={setP} /></div>
  <PlaceSheet open={sheet === "places"} close={close} first={cur?.country} {...P} />
  <DetailsSheet open={sheet === "details"} close={close} net={net} st={st} ip={ip} place={here} proto="HTTPS" route="" host={d.host} since={v.since || Date.now()} stat={{ ...NONE, ms }} native toast={toast} />
  <UsageSheet open={sheet === "usage"} close={close} sub={sub} stat={NONE} on={false} />
  <LooksSheet open={sheet === "looks"} close={close} mode={mode} pick={pick} dark={isDark()} choose={(k, x) => { setPalette(k, x); again(); }} auto={(x) => { setAuto(x); again(); }} />
  <Sheet open={!!ask} close={() => setAsk("")} title={ask === "replace" ? t("Replace link") : t("Remove this subscription?")}><p class="mute" style="margin-bottom:20px">{t("You will need a subscription link to connect again.")}</p><div class="duo"><button class="btn soft" onClick={() => setAsk("")}>{t("Cancel")}</button><button class={"btn" + (ask === "replace" ? "" : " red")} onClick={async () => { setAsk(""); setP(HOME); save("plan", null); setPlan(null); await send({ do: "remove" }); }}>{ask === "replace" ? t("Continue") : t("Remove")}</button></div></Sheet>
  {msg && <div class={"toast" + (msg.bad ? " bad" : "")} key={msg.k} role="status"><I n={msg.bad ? "alert" : "check"} /><span dir="auto">{msg.m}</span></div>}</>;
}
render(<App />, document.getElementById("app"));
