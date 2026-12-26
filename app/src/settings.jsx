import { h, Fragment } from "preact";
import { useState, useEffect } from "preact/hooks";
import { t, N, lang, load, save } from "./i18n.js";
import { I, Seg, Sheet } from "./ui.jsx";
import { GAMES, DNS, LOCAL_DNS, dnsAddress, parseLink, countryOf, site } from "./engine.js";
import { bridge } from "./bridge.js";
import { LIGHT, DARK, colors } from "./palettes.js";

export const Toggle = ({ v, set, a, b, i }) => <button class="sw" role="switch" aria-checked={!!v} onClick={() => set(!v)}>{i && <span class="ri"><I n={i} /></span>}<span class="grow"><span class="b">{a}</span>{b && <><br /><span class="mute small">{b}</span></>}</span><span class="k" /></button>;
const Radios = ({ list, on, set }) => <div class="radios">{list.map(([v, n, note]) => <button key={v} class="rad" aria-pressed={on === v} onClick={() => set(v)}><i /><span class="grow"><span class="b">{n}</span>{note && <><br /><span class="mute small">{note}</span></>}</span></button>)}</div>;
const Group = ({ title, hint, children }) => <section class="grp"><h3>{title}</h3>{children}{hint && <p class="mute small hint">{hint}</p>}</section>;
export const Row = ({ i, a, b, go }) => <button class="row" onClick={go}><span class="ri"><I n={i} /></span><span class="grow"><span class="b">{a}</span><br /><span class="mute small one">{b}</span></span><I n="next" c="chev" /></button>;
const desktop = () => ["win32", "darwin", "linux"].includes(bridge.platform), phone = () => bridge.platform === "android";

export const ROUTES = () => [["auto", t("Fastest"), t("AcclineVPN chooses, and prefers direct REALITY")], ["tcp", t("Direct"), "VLESS + REALITY"], ["udp", "UDP", "Hysteria2"], ["cdn", t("Through a CDN"), t("Cloudflare or ArvanCloud. Slower, but hard to block")]];
export const summary = {
  sites: (o) => { const a = o.sitesVpn.length, b = o.sitesDirect.length; return a + b ? t("{0} always through the VPN, {1} never", N(a), N(b)) : t("Choose sites that always or never use the VPN"); },
  conn: (o) => bridge.clip ? [o.turbo && "Turbo", o.auto && t("Connects by itself"), o.ads && t("No ads"), o.quic && t("No QUIC")].filter(Boolean).join(", ") || t("Start, speed and ads") : [o.whole && t("Whole computer"), o.kill && o.whole && t("Kill switch"), o.game ? t("Game mode") : o.turbo && bridge.race && "Turbo", ROUTES().find((r) => r[0] === o.route)?.[1], o.quic && t("No QUIC"), o.fragment && t("Split greeting"), o.mux && "Mux"].filter(Boolean).join(", "),
  dns: (o) => bridge.clip ? (o.ads ? "AdGuard" : o.dns === "custom" ? o.dnsCustom || t("Custom") : DNS[o.dns]?.n) : (o.dns === "custom" ? o.dnsCustom || t("Custom") : DNS[o.dns]?.n) + " · " + { doh: "DoH", udp: "UDP", tcp: "TCP" }[o.dnsVia],
  apps: (o) => (o.appsMode === "off" || !o.apps.length ? t("Every app uses the VPN") : o.appsMode === "skip" ? t("{0} apps skip the VPN", N(o.apps.length)) : t("Only {0} apps use the VPN", N(o.apps.length))),
};

/** What the server does for an iPhone, and what the page can do by itself. */
function ClipConn({ open, close, o, set, direct }) {
  return <Sheet open={open} close={close} title={t("Connection")}>
    <Group title={t("Start")}><div class="card list"><Toggle v={o.auto} set={set("auto")} a={t("Connect when AcclineVPN opens")} /><Toggle v={o.again} set={set("again")} a={t("Reconnect by itself")} b={t("While AcclineVPN is open on the screen")} /></div></Group>
    {direct ? <><Group title={t("Speed")}><div class="card list"><Toggle v={o.turbo} set={set("turbo")} a="Turbo" b={t("Uses several routes to your location at once")} /><Toggle v={o.quic} set={set("quic")} a={t("Use TCP instead of QUIC")} b={t("Often faster where UDP is slowed down")} /></div></Group>
      <Group title={t("Traffic")}><div class="card list"><Toggle v={o.ads} set={set("ads")} a={t("Block ads and trackers")} b={t("Works in every app, through AdGuard's name server")} /></div></Group></> : <p class="mute small hint">{t("To change more here, add AcclineVPN to this iPhone once more from your plan's page.")}</p>}
    <p class="mute small hint">{t("The whole iPhone always uses the VPN. Choosing single apps or websites, a kill switch and a fake location need an app from the App Store.")}</p></Sheet>;
}

