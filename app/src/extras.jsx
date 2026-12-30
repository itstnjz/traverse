// The person's IP address, the fake location and updates of the app.
import { h, Fragment } from "preact";
import { useEffect, useState } from "preact/hooks";
import { t, N, lang, country, city, placeName, size, mbps } from "./i18n.js";
import { I, Sheet } from "./ui.jsx";
import { Toggle } from "./settings.jsx";
import { bridge } from "./bridge.js";
import { GEO } from "./geo.js";

/** What Cloudflare's trace page says about a connection: its address and country. */
export const readTrace = (s) => { const g = (k) => (String(s).match(new RegExp("^" + k + "=(.+)$", "m")) || [])[1]?.trim(), ip = g("ip"), c = g("loc"); return ip && /^[\da-fA-F.:]{3,45}$/.test(ip) ? { ip, c: /^[A-Z]{2}$/.test(c || "") && c !== "XX" ? c : "" } : null; };

const plain = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(), TABLE = {};
const places = (c) => (TABLE[c] ||= (GEO[c] || "").split(";").filter(Boolean).map((x) => { const [n, la, lo] = x.split("|"); return { c, n, lat: +la, lon: +lo }; }));
/** Coordinates of "DE/Berlin" or "DE". A city that is not in the table counts as its country's best-known one. */
export const geoPoint = (at) => { const [c, n] = (at || "").split("/"), l = places(c); return (n && l.find((p) => plain(p.n) === plain(n))) || l[0] || null; };
const found = (q) => { const w = plain(q.trim()); if (!w) return []; const a = [], b = []; for (const c in GEO) { const inC = [country(c), c].some((x) => plain(x).startsWith(w)); for (const p of places(c)) { if ([p.n, city(p.n)].some((x) => plain(x).startsWith(w))) a.push(p); else if (inC) b.push(p); } } return [...a, ...b].slice(0, 40); };

export function GeoSheet({ open, close, geo, set, now, toast }) {
  const [q, setQ] = useState(""), [s, setS] = useState(null), phone = !!bridge.geo?.set, look = () => phone && bridge.geo.status().then(setS).catch(() => {});
  useEffect(() => { if (!open) return; setQ(""); look(); const b = () => document.hidden || look(), i = setInterval(b, 1500); document.addEventListener("visibilitychange", b); return () => { clearInterval(i); document.removeEventListener("visibilitychange", b); }; }, [open]);
  const own = geo.at !== "vpn", hit = found(q), at = own ? geo.at : now;
  const browser = async () => { const p = geoPoint(at); if (!p) return toast(t("Connect first, or choose a city."), 1); try { await bridge.geo.open({ lat: p.lat, lon: p.lon }); } catch (e) { toast(t(e.message), 1); } };
  return <Sheet open={open} close={close} title={t("Fake location")}>
    <p class="mute">{phone ? t("Apps that ask for your GPS location get the place you choose here instead of the real one.") : t("Websites that ask for your location get the place you choose here. Computers let no program change this for every app, so it works in a browser window that AcclineVPN opens.")}</p>
    {phone && s && !s.allowed ? <section class="grp"><h3>{t("Set up once")}</h3><ol class="steps">{!s.developer && <li>{t("Open About phone and tap Build number seven times. This switches on Developer options.")}</li>}<li>{t("In Developer options, tap Select mock location app and choose AcclineVPN.")}</li><li>{t("Come back here.")}</li></ol><button class="btn" onClick={() => bridge.geo.settings()}>{t(s.developer ? "Open Developer options" : "Open About phone")}</button></section>
    : <>{phone && <div class="card list" style="margin-top:14px"><Toggle v={geo.on} set={(v) => set({ ...geo, on: v })} a={t("Fake location")} b={!geo.on ? t("Off") : at ? t("Now: {0}", placeName(at)) : t("Starts when you connect")} /></div>}
      <section class="grp"><h3>{t("Place")}</h3><div class="radios"><button class="rad" aria-pressed={!own} onClick={() => set({ ...geo, at: "vpn" })}><i /><span class="grow"><span class="b">{t("Same as my VPN location")}</span><br /><span class="mute small">{now ? placeName(now) : t("Changes by itself when you switch location")}</span></span></button>{own && <button class="rad" aria-pressed="true"><i /><span class="grow"><span class="b">{placeName(geo.at)}</span><br /><span class="mute small">{country(geo.at.slice(0, 2))}</span></span></button>}</div>
        <label class="search"><I n="find" /><input type="search" placeholder={t("Search any city or country")} value={q} onInput={(e) => setQ(e.target.value)} /></label>
        {q.trim() && <div class="apps">{hit.map((p) => <button key={p.c + p.n} class="app" onClick={() => { set({ on: phone || geo.on, at: p.c + "/" + p.n }); setQ(""); }}><img class="fl s" src={`flags/${p.c}.svg`} alt="" /><span class="grow"><span class="b one">{city(p.n)}</span><br /><span class="mute small one">{country(p.c)}</span></span></button>)}{!hit.length && <p class="mute">{t("No match")}</p>}</div>}</section>
      {!phone && <button class="btn" onClick={browser}>{t("Open the browser")}</button>}
      <p class="mute small hint">{phone ? t("Some apps, such as banks and games, can notice a fake location and refuse to work. Switch it off for them.") : t("It opens Chrome or Edge with its own separate profile. Your usual browser stays as it is.")}</p></>}
  </Sheet>;
}

