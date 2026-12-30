import "./old.js";
import { h, render, Fragment } from "preact";
import { useEffect, useRef, useState, useCallback } from "preact/hooks";
import { bridge } from "./bridge.js";
import { parseSubscription, parseLink, scoutConfig, groups, inPlace, countryIn, choice, oldChoice, buildConfig, readMetrics, preferRoute, DEFAULTS, dnsIp, setSide, asked, GAMES } from "./engine.js";
import { Toggle, Row, ConnSheet, DnsSheet, AppsSheet, Mine, summary, OvpnSheet, DataSheet, SitesSheet, LooksRow, LooksSheet, ModeSheet } from "./settings.jsx";
import { tries, learn, settle, racers, gameDoors, feel, plans, recall, noteWin, keyOf, weight } from "./flux.js";
import { startGlobe } from "./globe.js";
import { mode, pick, now, isDark, setPalette, setAuto, onTheme } from "./theme.js";
import { cardOf, alerts, flagImage, drawIcon } from "./card.js";
import { t, N, lang, setLang, load, save, country, city, placeName, size, mbps } from "./i18n.js";
import { MAKER } from "./mark.js";
import { I, Num, Tabs, LangSeg, Sheet, Logo, Mark } from "./ui.jsx";
import { PlaceField, quickest, Places, PlaceSheet, ProtoSheet } from "./places.jsx";
import { modeOf, endOf, exitsAt, chain, onion, newId, remember, waysOut } from "./special.js";
import { Speed } from "./speed.jsx";
import { Start } from "./start.jsx";
import { supportOn, closeSupport, learnSupport } from "./support.js";
import { ways, seek, adopt } from "./home.js";
import { stretch } from "./drag.js";
import { LinkCard, UsageCard, UsageSheet, PlanCard } from "./stats.jsx";
import { count, restart, server } from "./usage.js";
import { useOnline, online, calmDown } from "./net.js";
import { tv, startRemote } from "./tv.js";
import { MoreSheet, forServer } from "./clip-more.jsx";
import { CheckSheet, Protected } from "./check.jsx";
import { GuideSheet } from "./clip-guide.jsx";
import { DetailsSheet, readTrace, GeoSheet, geoPoint, UpdateBar, UpdateSheet, updateSources, updateLine, newer } from "./extras.jsx";
setSide(!!bridge.side);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clock = (s) => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((x) => N(x).padStart(2, N(0))).join(":");
/** The device tells its time zone, so that a day ends at midnight where the person is. */
const zoned = (u, more = "") => (/\/s\/[\w-]+\/?$/.test(u) ? `${u}?${more}tz=${-new Date().getTimezoneOffset()}` : u);
/** With quick only what the plan says is asked for, not the servers. */
async function fetchSub(old, vpn, quick) {
  const ask = async (w) => {
    let r;
    try { r = await bridge.fetchText(zoned(w.u, quick ? "usage&" : ""), { vpn: !!w.vpn, pin: w.pin || "" }); } catch { throw new Error(t("The link did not answer. Check your internet, or ask for a new link.")); }
    if (r.status !== 200) throw new Error(t("The link did not answer. Check your internet, or ask for a new link."));
    const s = parseSubscription(quick ? "" : r.body, r.headers); if (!quick && !s.servers.length) throw new Error(t("This link has no usable servers. The subscription may have ended."));
    return { s, h: r.headers };
  };
  const [{ s, h }, way] = await seek(ways(old, vpn), ask);
  if (quick) return { used: s.used, total: s.total, expire: s.expire, days: s.days || old.days, told: s.told };
  return { ...s, ...adopt(old, way, h), at: Date.now() };
}
const routeName = (d) => (!d ? "" : d.route === "ikev2" || d.native === "ikev2" ? "IKEv2" : d.route === "cdn" ? d.own || "Cloudflare" : t(d.bridge ? "Bridge, port {0}" : d.route === "udp" ? "UDP, port {0}" : "Direct, port {0}", d.port));