/** What the connection is best at: downloads, games, or neither. */
export function ModeSheet({ open, close, o, set, play }) {
  const m = o.game ? "game" : o.turbo ? "turbo" : "";
  return <Sheet open={open} close={close} title={t("Mode")}>
    <Radios list={[["turbo", "Turbo", t("The fastest downloads: the quickest route, and several connections at once")], ["game", t("Game mode"), t("The lowest ping: every route is measured, and the shortest one is used")], ["", t("Normal"), t("One steady route")]]} on={m} set={(v) => set(v === "game" ? { game: o.game || load("gameAt", "eu") } : { game: "", turbo: v === "turbo" })} />
    {o.game && <Group title={t("Where is the game's server?")} hint={t("Choose the region you pick in the game. With Fastest as your location, AcclineVPN also compares your locations.")}><Radios list={Object.entries(GAMES).map(([k, [n]]) => [k, t(n)])} on={o.game} set={(v) => { save("gameAt", v); set({ game: v }); }} /></Group>}
    {o.game && play && <div class="card gameres"><I n="game" /><span class="grow"><b><bdi>{N(play.ms)} ms</bdi></b><small>{play.was ? t("Measured to that region. The usual route has {0} ms.", N(play.was)) : t("Measured to that region. This is already your shortest route.")}</small></span></div>}</Sheet>;
}

/** Connection options. */
export function ConnSheet({ open, close, o, set }) {
  const [login, setLogin] = useState(false), [helper, setHelper] = useState(false);
  useEffect(() => { if (!open || !desktop()) return; bridge.login?.().then(setLogin).catch(() => {}); bridge.helperInstalled?.().then(setHelper).catch(() => {}); }, [open, o.whole]);
  if (bridge.clip) return <ClipConn {...{ open, close, o, set }} direct={bridge.clip.direct} />;
  return <Sheet open={open} close={close} title={t("Connection")}>
    {desktop() && <Group title={t("Protection")} hint={o.whole ? t("Your computer asks for permission once.") : ""}><div class="card list">
      <Toggle v={o.whole} set={set("whole")} a={t("Protect the whole computer")} b={t("Every app and game, not only browsers")} />
      <Toggle v={o.whole && o.kill} set={(v) => { if (v) set("whole")(true); set("kill")(v); }} a={t("Kill switch")} b={t("If the VPN drops, the internet stays blocked until it is back")} />
      {helper && !o.whole && <button class="sw" onClick={() => bridge.helperRemove().then(() => setHelper(false))}><span class="grow"><span class="b">{t("Remove the background helper")}</span><br /><span class="mute small">{t("It is used only to protect the whole computer")}</span></span></button>}</div></Group>}
    {bridge.race && !bridge.trips && <Group title={t("Speed")}><div class="card list"><Toggle v={o.turbo} set={set("turbo")} a="Turbo" b={t("Measures each route with a short download, takes the fastest and uses several connections at once. Uses up to 30 MB of data every few hours.")} /></div></Group>}
    <Group title={t("Start")}><div class="card list"><Toggle v={o.auto} set={set("auto")} a={t("Connect when AcclineVPN opens")} />{desktop() && bridge.login && <Toggle v={login} set={(v) => bridge.login(v).then(setLogin)} a={t("Open AcclineVPN when the computer starts")} />}</div></Group>
    <Group title={t("Preferred route")} hint={t("For Flux servers. If the chosen route is closed, AcclineVPN still uses another.")}><Radios list={ROUTES()} on={o.route} set={set("route")} /></Group>
    <Group title={t("Traffic")}><div class="card list"><Toggle v={o.bypass} set={set("bypass")} a={t("Open Iranian sites directly")} b={bridge.platform === "ios" ? t("Addresses that end in .ir") : t("Banks and local services keep working")} />{bridge.platform !== "ios" && <Toggle v={o.ads} set={set("ads")} a={t("Block ads and trackers")} b={t("Works in every app")} />}<Toggle v={o.quic} set={set("quic")} a={t("Use TCP instead of QUIC")} b={t("Often faster where UDP is slowed down")} /></div></Group>
    <Group title={t("Getting through filters")}><div class="card list"><Toggle v={o.fragment} set={set("fragment")} a={t("Split the TLS greeting")} b={t("Hides the site name from filters on Cloudflare routes")} /><Toggle v={o.mux} set={set("mux")} a={t("Share connections")} b={t("Fewer handshakes on Cloudflare routes (Mux)")} /></div></Group>
    {desktop() && <Group title={t("This computer")} hint={o.lan ? t("Other devices can use 'this computer's address' and port {0} as an HTTP or SOCKS proxy.", N(o.port || 0) === N(0) ? t("shown after connecting") : String(o.port)) : ""}><div class="card list">{!o.whole && <Toggle v={o.sysProxy} set={set("sysProxy")} a={t("Set as system proxy")} b={t("Turn off to use the proxy only in apps you set up yourself")} />}<Toggle v={o.lan} set={set("lan")} a={t("Allow devices on this network")} b={t("Share this connection with your phone or TV over Wi-Fi")} /><label class="inp"><span class="b">{t("Proxy port")}</span><input type="number" inputMode="numeric" min="1024" max="65535" placeholder={t("Automatic")} value={o.port || ""} onChange={(e) => set("port")(Math.min(65535, Math.max(0, +e.target.value || 0)))} /></label></div></Group>}
    {phone() && <Group title={t("Kill switch")} hint={t("In Android's settings, switch on Always-on VPN and Block connections without VPN. That is the strongest kill switch.")}><button class="btn soft" onClick={() => bridge.vpnSettings()}>{t("Open Android VPN settings")}</button></Group>}
  </Sheet>;
}