/** Where updates come from: the person's own panel first, then GitHub. */
export const updateSources = (sub) => [...new Set([sub?.last, sub?.url, ...(sub?.homes || []).filter((h) => !h.pin).map((h) => h.u)].filter(Boolean).map((u) => u.split(/[?#]/)[0].replace(/\/+$/, "") + "/app/")), "https://raw.githubusercontent.com/itstnjz/traverse/apps/"];
export const newer = (u) => !!u && ["found", "loading", "ready", "installing"].includes(u.state);
export const updateLine = (u) => (!u ? "" : u.state === "loading" ? (u.paused ? t("Paused at {0}%, waiting for the internet", N(u.p)) : t("Downloading {0}", u.version) + " " + N(u.p) + "%") : u.state === "installing" ? t("Installing {0}", u.version) : newer(u) ? (u.profile ? t("VPN settings changed") : t("Version {0} is ready", u.version)) : t("You have the newest version"));
export const UpdateBar = ({ u, go, later }) => <div class="upbar" role="status"><span class="ri"><I n="get" /></span><span class="grow"><b>{u.profile ? t("VPN settings changed") : t("Version {0}", u.version)}</b></span><button class="mini" onClick={go}>{t("Update")}</button><button class="ib sm" aria-label={t("Later")} onClick={later}><I n="x" /></button></div>;
export function UpdateSheet({ open, close, u, check, on, toast }) {
  const [busy, setBusy] = useState(false); if (!u) return <Sheet open={false} close={close} title="" />;
  let n = u.notes; try { if (typeof n === "string") n = JSON.parse(n); } catch {} const text = (n && typeof n === "object" ? n[lang] || n.en : n) || "", some = newer(u);
  const look = async (auto) => { setBusy(true); try { await check(auto); } catch {} setBusy(false); };
  return <Sheet open={open} close={close} title={some ? (u.profile ? t("VPN settings changed") : t("Version {0}", u.version)) : t("App updates")}>
    {!(some && u.profile) && <p class="mute">{some ? (u.state === "loading" ? updateLine(u) : u.state === "installing" ? t(bridge.geo?.set ? "Android may ask you to confirm. Then open AcclineVPN again." : "AcclineVPN closes and opens again by itself.") : t("You have version {0}.", __VERSION__)) : t("You have version {0}.", __VERSION__) + (u.state === "none" ? " " + t("You have the newest version") + "." : "")}</p>}
    {some && u.profile && <p class="note" style="margin-top:12px">{t("The VPN settings on this iPhone are from before a change. Installing them again takes a minute and keeps your location and settings.")}</p>}
    {some && text && <ul class="steps">{text.split("\n").filter(Boolean).map((x) => <li key={x}>{x}</li>)}</ul>}
    {u.state === "loading" && <div class={"meter up" + (u.paused ? " wait" : "")}><i style={{ transform: `scaleX(${u.p / 100})` }} /></div>}
    {u.error && <p class="err">{t(u.error)}</p>}
    {some && u.allowed === false && <p class="note" style="margin-top:12px">{t("Android asks once: switch on Allow from this source for AcclineVPN, then come back. Later updates need nothing from you.")}</p>}
    {some ? <><button class="btn" style="margin-top:16px" disabled={u.state === "loading" || u.state === "installing"} onClick={() => bridge.update.install().catch((e) => toast(t(e.message), 1))}>{t(u.profile ? "Show me how" : u.state === "ready" ? "Install now" : u.state === "installing" ? "Installing" : u.state === "loading" ? (u.paused ? "Paused" : "Downloading") : "Download and install")}</button>{on && (!bridge.clip || u.profile) && <p class="mute small hint">{t("The VPN disconnects for a moment while it installs.")}</p>}</>
      : <button class="btn soft" style="margin-top:16px" disabled={busy} onClick={() => look()}>{busy ? t("Checking") : t("Check for updates")}</button>}
    <div class="card list" style="margin-top:14px"><Toggle v={u.auto} set={(v) => look(v)} a={t("Update by itself")} b={bridge.platform === "win32" || bridge.platform === "darwin" ? t("Downloads new versions and installs them when you close AcclineVPN") : bridge.platform === "linux" ? t("Downloads new versions by itself. Installing one asks for your password.") : bridge.clip ? t("Loads the newest version when you open AcclineVPN") : t("Downloads new versions and installs them while the VPN is off")} /></div>
  </Sheet>;
}

const span = (s) => { const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return h ? t("{0} h {1} min", N(h), N(m)) : m ? t("{0} min", N(m)) : t("{0} s", N(Math.floor(s))); };
/** The current connection: what matters at a glance, and the rest behind one tap. */
export function DetailsSheet({ check, open, close, st, ip, place, proto, route, host, since, stat, native, net, toast, via, tor, fresh }) {
  const [, tick] = useState(0), [more, setMore] = useState(false); useEffect(() => { if (!open || st !== "on") return; const i = setInterval(() => tick(Date.now()), 1000); return () => clearInterval(i); }, [open, st]); useEffect(() => { if (open) setMore(false); }, [open]);
  const on = st === "on", put = async (x) => { try { await navigator.clipboard.writeText(x); toast(t("Copied")); } catch {} }, c = ip?.c || (on && place ? place.slice(0, 2) : "");
  const place2 = (x) => [x.city && city(x.city), x.c !== "??" && country(x.c)].filter(Boolean).join(lang === "fa" ? "، " : ", "), rest = [["Route", route], ...(via && !tor ? [["First server", place2(via) + " " + via.host]] : []), [via && !tor ? "Second server" : "Server", host, 1], ...(tor ? [["Then", t("Tor network")]] : []), ...(native ? [] : [["Downloaded", size(stat.td || 0), 1], ["Uploaded", size(stat.tu || 0), 1]]), place && ip?.c && !place.startsWith(ip.c) && ["Country of this IP", country(ip.c)]].filter((x) => x && x[1]);
  return <Sheet open={open} close={close} title={t("Connection details")} c="det">
    <button class="card who2" onClick={() => ip && put(ip.ip)} aria-label={ip ? t("Copy the IP address") + ", " + ip.ip : undefined}>{c && net ? <img src={`flags/${c}.svg`} alt="" /> : <span class="fl"><I n={net ? "globe" : "nonet"} /></span>}<span class="grow"><small>{t(on ? "VPN IP address" : "Your IP address")}</small><b class="ltr">{!net ? t("No internet") : ip ? ip.ip : "…"}</b><small class="one">{on && place ? placeName(place) : ip?.c ? country(ip.c) : ""}</small></span>{ip && net && <I n="copy" />}</button>
    <p class={"stateline " + (on && net ? "ok" : "no")}><I n={on && net ? "safe" : "unsafe"} /><span>{t(!net ? "Turn on Wi-Fi or mobile data." : on ? (tor ? "Websites see the address of a Tor server, not yours." : via ? "Websites see the address of the second server." : "Websites see the address of the VPN server.") : "Websites see your real address.")}</span></p>
    {on && net && <div class="card trio"><div><I n="down2" /><b class="ltr">{native ? "–" : mbps(stat.down)}</b><small>Mbps</small></div><div><I n="up2" /><b class="ltr">{native ? "–" : mbps(stat.up)}</b><small>Mbps</small></div><div><I n="ping" /><b class="ltr">{stat.ms > 0 ? N(stat.ms) : "–"}</b><small>ms</small></div></div>}
    {on && <dl class="facts card"><div><dt>{t("Protocol")}</dt><dd class="ltr">{proto}</dd></div><div><dt>{t("Connected for")}</dt><dd>{span((Date.now() - since) / 1000)}</dd></div>{more && rest.map(([k, v, l]) => <div key={k}><dt>{t(k)}</dt><dd class={l ? "ltr" : ""}>{v}</dd></div>)}{!more && rest.length > 0 && <button class="morebtn" onClick={() => setMore(true)}>{t("More details")}<I n="next" /></button>}</dl>}
    {fresh && <button class="btn soft" onClick={fresh}><I n="refresh" />{t("New identity")}</button>}{check && <button class="btn soft" onClick={check}><I n="safe" />{t("Connection check")}</button>}</Sheet>;
}