function Home({ net, check, busy, cls, to, from, st, seek, stat, since, err, toggle, shown, link, top, children }) {
  const cv = useRef(), pw = useRef(), globe = useRef(), tag = useRef(), base = useRef(), [, tick] = useState(0);
  useEffect(() => {
    // The name rides on the planet, so it is moved with every picture and without rendering the page again.
    const g = (globe.current = startGlobe(cv.current, (x, y, v) => { const e = tag.current; if (!e) return; e.style.setProperty("--v", v); e.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) scale(${0.7 + 0.3 * v})`; }));
    const put = () => { const c = cv.current.getBoundingClientRect(), p = pw.current.getBoundingClientRect(); if (p.width) g.place(p.left - c.left + p.width / 2, p.top - c.top + p.height / 2, pw.current.offsetWidth / 2); }, ro = new ResizeObserver(put); ro.observe(cv.current); ro.observe(pw.current.parentElement); put(); if (globalThis.__fast) globalThis.__globe = g; return () => { ro.disconnect(); g.stop(); };
  }, []);
  useEffect(() => stretch(base.current), []);
  const spotKey = to ? to.c + to.n + "/" + (from?.c || "") : "";
  useEffect(() => globe.current.aim(to, from), [spotKey]);
  useEffect(() => globe.current.set(st, Math.min(1, Math.log10(1 + stat.down) / 2.4)), [st, stat.down]);
  useEffect(() => globe.current.show(shown && !busy), [shown, busy]); // under a sheet it is only a blur
  useEffect(() => { if (st !== "on" || !shown) return; const i = setInterval(() => tick(Date.now()), 1000); return () => clearInterval(i); }, [st, shown]);
  const word = { on: "Connected", connecting: "Connecting", error: "Could not connect", off: "Not connected" }[st], line = !net && st !== "on" ? t(st === "connecting" ? "Waiting for the internet. It connects by itself." : "Turn on Wi-Fi or mobile data.") : !net ? t("It goes on by itself when the internet is back.") : st === "on" ? <span class="ltr">{clock(Math.max(0, Math.round((Date.now() - since) / 1000)))}</span> : st === "connecting" ? t(seek === -2 ? "Waiting for the internet. It connects by itself." : seek === -3 ? "No answer yet. Trying again in a moment." : seek === -6 ? "Building a path through the Tor network. This can take a minute." : seek === -5 ? "Going on to the second server" : seek === -4 ? "Measuring the ping of every route" : seek < 0 ? "Measuring the speed of each route" : seek > 1 ? "Looking for another open route" : "Finding the fastest route") : st === "error" ? err || t("Try another location, or check your internet.") : t(bridge.tv ? "Press OK to connect" : "Tap to connect");
  return <div class={cls + " home"}><div class="globe" ref={cv} aria-hidden="true" /><div class="spot" ref={tag} aria-hidden="true">{to && <span><img src={`flags/${to.c}.svg`} alt="" />{city(to.n)}</span>}</div><div class="hud">{top || <div class="bar"><Logo /></div>}{link}</div><div class="sky" />
    <div class="base" ref={base}><button ref={pw} class={"power " + st} onClick={toggle} aria-pressed={st === "on"} aria-label={t(st === "on" || st === "connecting" ? "Disconnect" : "Connect")}><span class="orbit" /><I n="power" /></button>
      <div class="info" role="status"><h1 key={st + lang + net}>{t(net || st === "connecting" ? word : "No internet connection")}</h1><p>{line}</p></div><Protected on={st === "on"} net={net} tap={check} />{children}</div></div>;
}
/** Whose app this is. */
const Maker = () => <footer class="maker"><div class="mk"><Mark /></div><b dir="ltr">AcclineVPN {__VERSION__}</b><span class="by" dir="ltr" role="img" aria-label="by Accountor"><i>by</i><svg viewBox="0 -1 427 41" aria-hidden="true">{MAKER.map((d) => <path key={d} d={d} />)}</svg></span><p>{t("AcclineVPN is a product of the Accountor company.")}</p><p class="ltr">© {new Date().getFullYear()} Accountor</p><button onClick={() => bridge.openUrl("https://accountor.ac")}>accountor.ac</button><small>{t("Icons")}: <span class="ltr">Solar, 480 Design (CC BY 4.0)</span></small></footer>;
const TABS = [["globe", "Locations"], ["home", "Home"], ["gear", "Settings"], ["speed", "Speed"]], HOME = 1;

function App() {
  const [play, setPlay] = useState(null), [sub, setSub] = useState(load("sub", null)), [page, setP] = useState(HOME), [sel, setSel] = useState(() => { const o = oldChoice(load("sel", "auto")); if (o) { save("sel", o.sel); save("proto", o.proto); } return load("sel", "auto"); }), [want, setWant] = useState(load("proto", "auto")), [st, setSt] = useState("off"), [seek, setSeek] = useState(0), [err, setErr] = useState(""), [since, setSince] = useState(0), [stat, setStat] = useState({ up: 0, down: 0, best: -1 }), [pings, setPings] = useState({}), [busy, setBusy] = useState(false), [opt, setOpt] = useState({ ...DEFAULTS, ...load("opt", {}) }), [sheet, setSheet] = useState(""), changed = useRef(false), nat = useRef(null), [msg, setMsg] = useState(null), [ask, setAsk] = useState(""), [, force] = useState(0), [upd, setUpd] = useState(false);
  const run = useRef(0), used = useRef([]), prev = useRef(null), S = useRef({}); S.current = { ...S.current, st, page, ask, sheet, best: stat.best }; const closeRef = useRef();
  document.documentElement.lang = lang; document.documentElement.dir = lang === "fa" ? "rtl" : "ltr";
  const toast = (m, bad, ms = 3600) => { const k = Math.random(); setMsg({ m, bad, k }); setTimeout(() => setMsg((x) => (x?.k === k ? null : x)), ms); };
  const all = sub ? [...sub.servers, ...(sub.mine || []).map(parseLink).filter(Boolean)] : [], gs = groups(all), cur = sel === "auto" || modeOf(sel).k || inPlace(all, sel).length ? sel : inPlace(all, countryIn(sel)).length ? countryIn(sel) : "auto", kindNow = modeOf(cur).k, code = countryIn(cur), proto = choice(all, cur, want).proto;
  S.current.all = all;
  const put = (s) => { setSub(s); save("sub", s); };
  /** The time to each place: the one ping of this app, shown in the list, on the home screen, in the details and in the speed test. */
  const measure = async (servers) => {
    // A server counts as reachable if any of its direct ports opens.
    const l = servers.filter((x) => !x.native).flatMap((x) => (x.doors?.some((d) => d.route === "tcp") ? x.doors.filter((d) => d.route === "tcp").slice(0, 3) : [x]).map((d) => ({ host: d.host, port: d.port, udp: !!d.udp, c: x.country || "??", city: x.city, more: !!x.doors })));
    const r = await bridge.ping(l.map(({ host, port, udp }) => ({ host, port, udp }))), o = {}; l.forEach(({ c, city, udp, more }, i) => { const v = r[i]; for (const k of city ? [c, c + "/" + city] : [c]) if (v > 0) o[k] = o[k] > 0 ? Math.min(o[k], v) : v; else if (!udp && !more && !(k in o)) o[k] = -1; }); return o;
  };
  const test = useCallback(async (s = sub) => {
    if (!s) return; setBusy(true); try { setPings(await measure([...s.servers, ...(s.mine || []).map(parseLink).filter(Boolean)])); } catch {}
    setBusy(false);
  }, [sub]);
  const net_ = useOnline(), lost = useRef(false); // the last update failed: once the VPN is on, the panel can be asked through it
  useEffect(() => { if (st !== "on" || !sub?.url) return; const i = setTimeout(() => lost.current && updRef.current(true), 2500); return () => clearTimeout(i); }, [st]);
  const updRef = useRef(); updRef.current = (q) => update(q);
  const update = async (quiet) => { if (!sub.url) return; setUpd(true); try { put({ ...(await fetchSub(sub, S.current.st === "on" && !nat.current)), app: 2, mine: sub.mine }); lost.current = false; quiet || toast(t("Updated")); } catch (e) { lost.current = true; quiet || toast(e.message, 1); } setUpd(false); };
  useEffect(() => { if (sub) server(sub.url ? sub.days : "", sub.url || "own"); }, [sub]);
  useEffect(() => {
    if (!sub?.url) return; let busy = false; const f = async () => { const s = load("sub", null); if (document.hidden || busy || !s?.url || !(await online())) return; busy = true; try { const x = await fetchSub(s, S.current.st === "on" && !nat.current, true), now = load("sub", null); if (now?.url === s.url) put({ ...now, ...x }); } catch {} busy = false; };
    const i = setInterval(f, sheet === "usage" ? 12000 : 45000); if (sheet === "usage") f(); return () => clearInterval(i);
  }, [sub?.url, sheet === "usage"]);
  useEffect(() => { const back = () => { const s = load("sub", null); if (!document.hidden && s?.url && Date.now() - s.at > 12e4) updRef.current(true); }; document.addEventListener("visibilitychange", back); return () => document.removeEventListener("visibilitychange", back); }, []);
  useEffect(() => onTheme((d, m, page) => { bridge.theme?.(d, m, page); force(Math.random()); }), []);
  useEffect(() => {
    if (!sub) return; test(); if (sub.url) update(true); // new servers and protocols from the panel appear at once
    bridge.status().then((x) => { if (x.native) return adoptNative(x.native); if (!x.running && (load("opt", {}).auto || (load("live", 0) && load("ver", "") !== __VERSION__))) return S.current.connect(); if (x.running) { used.current = load("used", []); setSince(x.since || Date.now()); setSt("on"); } });
    bridge.onNative?.((m) => { const s = { approve: "Install the AcclineVPN profile in System Settings. This is needed once.", switch: "Switch on AcclineVPN in the VPN list. This app notices by itself.", switchoff: "Switch off AcclineVPN in the VPN list", helper: "Allow AcclineVPN once, to protect the whole computer" }[m]; if (s) toast(t(s), 0, 9000); });
    bridge.onChange((x) => { if (!x.running && x.error && S.current.st === "on") { warn("drop"); return S.current.connect(undefined, undefined, true); } if (!x.running && S.current.st === "on") { warn("end"); setSt(x.error ? "error" : "off"); setErr(""); } });
    bridge.back(() => { S.current.sheet ? closeRef.current() : S.current.ask ? setAsk("") : S.current.page !== HOME ? setP(HOME) : bridge.exit(); });
  }, [!!sub]);
  // The address that websites see, asked again whenever the connection changes.
  const [ip, setIp] = useState(null), [net, setNet] = useState(0), ipRun = useRef(0);
  useEffect(() => { const f = () => setNet(Date.now()); addEventListener("online", f); return () => removeEventListener("online", f); }, []);
  useEffect(() => {
    const id = ++ipRun.current; setIp(null); if (!sub || !bridge.myIp || st === "connecting") return;
    (async () => { for (let i = 0; i < 4 && ipRun.current === id; i++) { try { const r = readTrace(await bridge.myIp(st === "on" && !nat.current)); if (ipRun.current !== id) return; if (r) return setIp(r); } catch {} await sleep(1500 * (i + 1)); } })();
  }, [st, net, !!sub]);
  const [up, setUp] = useState(null), [later, setLater] = useState(""), checkUp = (auto) => bridge.update.check(updateSources(sub), auto).then((x) => { learnSupport(x?.support); setUp(x); });
  useEffect(() => { if (!sub || !bridge.update) return; bridge.update.on(setUp); if (bridge.clip) bridge.clip.onProfile(() => { setSheet(""); setGuide("profile"); }); const go = () => checkUp().catch(() => {}), i = setInterval(go, 6 * 36e5); go();
    // Whoever opens the app again wants to know now, not in a few hours.
    let last = Date.now(); const back = () => { if (document.visibilityState === "visible" && Date.now() - last > 6e5) { last = Date.now(); go(); } }; document.addEventListener("visibilitychange", back); window.addEventListener("focus", back);
    return () => { clearInterval(i); document.removeEventListener("visibilitychange", back); window.removeEventListener("focus", back); }; }, [sub?.url]);
  // Fake location. "vpn" follows the server in use; while it reconnects, the last place stays.
  const [geo, setG] = useState(load("geo", { on: false, at: "vpn" })), setGeo = (g) => { setG(g); save("geo", g); }, stay = useRef("");
  const hop = st === "on" ? (nat.current || used.current[Math.max(0, stat.best)]) : null, here = hop ? [hop.c || hop.country, hop.city].filter((x) => x && x !== "??").join("/") : "";
  if (here) stay.current = here; else if (st === "off" || st === "error") stay.current = "";
  // For the planet: the place of the server, and the country the person is in, as seen while the VPN was off.
  if (ip?.c && (st === "off" || st === "error") && load("mine", "") !== ip.c) save("mine", ip.c);
  if (ip?.ip && (st === "off" || st === "error") && load("own", null)?.ip !== ip.ip) save("own", ip); // to tell the real address from the VPN's
  const target = geoPoint(here || (st === "connecting" && endOf(cur) !== "auto" ? endOf(cur).split("|")[0] : "")), mine = geoPoint(load("mine", ""));
  const spot = geo.on && bridge.geo?.set ? (geo.at === "vpn" ? stay.current : geo.at) : "", spotRef = useRef("");
  useEffect(() => { if (!bridge.geo?.set || !sub) return; const p = geoPoint(spot); if (!p) { if (spotRef.current !== null) bridge.geo.stop().catch(() => {}); spotRef.current = ""; return; } spotRef.current = spot; bridge.geo.set({ lat: p.lat, lon: p.lon, name: placeName(spot) }).catch((e) => { setGeo({ ...geo, on: false }); if (e.code === "SETUP") setSheet("geo"); }); }, [spot, !!sub]);
  const live_ = useRef(0);
  // The tray window and the notification show the same card. They get it whenever something in it changes.
  const at = here || (endOf(cur) === "auto" ? "" : endOf(cur).split("|")[0]), card = sub ? cardOf({ st, at, name: kindNow ? placeName(cur, true) : "", ip, proto: hop?.kind || "", ms: (st === "on" && live_.current) || (kindNow === "double" || kindNow === "onion" ? 0 : pings[at] || pings[at.slice(0, 2)]) || 0, since, note: opt.note !== false, alert: opt.alert !== false, platform: bridge.platform }) : null, sent = JSON.stringify(card) + mode + JSON.stringify(pick) + lang + isDark();
  useEffect(() => { const f = bridge.card || bridge.note; if (!card || !f) return; let off = false; (async () => { const flag = bridge.note ? await flagImage(card.c) : ""; off || f({ ...card, flag, colors: { ...now, css: undefined, sky: undefined } }); })().catch(() => {}); return () => { off = true; }; }, [sent]);
  useEffect(() => { bridge.icon && (bridge.platform === "android" || bridge.clip ? Promise.resolve({ k: pick.icon }) : drawIcon(pick.icon)).then((x) => bridge.icon(x)).catch(() => {}); }, [pick.icon]); // the icon of the app follows the chosen colors
  useEffect(() => { if (globalThis.oldEngine) toast(t("Update Android System WebView in Google Play, so that AcclineVPN looks right on this phone."), 0, 12000); }, []);
  useEffect(() => { bridge.onAct?.((a) => S.current.act?.(a)); }, []);
  // While the VPN is on, the ping of its place is taken again and again, and every page shows that same number.
  const [live, setLive] = useState(0); live_.current = live; const liveRef = useRef({}); liveRef.current = { here, ms: stat.ms || 0, st };
  // Through two servers or Tor the way there says nothing, so a small question goes all the way and back.
  const lane = useRef(null), through = async () => { const l = lane.current; if (!l || !bridge.trips) return 0; const x = (await bridge.trips(l, ["px-" + Math.max(0, S.current.best)], "1.1.1.1"))[0]; return x?.ms || 0; };
  const again_ = async () => { const { here: p, ms } = liveRef.current; if (!p) return 0; let v = 0; if (used.current[0]?.via) { try { v = await through(); } catch {} v = v || liveRef.current.ms || ms; if (v > 0 && liveRef.current.here === p) setLive(v); return v; } try { const o = await measure(inPlace(S.current.all, p)); v = o[p] ?? o[p.split("/")[0]] ?? 0; } catch {} v = v > 0 ? v : liveRef.current.ms || ms; if (v > 0 && liveRef.current.here === p) { setLive(v); setPings((q) => ({ ...q, [p]: v, ...(p.includes("/") && !(q[p.split("/")[0]] > 0) ? { [p.split("/")[0]]: v } : {}) })); } return v; };
  useEffect(() => { setLive(0); if (st !== "on" || !here) return; let off = false; (async () => { while (!off) { if (!document.hidden) await again_(); await sleep(9000); } })(); return () => { off = true; }; }, [st, here]);
  const metrics = async () => { try { return readMetrics(await bridge.metrics()); } catch { return null; } };
  const [ovpn, setOvpn] = useState(null);
  // A drop is told once, and taken back when the connection is there again. On Android the VPN service watches by itself,
  // also while the app is closed, so only the phone's own IKEv2 is told from here.
  const warned = useRef(""), warnAt = useRef(0), warn = (k, own) => { if (load("opt", {}).alert === false || !bridge.alert || (bridge.platform === "android" && !own) || warned.current === k) return; warned.current = k; warnAt.current = Date.now(); const w = alerts(); bridge.alert({ title: w[k], body: w[k + "2"] })?.catch?.(() => {}); };
  useEffect(() => { if ((st === "on" || st === "off") && warned.current) { const k = warned.current; warned.current = ""; if (st === "on" || k !== "end") setTimeout(() => warned.current || bridge.alert?.(null)?.catch?.(() => {}), st === "on" ? Math.max(0, 7000 - Date.now() + warnAt.current) : 0); } }, [st]);
  useEffect(() => { let i = 0; const f = () => { clearTimeout(i); i = setTimeout(() => navigator.onLine === false && S.current.st === "on" && warn("net"), 4000); }, g = () => { clearTimeout(i); if (warned.current === "net") { warned.current = ""; bridge.alert?.(null)?.catch?.(() => {}); } }; addEventListener("offline", f); addEventListener("online", g); return () => { removeEventListener("offline", f); removeEventListener("online", g); }; }, []);
  useEffect(() => { if (st === "on") save("live", 1); else if (st === "off" && load("ver", "") === __VERSION__) save("live", 0); if (st === "on" || sub) setTimeout(() => save("ver", __VERSION__), 4000); }, [st, !!sub]);
  const dialing = useRef(false); // the device is still signing in to its own VPN, which has to be called off as well
  const stopNative = async () => { if (nat.current || dialing.current) { nat.current = null; dialing.current = false; await bridge.ikev2?.stop().catch((e) => { if (bridge.clip || e.code === "STILL") throw e; }); } };
  const disconnect = async () => { const was = nat.current, half = bridge.clip && S.current.st === "connecting", id = ++run.current; setSt("off"); setStat({ up: 0, down: 0, best: -1 }); ending.current++; try { await (half ? bridge.ikev2.quiet() : stopNative()); } catch (e) { if (e.code === "STILL" && run.current === id) { if (was) adoptNative({ ...was, since }); bridge.clip ? setGuide("still") : toast(t(e.message), 1, 9000); } } finally { ending.current--; } await bridge.stop(); };
  const ending = useRef(0); // the VPN takes a moment to end, and until then it is still seen as on
  // On the Home Screen the VPN can also be switched in the iPhone's Settings, so the app follows whatever is connected.
  const [guide, setGuide] = useState(""), [more, setMore] = useState(() => load("more", null)), [other, setOther] = useState(null);
  useEffect(() => { if (bridge.clip && sheet === "proto") bridge.clip.more().then((m) => { setMore(m); save("more", m); }).catch(() => {}); }, [sheet]);
  // An iPhone keeps to its own VPN, so its server is told what was chosen here. It counts at once, without a new connection.
  const sentSet = JSON.stringify(forServer(opt)); useEffect(() => { if (!bridge.clip?.direct || load("set", "") === sentSet) return; const i = setTimeout(() => bridge.clip.tell(sentSet).then(() => save("set", sentSet)).catch((e) => toast(t(e.message), 1)), 500); return () => clearTimeout(i); }, [sentSet, st]);
  // Notifications on an iPhone come from the server, so they are asked for once and work while the app is closed.
  const [bell, setBell] = useState(() => !!load("bell", 0)), ring = async (v) => { try { v ? await bridge.clip.push(lang) : await bridge.clip.unpush(); setBell(v); save("bell", v ? 1 : 0); if (v) { setGuide(""); toast(t("Notifications are on")); } } catch (e) { if (e.code === "SETUP") setGuide("home"); else toast(t(e.message), 1, 7000); } };
  useEffect(() => { if (st !== "on" || !bridge.clip?.direct || bell || load("bellAsked", 0) || !bridge.clip.canPush()) return; const i = setTimeout(() => { save("bellAsked", 1); setGuide("bell"); }, 2500); return () => clearTimeout(i); }, [st]);
  const atOf = (s) => [s.country, s.city].filter((x) => x && x !== "??").join("/"), known = (s) => S.current.all.find((x) => x.native === "ikev2" && x.host === s.host) || { native: "ikev2", kind: "IKEv2", port: 500, ...s };
  const adoptNative = (x) => {
    const s = known(x), at = atOf(s); restart(false); nat.current = s; used.current = [{ c: s.country || "??", city: s.city, route: "ikev2", port: 500, kind: "IKEv2", host: s.host }]; prev.current = null; save("last", at);
    setStat({ up: 0, down: 0, best: 0 }); setSince(x.since || Date.now()); setErr(""); setSt("on"); if (load("sel", "auto") !== "auto" && inPlace(S.current.all, at).length) { setSel(at); save("sel", at); }
  };
  useEffect(() => {
    if (!bridge.clip || !sub) return; let busy = false, seen = 0;
    const f = async () => {
      if (document.hidden || busy || ending.current || S.current.st === "connecting") return; busy = true; const id = run.current;
      try { const s = await bridge.clip.now(); if (!bridge.ikev2.trying()) seen = 0; /* twice in a row, for someone else at the same address may be connecting */ if (run.current !== id || ending.current || S.current.st === "connecting") return;
        if (s && (S.current.st !== "on" || nat.current?.host !== s.host)) { adoptNative(s); setGuide(""); }
        else if (!s && S.current.st === "on") { nat.current = null; setSt("off"); setStat({ up: 0, down: 0, best: -1 }); }
        else if (!s && bridge.ikev2.trying() && ++seen > 1) { seen = 0; // the iPhone is connecting by itself or from its Settings, so this page says the same and waits with it
          const mine = ++run.current, ours = () => run.current === mine; setErr(""); setGuide(""); setSeek(1); setSt("connecting");
          for (let quiet = 0; ours() && quiet < 4; ) { await new Promise((r) => setTimeout(r, 900)); const x = await bridge.clip.now().catch(() => null); if (!ours()) return; if (x) return adoptNative(x); quiet = bridge.ikev2.trying() ? 0 : quiet + 1; }
          if (ours()) setSt("off");
        }
      } catch {} finally { busy = false; }
    }, i = setInterval(() => S.current.st !== "on" && f(), 2500), v = () => document.hidden || f(); document.addEventListener("visibilitychange", v); return () => { clearInterval(i); document.removeEventListener("visibilitychange", v); };
  }, [!!sub]);
  /** IKEv2 runs in the device's own VPN; OpenVPN opens in the OpenVPN app. */
  const connectNative = async (s) => {
    if (s.native === "openvpn") return setOvpn(s);
    if (!bridge.ikev2 && s.file) { toast(t("Allow the download, then install the profile in Settings. The VPN is then under Settings, VPN.")); return bridge.openUrl(s.file); }
    if (!bridge.ikev2) return toast(t("IKEv2 is not available on this device"), 1);
    const id = ++run.current, live = () => run.current === id; setSt("connecting"); setSeek(1); setErr(""); setStat({ up: 0, down: 0, best: -1 });
    for (let round = 0; live(); round++) try {
      if (!(await online())) { setSeek(-2); await calmDown(0, live); if (!live()) return; setSeek(1); }
      await bridge.stop().catch(() => {}); if (bridge.clip?.dead()) throw Object.assign(new Error({ limited: "Your data is used up", expired: "Your plan has ended", paused: "Paused for a few minutes: too many devices" }[bridge.clip.dead()] || "This plan is turned off"), { code: "PLAN" });
      if (!live()) return; dialing.current = !bridge.clip; const got = await bridge.ikev2.start(s, all.filter((x) => x.native === "ikev2")).finally(() => { if (live()) dialing.current = false; }); if (!live()) return;
      if (bridge.clip) { setGuide(""); adoptNative(got); navigator.vibrate?.(18); return; }
      restart(false); nat.current = s; used.current = [{ c: s.country || "??", city: s.city, route: "ikev2", port: 500, kind: "IKEv2", host: s.host }]; save("used", []);
      setStat({ up: 0, down: 0, best: 0 }); setSince(Date.now()); setSt("on"); navigator.vibrate?.(18); return;
    } catch (e) {
      if (!live()) return; const tick = e.code === "TICK"; if (tick && !round) setGuide(bridge.clip?.old() ? "profile" : "tick"); // shown once; it goes on trying behind it
      if (e.code && !tick) { setErr(t(e.message)); setSt("error"); return; }
      setSeek(-3); await calmDown(Math.min(12, 2 + 2 * round) * 1000, live); if (live()) setSeek(2);
    }
  };
  const [recent, setRecent] = useState(() => load("recent", [])), keepIn = (to) => { const h = used.current[0], at = to === "auto" ? [h?.c, h?.city].filter((x) => x && x !== "??").join("/") : to; if (at) setRecent((l) => { const n = remember(l, at); save("recent", n); return n; }); };
  /** Goes through sets of doors until one carries a real request. After a drop it keeps looking until told to stop. */
  const ident = useRef(""), tryEnd = useRef(0), stuck = useRef(false); useEffect(() => { stuck.current = false; }, [opt.whole]); // whole-computer protection did not get through here, so until it is switched on again only browsers are covered
  const connect = async (to = cur, o = { ...DEFAULTS, ...load("opt", {}) }, lost = false, wish = want) => {
    if (stuck.current && o.whole && !o.kill) o = { ...o, whole: false, sysProxy: true };
    const sp = modeOf(to).k, chained = sp === "double" || sp === "onion";
    if (sp) o = { ...o, game: "", ...(sp === "obf" ? { fragment: "all" } : sp === "onion" ? { bypass: false, quic: true } : {}) }; // what is chosen for Onion goes through it whole, Iranian sites as well
    if (sp && !inPlace(all, to).length) { ++run.current; await stopNative().catch(() => {}); await bridge.stop().catch(() => {}); setErr(t("This location is not available any more. Choose another one.")); setSt("error"); return; }
    const { list: base, proto: kind } = choice(all, to, wish), xr = base.filter((s) => !s.native), ms = (s) => { const c = s.country || "??", v = pings[s.city ? c + "/" + s.city : c] ?? pings[c]; return v > 0 ? v : 9e5; };
    if (!xr.length && (base.length || bridge.clip)) return connectNative([...base].sort((a, b) => ms(a) - ms(b))[0] || { native: "ikev2" });
    const id = ++run.current, live = () => run.current === id; setSt("connecting"); await stopNative().catch(() => {}); if (!live()) return; setSeek(lost ? 2 : 1); setErr(""); setStat({ up: 0, down: 0, best: -1 }); prev.current = null;
    const rest = () => lost || (o.whole && o.kill) || bridge.stop().catch(() => {}); // between two tries the normal internet works, unless it is to stay blocked
    const game = !!bridge.trips && GAMES[o.game], servers = preferRoute(xr, o.route), any = !game && o.route !== "auto" && servers.some((s, i) => s !== xr[i]), players = game && kind === "auto" ? inPlace(all, to).filter((s) => !s.native) : servers, players0 = inPlace(all, to).filter((s) => !s.native), title = placeName(to, true) + (kind === "auto" ? "" : " · " + kind);
    let geo = o.ads || o.bypass;
    const pass = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2), turbo = !game && o.turbo && !!bridge.race, alive = (m) => !!m && m.best >= 0;
    const attempt = async (doors, wait, backup = [], more = {}, good = alive) => {
      const start = async () => { const ports = await bridge.ports(o.port); if (!live()) throw new Error("replaced"); if (o.port && ports[0] !== o.port) toast(t("Port {0} is in use by another program, so {1} is used now.", o.port, ports[0])); restart(); return bridge.start(buildConfig(doors, { ...o, platform: bridge.platform, free: bridge.free, ports, geo, backup, ...more, race: more.race && ports[2] ? { port: ports[2], pass } : null }), title, { ...o, dnsIp: dnsIp(o), fresh: !lost }); };
      try { await start(); } catch (e) { if (!live() || e.code === "DENIED" || !geo) throw e; geo = false; await start(); toast(t("Some lists could not be loaded, so ads and Iranian sites are handled normally.")); }
      for (const at = Date.now(); live() && Date.now() - at < wait; await sleep(80)) { const m = await metrics(); if (good(m, Date.now() - at)) return m; }
      return null;
    };
    // On a computer the search has an Xray of its own, so that the connection itself is started only once.
    let deaf = !bridge.scout || !!game || (o.whole && o.kill), said = metrics;
    const look = async (doors, wait, more, good = alive) => {
      if (!deaf) try {
        said = async () => { try { return readMetrics(await bridge.scoutVars()); } catch { return null; } };
        await bridge.scout(scoutConfig(doors, { ...o, ports: await bridge.ports(0), ...more }));
        for (const at = Date.now(); live() && Date.now() - at < wait; await sleep(80)) { const m = await said(); if (good(m, Date.now() - at)) return m; }
        return null;
      } catch { if (!live()) return null; deaf = true; }
      said = metrics; return attempt(doors, wait, [], { ...more, race: !!game }, good);
    };
    const key = [to, kind, o.route, o.fragment || ""].join("|"), ends = sp === "double" ? exitsAt(all, to) : [], self = () => ident.current || (ident.current = newId());
    /** The ways that carried this place last time. */
    const before = () => {
      const w = lost || game ? null : load("win", {})[key]; if (!chained || !w) return recall(servers, w);
      const l = w.m.map((k) => k.split(">")), ins = recall(xr, { m: l.map((x) => x[0]), at: w.at })?.main; if (!ins) return null;
      if (sp === "onion") return { main: onion(ins, self()), backup: [] };
      const main = l.flatMap(([a, b]) => { const from = ins.find((d) => keyOf(d) === a), e = ends.find((x) => keyOf(x) === b); return from && e ? chain([from], [e]) : []; }); return main.length ? { main, backup: [] } : null;
    };
    /** Starts the connection itself with ways that answered. Null when it does not come up, "moved" when another attempt took over. */
    const enter = async (keep, backup, wait, how) => {
      const more = { ...how, lanes: turbo && keep.length > 1 && sp !== "onion", race: turbo || chained }, m = await attempt(keep, wait, backup, more); if (!m || !live()) return null;
      if (!bridge.reaches || (await bridge.reaches().catch(() => true))) return m;
      // The route works, but this computer's programs do not get into it. Once more from the start, then the other way of covering it.
      if (!live()) return null; setSeek(2); await bridge.stop().catch(() => {}); if (!live()) return null;
      const again = await attempt(keep, sp === "onion" ? 40000 : 9000, backup, more); if (!live()) return null; if (again && (await bridge.reaches().catch(() => true))) return again;
      if (!live()) return null;
      if (o.whole && !o.kill) { stuck.current = true; toast(t("Another program on this computer, such as a second VPN or an antivirus, blocks whole-computer protection. Your browsers are protected for now."), 1, 12000); connect(to, o, lost, wish); return "moved"; }
      if (again) toast(t("Another program on this computer, such as a second VPN or an antivirus, keeps your browsers out of the VPN. Close it and connect again."), 1, 12000);
      return again;
    };
    /** How long the ways from last time get: a few times what they needed then, for one of them may have been closed since. */
    const patience = (w) => (sp === "onion" ? 30000 : Math.min(chained ? 6000 : 3500, Math.max(chained ? 2500 : 1500, (w.ms || 700) * 4 + 700) + (o.whole ? 1200 : 0)));
    const done = (keep, backup, m, how, k) => {
      if (!game) { const was = load("plan", null); if (k && (was?.k !== k || Date.now() - was.at > 216e5)) save("plan", { k, at: Date.now() }); save("win", noteWin(load("win", {}), key, keep, backup, { k, cut: !!how.fragment, ms: m.delays[m.best] || 0 })); }
      used.current = keep.map(({ country: c, city, route, port, bridge: b, host, kind, own, through: v, tor }) => ({ c: c || "??", city, route, port, bridge: b, host, kind, own, ...(v ? { via: { c: v.country || "??", city: v.city, host: v.host, kind: v.kind, route: v.route, port: v.port, bridge: v.bridge, own: v.own }, tor: !!tor } : {}) })); save("used", used.current);
      setStat({ up: 0, down: 0, best: m.best }); lane.current = chained ? pass : null; setSince(Date.now()); setSt("on"); keepIn(to); navigator.vibrate?.(18);
      if (turbo && !chained && backup.length) compare(keep, backup, how, k);
    };
    /** Turbo: once connected, a short download through each kind of route shows which is really the fastest. The next connection starts with that one. */
    const compare = async (keep, backup, how, k) => {
      const old = load("fast", {}); if (Date.now() - (old[key]?.at || 0) < 216e5) return; await sleep(4000); if (!live()) return;
      const v = await bridge.race(pass, ["px-0", ...backup.map((_, i) => "bk-" + i)]).catch(() => []); if (!live() || !(v[0] > 0)) return;
      save("fast", { ...Object.fromEntries(Object.entries(old).filter(([, x]) => Date.now() - x.at < 216e5).slice(-20)), [key]: { at: Date.now() } });
      const i = v.indexOf(Math.max(...v)); if (i > 0 && v[i] > v[0] * 1.3) save("win", noteWin(load("win", {}), key, [backup[i - 1]], [keep[0], ...backup.filter((_, n) => n !== i - 1)].slice(0, 3), { k, cut: !!how.fragment }));
    };
    try {
      for (let round = 0; live(); round++) {
        let n = 0, near = false; const shut = new Set(), open = (l) => [...l.filter((d) => !shut.has(keyOf(d))), ...l.filter((d) => shut.has(keyOf(d)))]; if (!(await online())) { setSeek(-2); await calmDown(0, live); if (!live()) return; setSeek(1); }
        const old = round ? null : before(), was = old && load("win", {})[key];
        if (old) {
          const how = was.cut ? { fragment: "all" } : {}, m = await enter(old.main, old.backup, patience(was), how); if (!live() || m === "moved") return;
          if (m) return done(old.main, old.backup, m, how, was.k); setSeek(2);
          const l = load("doors", {}); for (const d of old.main) { const x = keyOf(d.through || d); shut.add(x); delete l[x]; } save("doors", l); // closed since then, so the search does not start with them
        }
        // The preferred kind of route first. If it is closed on this network, every other one.
        for (const plan of plans(any ? [servers, xr] : [servers], kind === "auto" ? asked(players0) : [], { fragment: o.fragment, last: game ? null : load("plan", null) })) for await (const doors of tries(plan.s, { first: game && !round && plan.k === "usual0" ? gameDoors(players, pings) : null, ping: bridge.ping, memory: load("doors", {}), pings, wide: plan.wide || (bridge.platform === "ios" ? 8 : 16), rounds: plan.rounds || (any && plan.s === servers ? 2 : 3) })) {
          const pool = plan.s, how = plan.more || {}, wait = (n ? 8000 : 6000) + Math.min(round, 3) * 1500; if (!live()) return; if (n++) setSeek(n);
          const told = () => { if (any && pool === xr) toast(t("Your preferred route is closed on this network, so another one is used."), 0, 6000); };
          if (chained) {
            // The ways in and whole chains are tried at once, so the first chain that answers ends the search. Nothing may leave through the first part alone.
            const plain = open(doors.filter((d) => d.kind !== "WireGuard")), heads = plain.length ? plain : doors, turn = tryEnd.current++, first = plain.slice(0, 10), out = waysOut(ends, turn, 3), one = out[0]?.srv;
            const link = (l, w, max) => (sp === "onion" ? onion(l.filter((d) => d.kind !== "WireGuard").slice(0, 3), self()) : chain(l.filter((d) => d.srv !== one).slice(0, 4), w, max)), chains = link(heads, out, 8), l = [...first, ...chains], late = sp === "onion" ? 45000 : 6000; if (!chains.length) continue;
            const works = (m) => chains.filter((_, i) => m.delays[first.length + i] > 0); let since_ = 0;
            let m = await look(l, late + wait, { ...how, hold: true }, (m, ms) => { if (!m) return false; if (works(m).length) return true; if (!since_ && m.best >= 0) { since_ = ms; near = true; setSeek(sp === "onion" ? -6 : -5); } return since_ ? ms - since_ > (sp === "onion" ? late : Math.min(late, Math.max(1500, since_ * 3))) : ms > wait; }); if (!live()) return; if (!m) continue;
            save("doors", learn(load("doors", {}), first, m.delays)); let keep;
            if (works(m).length) { await sleep(400); m = (live() && (await said())) || m; if (!live()) return; const ms = new Map(chains.map((c, i) => [c, m.delays[first.length + i]])); keep = works(m).sort((a, b) => ms.get(a) * weight(a.through) - ms.get(b) * weight(b.through)).slice(0, 4); }
            else if (m.best >= 0 && m.best < first.length) { const s = settle(first, first.map((_, i) => m.delays[i] || 0)); keep = link([...s.main, ...s.backup], waysOut(ends, turn, 4), 6); }
            if (!keep?.length) continue;
            const r = await enter(keep, [], sp === "onion" ? 60000 : 12000, how); if (!live() || r === "moved") return; if (!r) continue;
            tryEnd.current = turn; return done(keep, [], r, how, plan.k);
          }
          const from = Date.now(); let m = await look(doors, wait, how); if (!live()) return; if (!m) continue;
          // Others get a moment to answer too, as long as the first one needed about half of, then only the best kind of route is kept.
          await sleep(game ? 1200 : Math.min(800, Math.max(250, (Date.now() - from) / 2))); m = (live() && (await said())) || m; if (!live()) return;
          save("doors", learn(load("doors", {}), doors, m.delays)); let s = settle(doors, m.delays), best = null;
          if (game) {
            // Game mode: the same small question through every way that works, straight to where the game servers stand. The shortest round trip wins.
            setSeek(-4); const l = doors.map((_, i) => i).filter((i) => m.delays[i] > 0).sort((a, b) => m.delays[a] - m.delays[b]).slice(0, 12), r = await bridge.trips(pass, l.map((i) => "px-" + i), game[1]).catch(() => []); if (!live()) return;
            const by = l.map((i, k) => ({ i, x: r[k], f: feel(r[k]) })).filter((x) => x.f < Infinity).sort((a, b) => a.f - b.f);
            if (by.length) { const usual = by.find((x) => doors[x.i] === s.main[0]); best = { ms: by[0].x.ms, jitter: by[0].x.jitter, was: usual && usual.x.ms > by[0].x.ms ? usual.x.ms : 0, at: o.game }; s = { main: [doors[by[0].i]], backup: by[1] ? [doors[by[1].i]] : [] }; }
          }
          setPlay(best); if (!game) s.backup = [...s.backup, ...racers(doors, m.delays).map((i) => doors[i]).filter((d) => !s.main.includes(d) && !s.backup.includes(d))].slice(0, 3);
          const r = await enter(s.main, s.backup, 6000, how); if (!live() || r === "moved") return;
          if (r) { done(s.main, s.backup, r, how, plan.k); return told(); }
          // Alone they did not come up again, so all of them together.
          const a = await enter(doors, [], 8000, how); if (!live() || a === "moved") return; if (a) { done(doors, [], a, how, plan.k); return told(); }
        }
        if (near && sp === "double" && round === 1) toast(t("The first server cannot reach the second one right now. Another pair may work better."), 1, 9000);
        // It keeps trying until it works or the person stops it, a little slower each time.
        rest(); setSeek(-3); await calmDown(Math.min(12, 2 + 2 * round) * 1000, live); if (!live()) return; setSeek(2);
      }
    } catch (e) {
      if (live() && e.code === "DENIED" && o.whole) { // without the permission only this protection is left out, not every location
        const p = { ...o, whole: false, kill: false }; setOpt(p); save("opt", p); toast(t("Without your permission AcclineVPN cannot protect the whole computer, so that is off now."), 1, 7000); return connect(to, p, lost, wish);
      }
      if (!live()) return;
      if (e.code) { bridge.stop().catch(() => {}); setErr(t(e.message)); setSt("error"); return; } // something only the person can change, such as a permission
      rest(); setSeek(-3); await calmDown(4000, live); if (live()) return connect(to, o, lost, wish);
    }
  };
  useEffect(() => {
    if (st !== "on") return; let off = false, dead = 0;
    const told = (m, n, p) => { count(m.up, m.down); if (p) { const s = (n - p.n) / 1000; setStat({ up: (Math.max(0, m.up - p.up) * 8) / s / 1e6, down: (Math.max(0, m.down - p.down) * 8) / s / 1e6, best: m.best, ms: m.delays[m.best] || 0, tu: m.up, td: m.down, seen: true }); } prev.current = { ...m, n }; };
    const flow = async () => { const m = await metrics(); if (m && !off) told({ ...m, best: 0, delays: [Math.max(0, m.delays[0] || 0)] }, performance.now(), prev.current); }; // the system's own count for its VPN
    if (nat.current) { prev.current = null; // the device's own VPN: only watch whether it is still up
      (async () => { let miss = 0, away = 0; while (!off) { for (let i = 0; i < (bridge.clip ? 1 : 3) && !off; i++) { await sleep(1000); if (bridge.clip && document.hidden) { away = Date.now(); miss = 0; i--; continue; } if (bridge.ikev2.speed && !off) await flow(); } if (off) return; miss = (await bridge.ikev2.status().catch(() => true)) ? 0 : miss + 1; if (miss >= 4 && !off && bridge.clip) { nat.current = null; setSt("off"); setStat({ up: 0, down: 0, best: -1 }); setErr(""); toast(alerts().end2, 1, 7000); if (load("opt", {}).again !== false && Date.now() - away > 15000) S.current.connect(); /* off right after coming back: it was switched off in the iPhone's Settings, and stays off */ return; } if (miss >= 2 && !off && !bridge.clip) { warn("drop", true); await stopNative().catch(() => {}); if (!off) S.current.connect(); return; } } })();
      return () => { off = true; };
    }
    (async () => { while (!off) { { const m = await metrics(), n = performance.now(), p = prev.current; if (m && !off) {
      told(m, n, p); dead = m.best < 0 && !(p && m.down - p.down > 2000) && (await online()) ? dead || n : 0;
      if (dead && n - dead > (used.current[0]?.tor ? 45000 : 9000)) { warn(navigator.onLine === false ? "net" : "drop"); return S.current.connect(undefined, undefined, true); } // every route closed: look for a new one
    } } await sleep(document.hidden && !dead ? 5000 : 1000); } })();
    return () => { off = true; };
  }, [st]);
  // Before anyone asks: on a computer the best ways to the chosen place are looked for in the background, so that Connect is there at once.
  useEffect(() => {
    if (!bridge.scout || !sub || (st !== "off" && st !== "error") || modeOf(cur).k) return; let off = false;
    const i = setTimeout(async () => {
      const id = run.current, ok = () => !off && run.current === id, o = { ...DEFAULTS, ...load("opt", {}) }, { list, proto: kind } = choice(all, cur, want), xr = list.filter((s) => !s.native), servers = preferRoute(xr, o.route), key = [cur, kind, o.route, o.fragment || ""].join("|");
      if (!xr.length || (o.game && bridge.trips) || document.hidden || Date.now() - (load("win", {})[key]?.at || 0) < 36e5 || !(await online())) return;
      try {
        const doors = (await tries(servers, { ping: async () => [], memory: load("doors", {}), pings }).next()).value, said = async () => { try { return readMetrics(await bridge.scoutVars()); } catch { return null; } }; if (!ok() || !doors?.length) return;
        await bridge.scout(scoutConfig(doors, { ...o, ports: await bridge.ports(0) })); let m = null; for (const at = Date.now(); ok() && Date.now() - at < 9000; await sleep(200)) if ((m = await said())?.best >= 0) break;
        if (ok() && m?.best >= 0) { await sleep(900); m = (ok() && (await said())) || m; if (ok()) { save("doors", learn(load("doors", {}), doors, m.delays)); const s = settle(doors, m.delays); save("win", noteWin(load("win", {}), key, s.main, s.backup, { k: "usual0" })); } }
      } catch { /* the connection itself looks again */ } if (run.current === id) bridge.scoutEnd().catch(() => {});
    }, 2500);
    return () => { off = true; clearTimeout(i); };
  }, [st, cur, want, net, !!sub]);
  S.current.connect = connect;
  S.current.act = (a) => { if (a === "toggle") st === "on" || st === "connecting" ? disconnect() : connect(); else if (a === "settings" || a === "home") { setSheet(""); setP(a === "home" ? HOME : 2); } };
  const choose = (c) => { if (bridge.clip && !bridge.clip.direct) return pickHere(c); chooseAny(c); };
  /** A profile from before 2.17 leaves the choice of location to the iPhone's Settings. The new one is added once. */
  const pickHere = (c) => { const last = st === "on" ? here : load("last", ""); setP(HOME); if (c !== "auto" && last && c.split("|")[0] !== last && !(c.length === 2 && last.startsWith(c))) return setGuide("renew"); setSel(c); save("sel", c); if (st === "off" || st === "error") connect(c); };
  const chooseAny = (c, now) => { if (c !== cur) ident.current = ""; setSel(c); save("sel", c); setP(HOME); if (want !== "auto" && choice(all, c, want).proto === "auto") toast(t("{0} is not available in {1}, so Automatic is used there.", want, placeName(c))); if (now ? c !== cur || (st !== "on" && st !== "connecting") : c !== cur ? st === "on" || st === "connecting" || bridge.clip : bridge.clip && st !== "on" && st !== "connecting") connect(c); };
  const setProto = (k) => { const was = proto; setWant(k); save("proto", k); if (k !== was && (st === "on" || st === "connecting")) connect(cur, opt, false, k); };
  const option = (k) => (v) => { setOpt((p) => { const o = { ...p, [k]: v }; save("opt", o); return o; }); changed.current = true; }, again = () => force(Math.random());
  // Settings take effect at once: when a sheet closes after a change, a live connection is rebuilt with them.
  /** Switches the VPN off for a test and on again after it. */
  const pause = async (f) => { const was = S.current.st === "on" || S.current.st === "connecting"; if (was) await disconnect(); try { return await f(); } finally { if (was) connect(); } };
  const closeSheet = () => { setSheet(""); if (changed.current && !bridge.clip && (st === "on" || st === "connecting")) { connect(cur, { ...DEFAULTS, ...load("opt", {}) }); toast(t("Reconnecting with the new settings")); } changed.current = false; };
  closeRef.current = closeSheet;
  const putMine = (l) => { put({ ...sub, mine: l }); test({ ...sub, mine: l }); };
  if (!sub) return <Start clip={bridge.clipboard} learn={() => bridge.update?.check(updateSources(null)).then((x) => learnSupport(x?.support))} add={async (u, links, still) => { const s = links ? { url: "", servers: [], mine: links, title: "", used: 0, total: 0, expire: 0, hours: 1e6, at: Date.now(), app: 2 } : { ...(await fetchSub({ url: u }, supportOn())), app: 2 }; if (still && !still()) return; await closeSupport(); put(s); setSel("auto"); setP(HOME); test(s); }} />;
  const route = st === "on" && stat.best >= 0 ? used.current[stat.best] : null, real = cur === "auto" && route?.c ? route.c : cur, first = hop?.via, cls = (i) => "page " + (page === i ? "on" : i < page ? "l" : "r"), P = { all, recent, use: (c) => chooseAny(c, true), forget: () => { setRecent([]); save("recent", []); }, fresh: bridge.platform === "ios" ? null : () => { ident.current = ""; setSheet(""); setP(HOME); toast(t("A new path through the Tor network is being built.")); connect(cur); }, gs, sel: kindNow ? "" : code, here, proto, st, pings, choose, cur };
  return <><div class={"frame" + (page === HOME ? " at-home" : "")}><div class="stage">
    <Places cls={cls(0)} {...P} busy={busy || upd} test={() => { test(); update(true); }} />
    <Home net={net_} busy={!!sheet} check={() => setSheet("check")} cls={cls(HOME)} to={target} from={mine} {...{ st, seek, stat, since, err }} shown={page === HOME} top={newer(up) && up.state !== "loading" && later !== up.version && <UpdateBar u={up} go={() => setSheet("update")} later={() => setLater(up.version)} />} link={bridge.myIp && <LinkCard net={net_} st={st} ip={ip} proto={nat.current ? "IKEv2" : (hop?.tor ? "Onion · " : hop?.via ? t("Double") + " · " : "") + ((hop?.via || hop)?.kind || "")} route={routeName(hop)} ms={live || stat.ms || 0} fake={spot} tap={() => setSheet("details")} />} toggle={() => (st === "on" || st === "connecting" ? disconnect() : connect())}><div class="cards"><div class="chips"><button class="proto" onClick={() => setSheet("proto")}><span class="fl"><I n="proto" /></span><span class="grow"><small>{t("Protocol")}</small><b>{proto === "auto" ? t("Automatic") : <bdi>{proto}</bdi>}</b></span><I n="next" c="chev" /></button>{bridge.trips ? <button class={"proto turbo" + (opt.turbo || opt.game ? " on" : "")} aria-haspopup="dialog" onClick={() => setSheet("mode")}><span class="fl"><I n={opt.game ? "game" : "fast"} /></span><span class="grow"><small>{opt.game && st === "on" && play ? t("Game mode") : t("Mode")}</small><b>{opt.game ? (st === "on" && play ? <bdi>{N(play.ms)} ms</bdi> : t("Game")) : opt.turbo ? "Turbo" : t("Normal")}</b></span></button> : (!!bridge.race || bridge.clip?.direct) && <button class={"proto turbo" + (opt.turbo ? " on" : "")} aria-pressed={!!opt.turbo} onClick={() => { const o = { ...opt, turbo: !opt.turbo }; setOpt(o); save("opt", o); toast(t(!o.turbo ? "Turbo is off" : bridge.clip ? "Turbo is on: several routes at once" : "Turbo is on: routes are chosen by measured speed")); if (st === "on" && !bridge.clip) connect(cur, o); }}><span class="fl"><I n="fast" /></span><span class="grow"><small>Turbo</small><b>{t(opt.turbo ? "On" : "Off")}</b></span></button>}</div>{bridge.free && <div class="browse"><button class={"btn" + (st === "on" ? "" : " soft")} disabled={st !== "on"} onClick={() => bridge.browse().catch((e) => toast(e.message, 1))}>{t("Open the browser")}</button></div>}<PlaceField cur={cur} gs={gs} pings={pings} real={route?.c && route.c !== "??" ? route.c : ""} ms={live || (kindNow === "double" || kindNow === "onion" ? 0 : cur === "auto" ? pings[quickest(gs, pings)[0]] || 0 : pings[endOf(cur)] || pings[code])} open={() => setSheet("places")} /><UsageCard sub={sub} st={st} stat={stat} live={st === "on" && (!nat.current || !!stat.seen)} open={() => setSheet("usage")} /></div></Home>
    <div class={cls(2)}><header class="top"><div><h1>{t("Settings")}</h1><p class="sub">{sub.title || (sub.url ? t("Subscription") : t("Your own configs"))}</p></div>{sub.url && <button class={"ib" + (upd ? " busy" : "")} aria-label={t("Update now")} onClick={() => update()}><I n="refresh" /></button>}</header><div class="set">
      {sub.url && <PlanCard sub={sub} name={sub.title} shown={page === 2} open={() => setSheet("usage")} replace={bridge.clip ? null : () => setAsk("replace")} remove={() => setAsk("remove")} />}
      {bridge.clip ? <div class="card rows"><Row i="pin" a={t("Location")} b={placeName(here || cur)} go={() => setSheet("places")} /><Row i="proto" a={t("Protocol")} b={t("IKEv2 here, and the others in an app")} go={() => setSheet("proto")} /><Row i="bolt" a={t("Connection")} b={summary.conn(opt)} go={() => setSheet("conn")} />{bridge.clip.direct && <Row i="dns" a="DNS" b={summary.dns(opt)} go={() => setSheet("dns")} />}<Row i="fast" a={t("Use a shortcut instead")} b={bridge.clip.shortcut() ? t("On") : t("If the button doesn't start the VPN")} go={() => setGuide("short")} /><Row i="grid" a={t("Your plan and other devices")} b={t("Your link, and the apps for Android, Windows and Mac")} go={() => bridge.clip.safari()} /></div>
      : <><div class="card rows"><Row i="bolt" a={t("Connection")} b={summary.conn(opt)} go={() => setSheet("conn")} /><Row i="dns" a="DNS" b={summary.dns(opt)} go={() => setSheet("dns")} /><Row i="web" a={t("Websites")} b={summary.sites(opt)} go={() => setSheet("sites")} />{bridge.apps && <Row i="grid" a={t("Apps")} b={summary.apps(opt)} go={() => setSheet("apps")} />}{bridge.geo && !tv && <Row i="pin" a={t("Fake location")} b={bridge.geo.set ? (!geo.on ? t("Off") : geo.at === "vpn" ? t("Same as my VPN location") : placeName(geo.at)) : t("For websites that ask where you are")} go={() => setSheet("geo")} />}{bridge.update && <Row i="get" a={t("App updates")} b={updateLine(up) || t("Version") + " " + __VERSION__} go={() => setSheet("update")} />}</div>
      <Mine list={sub.mine || []} set={putMine} toast={toast} />
      {!sub.url && <button class="btn soft" onClick={() => setAsk("remove")}>{t("Remove all and start again")}</button>}</>}
      <div class="card rows"><Row i="safe" a={t("Connection check")} b={t("Finds out what is wrong when something doesn't work")} go={() => setSheet("check")} />{bridge.clip && bridge.update && <Row i="get" a={t("App updates")} b={updateLine(up) || t("Version") + " " + __VERSION__} go={() => setSheet("update")} />}</div>
      {bridge.clip?.direct && <div class="card list"><Toggle i="alert" v={bell} set={ring} a={t("Tell me when the connection is interrupted")} b={t("Also while AcclineVPN is closed")} /></div>}
      {(bridge.note || bridge.alert) && <div class="card list">{bridge.alert && <Toggle i="alert" v={opt.alert !== false} set={(v) => { const o = { ...opt, alert: v }; setOpt(o); save("opt", o); }} a={t("Tell me when the connection is interrupted")} b={t("A notification when the VPN drops or your internet is gone")} />}{bridge.note && <Toggle i="bell" v={opt.note !== false} set={(v) => { const o = { ...opt, note: v }; setOpt(o); save("opt", o); }} a={t("Show in notifications")} b={t("Location, IP address, speed and a disconnect button while you are connected")} />}</div>}
      {sub.told && <p class="mute small told"><I n="lock" /><span>{t("{0} counts how much data each site uses on your plan. It keeps the names of the sites for 30 days, but not the pages or what you do there.", (sub.title || "").replace(/\s*\(.*$/, "") || t("Your provider"))}</span></p>}
      <div class="card rows"><LooksRow mode={mode} pick={pick} dark={isDark()} go={() => setSheet("looks")} /></div>
      <div class="card pair"><span class="grow b">{t("Language")}</span><LangSeg set={(l) => { setLang(l); again(); }} /></div>
      {bridge.platform === "ios" && <Row i="lock" a={t("Your data")} b={t("What AcclineVPN stores and what your provider sees")} go={() => setSheet("data")} />}
      {bridge.free && <p class="mute small" style="padding:0 6px">{t("This free version covers its own browser. Apple allows a VPN for the whole phone only with a paid account.")}</p>}
      {["win32", "darwin", "linux"].includes(bridge.platform) && !opt.whole && <p class="mute small" style="padding:0 6px">{t("On this computer AcclineVPN covers browsers and apps that follow the system proxy.")}</p>}
      {bridge.wipe && <div class="card rows"><Row i="trash" a={t("Delete AcclineVPN")} b={t("With its VPN settings and everything else it added")} go={() => setAsk("wipe")} /></div>}
      <Maker />
</div></div>
    <div class={cls(3)}><Speed ping={st === "on" ? again_ : null} live={st === "on" ? live : 0} on={page === 3} label={() => (st === "on" && !bridge.free ? t("Through {0}", placeName(real, true)) : t("Without VPN"))} before={() => bridge.testRoute(st === "on")} after={() => bridge.testRoute(false)} /></div>
  </div><Tabs list={TABS} on={page} set={setP} /></div>
  <ModeSheet open={sheet === "mode"} close={closeSheet} o={opt} play={st === "on" ? play : null} set={(m) => { const o = { ...opt, ...m }; if (o.game === opt.game && o.turbo === opt.turbo) return; setOpt(o); save("opt", o); if (st === "on" || st === "connecting") connect(cur, o); }} />
  <ConnSheet open={sheet === "conn"} close={closeSheet} o={opt} set={option} /><DnsSheet open={sheet === "dns"} close={closeSheet} o={opt} set={option} /><AppsSheet open={sheet === "apps"} close={closeSheet} o={opt} set={option} />
  {bridge.clip && <MoreSheet p={other} m={more} close={() => setOther(null)} toast={toast} />}
  <ProtoSheet more={more} other={(p) => { closeSheet(); setOther(p); }} open={sheet === "proto"} close={closeSheet} all={all} at={cur} proto={proto} pick={(k) => { closeSheet(); setProto(k); }} again={bridge.platform === "darwin" ? (s) => { closeSheet(); bridge.ikev2.install(s, all.filter((x) => x.native === "ikev2")).catch((e) => toast(e.message, 1)); } : null} busy={upd} refresh={sub.url ? () => update() : null} />
  <PlaceSheet open={sheet === "places"} close={closeSheet} first={code} {...P} />
  <DetailsSheet net={net_} check={() => setSheet("check")} open={sheet === "details"} close={closeSheet} st={st} ip={ip} place={here} proto={nat.current ? "IKEv2" : (first || hop)?.kind || (proto === "auto" ? "" : proto)} route={routeName(first || hop)} host={nat.current?.host || hop?.host} via={first} tor={hop?.tor} fresh={hop?.tor ? P.fresh : null} since={since} stat={{ ...stat, ms: live || stat.ms }} native={!!nat.current && !stat.seen} toast={toast} />
  <CheckSheet open={sheet === "check"} close={closeSheet} ctx={{ st, ping: live, native: !!nat.current, sub, proto: nat.current ? "IKEv2" : hop?.kind || "", own: load("own", null) }} all={all} at={endOf(cur)} pause={pause} toast={toast} />
  <LooksSheet wear={() => { setSheet(""); setGuide("profile"); }} open={sheet === "looks"} close={closeSheet} mode={mode} pick={pick} dark={isDark()} choose={(k, d) => { setPalette(k, d); again(); }} auto={(v) => { setAuto(v); again(); }} />
  <UsageSheet open={sheet === "usage"} close={closeSheet} sub={sub} stat={stat} on={st === "on" && !!stat.seen} />
  <SitesSheet open={sheet === "sites"} close={closeSheet} o={opt} set={option} />
  {bridge.geo && <GeoSheet open={sheet === "geo"} close={closeSheet} geo={geo} set={setGeo} now={here} toast={toast} />}
  {bridge.update && <UpdateSheet open={sheet === "update"} close={closeSheet} u={up} check={checkUp} on={st === "on"} toast={toast} />}
  <DataSheet open={sheet === "data"} close={closeSheet} />
  {bridge.clip && <GuideSheet ring={() => ring(true)} kind={guide} close={() => setGuide("")}  set={(v) => (v === "short" ? setGuide("short") : (bridge.clip.setShortcut(v), again()))} />}
  <OvpnSheet s={ovpn} close={() => setOvpn(null)} toast={toast} />
  <Sheet open={ask === "wipe"} close={() => setAsk("")} title={t("Delete AcclineVPN from this computer?")}><p class="mute" style="margin-bottom:20px">{t(bridge.platform === "linux" ? "The VPN disconnects. The app and its settings are removed from this computer. Linux asks for your password once." : bridge.platform === "darwin" ? "The VPN disconnects. The app goes to the Trash, and its settings are deleted. If System Settings opens, remove the AcclineVPN profile there with the minus button." : "The VPN disconnects. The app, its VPN entries in Windows and its settings are deleted. Windows may ask for permission once.")}</p><div class="duo"><button class="btn soft" onClick={() => setAsk("")}>{t("Cancel")}</button><button class="btn red" onClick={async () => { setAsk(""); if (st !== "off") await disconnect(); bridge.wipe().catch((e) => toast(e.message, 1)); }}>{t("Delete")}</button></div></Sheet>
  <Sheet open={!!ask && ask !== "wipe"} close={() => setAsk("")} title={ask === "replace" ? t("Replace link") : t("Remove this subscription?")}><p class="mute" style="margin-bottom:20px">{t("You will need a subscription link to connect again.")}</p><div class="duo"><button class="btn soft" onClick={() => setAsk("")}>{t("Cancel")}</button><button class={"btn" + (ask === "replace" ? "" : " red")} onClick={async () => { setAsk(""); if (st !== "off") await disconnect(); setPings({}); setP(HOME); put(null); }}>{ask === "replace" ? t("Continue") : t("Remove")}</button></div></Sheet>
  {msg && <div class={"toast" + (msg.bad ? " bad" : "")} key={msg.k} role="status"><I n={msg.bad ? "alert" : "check"} /><span dir="auto">{msg.m}</span></div>}</>;
}
// The loading screen stays until the planet can be drawn (or there is none to wait for), and long enough to be seen.
const boot = document.getElementById("boot"); globalThis.booting = !!boot;
if (tv) startRemote();
const start = () => render(<App />, document.getElementById("app"));
if (!boot || globalThis.__fast) start(); else { if (bridge.clip) boot.style.setProperty("--k", 0.78); boot.classList.add("play"); requestAnimationFrame(() => requestAnimationFrame(start)); setTimeout(() => document.getElementById("app").firstChild || start(), 300); } // the motion has begun before the work does; a hidden window draws no frames
if (boot) { const from = performance.now(), i = setInterval(() => { const n = performance.now() - from, g = document.querySelector(".globe"); if (!document.getElementById("app").firstChild || n < (globalThis.__fast ? 0 : bridge.clip ? 1300 : 1750) || (g && g.children.length && !g.dataset.map && n < (bridge.clip ? 1700 : 4000) && !globalThis.oldEngine)) return; clearInterval(i); globalThis.booting = false; boot.classList.add("out"); setTimeout(() => boot.remove(), 620); }, 40); }