/** Name server options. */
export function DnsSheet({ open, close, o, set }) {
  const clip = !!bridge.clip, bad = o.dns === "custom" && (clip ? !/^(\d{1,3}\.){3}\d{1,3}$/.test(o.dnsCustom || "") : !dnsAddress(o));
  return <Sheet open={open} close={close} title={t("DNS")}>
    <Group title={t("Name server")} hint={clip && o.ads ? t("AdGuard is used while ads are blocked.") : t("Looks up website addresses through the VPN, so your provider cannot see or change them.")}><Radios list={[...Object.entries(DNS).map(([k, d]) => [k, d.n, d.note && t(d.note)]), ["custom", t("Custom")]]} on={o.dns} set={set("dns")} />
      {o.dns === "custom" && <label class="inp wide"><input class="ltr" placeholder={clip ? "1.1.1.1" : "1.1.1.1 / https://…/dns-query"} value={o.dnsCustom} onInput={(e) => set("dnsCustom")(e.target.value.trim())} />{bad && <span class="err">{t(clip ? "Enter an IPv4 address" : "Enter an IP address or an https:// address")}</span>}</label>}</Group>
    {!clip && <><Group title={t("Lookups travel as")} hint={t("DoH is encrypted and hardest to tamper with. UDP is the quickest.")}><Seg label={t("Lookups travel as")} list={[["doh", "DoH"], ["udp", "UDP"], ["tcp", "TCP"]]} on={o.dnsVia} set={set("dnsVia")} /></Group>
    {o.bypass && <Group title={t("For Iranian sites")} hint={t("Used only for sites that open directly, without the VPN.")}><Radios list={[...Object.entries(LOCAL_DNS).map(([k, d]) => [k, t(d.n), d.ip === "localhost" ? "" : d.ip]), ["custom", t("Custom")]]} on={o.local} set={set("local")} />
      {o.local === "custom" && <label class="inp wide"><input class="ltr" placeholder="178.22.122.100" value={o.localCustom} onInput={(e) => set("localCustom")(e.target.value.trim())} /></label>}</Group>}
    <Group title={t("Internet addresses")} hint={t("IPv6 only helps if your server has it. IPv4 alone is the most reliable.")}><Seg label={t("Internet addresses")} list={[["v4", "IPv4"], ["prefer4", t("Prefer IPv4")], ["both", "IPv4 + IPv6"]]} on={o.ip} set={set("ip")} /></Group></>}
  </Sheet>;
}

/** Which apps use the VPN, on Android. */
export function AppsSheet({ open, close, o, set }) {
  const [list, setList] = useState(null), [q, setQ] = useState("");
  useEffect(() => { if (open && !list) bridge.apps().then((l) => setList(l.sort((a, b) => a.name.localeCompare(b.name)))).catch(() => setList([])); }, [open]);
  const pick = new Set(o.apps), w = q.trim().toLowerCase(), shown = (list || []).filter((a) => (a.name + a.id).toLowerCase().includes(w));
  const flip = (id) => { const s = new Set(pick); s.has(id) ? s.delete(id) : s.add(id); set("apps")([...s]); };
  if (desktop() && !o.whole) return <Sheet open={open} close={close} title={t("Apps")}><p class="mute">{t("To choose apps, AcclineVPN must protect the whole computer. Without that, only browsers and apps that follow the system proxy use the VPN.")}</p><br /><button class="btn" onClick={() => set("whole")(true)}>{t("Protect the whole computer")}</button></Sheet>;
  return <Sheet open={open} close={close} title={t("Apps")}>
    <Seg label={t("Apps")} list={[["off", t("All apps")], ["skip", t("Skip chosen")], ["only", t("Only chosen")]]} on={o.appsMode} set={set("appsMode")} />
    <p class="mute small hint">{o.appsMode === "skip" ? t("Chosen apps connect without the VPN, for example banking apps.") : o.appsMode === "only" ? t("Only chosen apps use the VPN. Everything else connects normally.") : t("Every app uses the VPN.")}</p>
    {o.appsMode !== "off" && <><label class="search"><I n="find" /><input type="search" placeholder={t("Search apps")} value={q} onInput={(e) => setQ(e.target.value)} /></label>
      <div class="apps">{list === null ? <p class="mute">{t("Loading")}</p> : shown.map((a) => <button key={a.id} class="app" aria-pressed={pick.has(a.id)} onClick={() => flip(a.id)}><span class="grow"><span class="b one">{a.name}</span><br /><span class="mute small one ltr">{a.id}</span></span><i /></button>)}</div></>}
  </Sheet>;
}

/** Split tunneling by website. */
export function SitesSheet({ open, close, o, set }) {
  const [v, setV] = useState(""), [to, setTo] = useState("sitesVpn"), d = site(v), l = o[to], other = to === "sitesVpn" ? "sitesDirect" : "sitesVpn";
  const add = (e) => { e.preventDefault(); if (!d) return; set(to)([...new Set([...l, d])]); if (o[other].includes(d)) set(other)(o[other].filter((x) => x !== d)); setV(""); };
  return <Sheet open={open} close={close} title={t("Websites")}>
    <Seg label={t("Websites")} list={[["sitesVpn", t("Always through the VPN")], ["sitesDirect", t("Never through the VPN")]]} on={to} set={setTo} />
    <p class="mute small hint">{to === "sitesVpn" ? t("For sites that do not open because AcclineVPN treats them as Iranian and opens them directly.") : t("For banks and other sites that refuse foreign addresses.")}</p>
    <form class="siteadd" onSubmit={add}><input class="ltr" inputMode="url" autocapitalize="off" autocomplete="off" spellcheck={false} placeholder="example.com" aria-label={t("Website address")} value={v} onInput={(e) => setV(e.target.value)} /><button class="btn" disabled={!d}>{t("Add")}</button></form>
    {l.length > 0 && <div class="card list">{l.map((x) => <div class="siterow" key={x}><span class="grow ltr">{x}</span><button class="ib sm" aria-label={t("Remove {0}", x)} onClick={() => set(to)(l.filter((y) => y !== x))}><I n="x" /></button></div>)}</div>}
  </Sheet>;
}

/** Configs a person adds by hand, next to or instead of a subscription. */
export function Mine({ list, set, toast }) {
  const [open, setOpen] = useState(false), [text, setText] = useState(""), [err, setErr] = useState("");
  const add = () => {
    const l = text.split(/\s+/).map((x) => x.trim()).filter(Boolean), ok = l.filter((x) => parseLink(x));
    if (!ok.length) return setErr(t("No supported config found. Paste vless://, vmess://, trojan://, ss://, hysteria2:// or flux:// links."));
    set([...list, ...ok.filter((x) => !list.includes(x))]); setOpen(false); setText(""); toast(ok.length === 1 ? t("Config added") : t("{0} configs added", N(ok.length)));
  };
  return <><div class="card mine"><div class="pair"><span class="grow b">{t("Your own configs")}</span><button class="mini" onClick={() => { setErr(""); setOpen(true); }}>{t("Add")}</button></div>
    {list.length ? list.map((x) => { const s = parseLink(x); return <div class="cfg" key={x}><span class="grow"><span class="b one">{s?.name || x.slice(0, 30)}</span><br /><span class="mute small">{s?.kind}{s?.country ? "" : " · " + t("Other")}</span></span><button class="ib sm" aria-label={t("Remove")} onClick={() => set(list.filter((y) => y !== x))}><I n="x" /></button></div>; }) : <p class="mute small">{t("Paste config links from any provider. They appear among the locations.")}</p>}</div>
    <Sheet open={open} close={() => setOpen(false)} title={t("Add configs")}><textarea class="ltr paste" rows="5" placeholder="vless://…" value={text} onInput={(e) => { setText(e.target.value); setErr(""); }} /><p class="err">{err}</p><div class="duo"><button class="btn soft" onClick={async () => { try { setText(((text ? text + "\n" : "") + (await bridge.clipboard())).trim()); } catch {} }}>{t("Paste")}</button><button class="btn" onClick={add}>{t("Add")}</button></div></Sheet></>;
}
export { countryOf };

const copy = async (v, toast) => { try { await navigator.clipboard.writeText(v); } catch { const a = document.createElement("textarea"); a.value = v; document.body.append(a); a.select(); document.execCommand("copy"); a.remove(); } toast(t("Copied")); };
/** OpenVPN runs in the OpenVPN Connect app: AcclineVPN hands it the profile and shows the sign-in. */
export function OvpnSheet({ s, close, toast }) {
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    try {
      if (!s.file) throw new Error(t("Download the OpenVPN file from your subscription page."));
      const r = await bridge.fetchText(s.file); if (r.status !== 200) throw new Error(t("The file could not be downloaded. Try again."));
      await bridge.openProfile((s.host + "-" + s.proto + ".ovpn").replace(/[^\w.-]/g, "_"), r.body);
    } catch (e) { toast(e.message, 1); }
    setBusy(false);
  };
  return <Sheet open={!!s} close={close} title={s?.kind || ""}>{s && <>
    <p class="mute" style="margin-bottom:14px">{t("OpenVPN connects in the OpenVPN Connect app. AcclineVPN opens it with this server; sign in with:")}</p>
    <div class="card list"><div class="cfg"><span class="grow"><span class="mute small">{t("User name")}</span><br /><b class="ltr">{s.login}</b></span><button class="mini" onClick={() => copy(s.login, toast)}>{t("Copy")}</button></div><div class="cfg"><span class="grow"><span class="mute small">{t("Password")}</span><br /><b class="ltr">{s.pass}</b></span><button class="mini" onClick={() => copy(s.pass, toast)}>{t("Copy")}</button></div></div>
    <button class="btn" style="margin-top:16px" disabled={busy || !bridge.openProfile} onClick={open}>{busy ? t("Opening") : t("Open in OpenVPN Connect")}</button>
    <p class="mute small hint" style="margin-top:10px">{t("No OpenVPN Connect yet? Install it from Google Play, the App Store or openvpn.net first.")}</p></>}</Sheet>;
}

/** What happens to people's data. Apple wants VPN apps to say this before they are used, and it is only fair. */
export const DataNote = () => <div class="note"><p>{t("On this phone: AcclineVPN keeps your subscription link, settings and speed tests. It has no ads and no tracking, and sends no reports about you.")}</p><p>{t("Your provider: the server you connect to counts how much data you use, for your plan. Like any VPN, it can see which addresses you connect to, but not what is inside encrypted pages. It may count which sites use the most data. If it does that for you by name, Settings tells you.")}</p><p>{t("Speed tests use Cloudflare, which sees your IP address during a test.")}</p></div>;
export const DataSheet = ({ open, close }) => <Sheet open={open} close={close} title={t("Your data")}><DataNote /></Sheet>;

/** One palette: the planet in its colors, over the colors themselves. */
const LAND = "M10 40c3-9 12-14 19-13 6 1 5 6 1 8-5 3-3 8-8 10-5 1-6 7-12 6-3-1-1-7 0-11ZM41 25c8-1 17 3 22 10 4 6 5 13 1 14-6 1-5-6-11-7-6 0-7-4-11-7-4-2-5-9-1-10ZM36 48c4-2 10 0 10 5l-2 12H31c0-6 1-14 5-17Z";
const Swatch = ({ p, dark, on, set }) => { const c = colors(p, dark), [space, water, land, main, pop] = c.set, g = "g" + p.k, cloud = "h13a3.500 3.500 0 0 0 0-7 4.500 4.500 0 0 0-8.500-1.500 4.300 4.300 0 0 0-4.500 8.500Z"; return <button class="swatch" aria-pressed={on} onClick={set}><span class="pic" style={{ background: space }}><svg viewBox="0 0 80 58" aria-hidden="true"><defs><clipPath id={g}><circle cx="40" cy="52" r="33" /></clipPath></defs><circle cx="40" cy="52" r="33" fill={water} /><path d={LAND} fill={land} clip-path={`url(#${g})`} /><path d={"M7 37" + cloud} fill="#fff" /><path d={"M57 27" + cloud} fill="#fff" /><path d="M40 41c4.500-5 6-8 6-10.500a6 6 0 1 0-12 0c0 2.500 1.500 5.500 6 10.500Z" fill={pop} /><circle cx="40" cy="30.500" r="2.200" fill="#fff" /></svg><span class="strip">{[c.page, water, land, main, pop].map((x, i) => <i key={i} style={{ background: x }} />)}</span>{on && <span class="tick" style={{ background: c.deep, color: c.on }}><I n="check" /></span>}</span><span class="small one">{t(p.n)}</span></button>; };
/** One line in the settings, with the colors in use. */
export const LooksRow = ({ dark, pick, mode, go }) => { const p = (dark ? DARK : LIGHT).find((x) => x.k === pick[dark ? "dark" : "light"]) || LIGHT[0], c = colors(p, dark); return <button class="row" onClick={go} aria-haspopup="dialog"><span class="ri"><I n="brush" /></span><span class="grow"><span class="b">{t("Colors")}</span><br /><span class="mute small one">{t(p.n)}{mode === "auto" ? (lang === "fa" ? "، " : ", ") + t("follows my device") : ""}</span></span><span class="five" aria-hidden="true">{c.set.map((x, i) => <i key={i} style={{ background: x }} />)}</span><I n="next" c="chev" /></button>; };
/** All palettes, light and dark apart, in one sheet. A tap shows the colors at once, behind the sheet. */
export function LooksSheet({ open, close, mode, pick, dark, choose, auto, wear }) {
  const [tab, setTab] = useState(dark ? "d" : "l"), d = tab === "d"; useEffect(() => { if (open) setTab(dark ? "d" : "l"); }, [open]);
  return <Sheet open={open} close={close} title={t("Colors")} c="tall"><Seg label={t("Colors")} list={[["l", t("Light colors")], ["d", t("Dark colors")]]} on={tab} set={setTab} />
    <div class="swatches" key={tab}>{(d ? DARK : LIGHT).map((p) => <Swatch key={p.k} p={p} dark={d} on={(mode === "auto" || dark === d) && pick[d ? "dark" : "light"] === p.k} set={() => choose(p.k, d)} />)}</div>
    {wear && bridge.clip?.worn && pick.icon !== bridge.clip.worn && <button class="card wear" onClick={wear}><img src={"icon.png?c=" + pick.icon} alt="" /><span class="grow"><b>{t("Give the app icon this color")}</b><br /><span class="mute small">{t("Your iPhone asks you to install the profile once. Your location and settings stay.")}</span></span><I n="next" /></button>}
    <div class="card list" style="margin-top:18px"><Toggle v={mode === "auto"} set={(v) => { auto(v); }} a={t("Follow my device")} b={t("Your light colors by day and your dark colors at night")} /></div></Sheet>;
}
