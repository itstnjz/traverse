import { h, Fragment } from "preact";
import { useEffect, useState } from "preact/hooks";
import maps from "./maps.json";
import { t, N, country, city, placeName, lang, KINDNAME } from "./i18n.js";
import { I, Sheet } from "./ui.jsx";
import { bridge } from "./bridge.js";
import { elsewhere } from "./clip-more.jsx";
import { Flags, Recent, Specials, Special } from "./special.jsx"; import { modeOf, endOf } from "./special.js";
import { PROTOCOLS, inPlace, citiesIn } from "./engine.js";
const Shape = ({ c }) => (maps[c] ? <svg class="map" viewBox="-2 -2 104 104" aria-hidden="true"><path d={maps[c]} /></svg> : <I n="bolt" c="map bolt" />);
/** One scale for every ping in the app. */
export const tone = (ms) => (ms < 0 ? "no" : ms < 110 ? "good" : ms < 220 ? "fair" : "slow");
export const Flag = ({ c }) => (c === "auto" || c === "??" ? <span class="fl"><I n="bolt" /></span> : <img class="fl" src={`flags/${c}.svg`} alt="" draggable={false} />);
const TINT = ["violet", "green", "yellow", "blue", "rose"];
export const Card = ({ c, flag, i = 0, on, st, ms, pick, sub }) => <button class={"place " + TINT[i % 5] + (on ? " on" : "")} aria-pressed={on} onClick={pick}><span class="r"><Flag c={flag || c} />{on && (st === "on" || st === "connecting") ? <span class={"badge " + st}><i />{t(st === "on" ? "Connected" : "Connecting")}</span> : ms ? <span class={"badge " + tone(ms)}><i />{ms < 0 ? t("No answer") : <span class="ltr">{N(ms)} ms</span>}</span> : null}</span><Shape c={c} /><span class="w"><small>{sub || t("Location")}</small><b>{c === "auto" ? t("Fastest") : country(c)}</b></span></button>;

/** The countries that answer, the quickest first. */
export const quickest = (gs, pings) => gs.map((g) => g.code).filter((c) => pings[c] > 0 && maps[c]).sort((a, b) => pings[a] - pings[b]);
/** The chosen location on the home screen, as one field: its flag, and at the end the three quickest others. A tap opens the list. */
export function PlaceField({ cur, real, ms, gs, pings, open }) {
  const m = modeOf(cur); if (m.k) return <button class="field-at" onClick={open} aria-haspopup="dialog"><Flags at={cur} auto={real} /><span class="grow"><small>{t(KINDNAME[m.k])}</small><b>{m.k !== "double" && m.at === "auto" ? (real ? country(real) : t("Fastest")) : placeName(cur)}</b></span>{ms && m.k !== "double" ? <span class={"badge " + tone(ms)}><i />{ms < 0 ? t("No answer") : <span class="ltr">{N(ms)} ms</span>}</span> : null}<I n="next" c={"chev" + (lang === "fa" ? " flip" : "")} /></button>;
  const auto = cur === "auto", fast = quickest(gs, pings), c = auto ? real || fast[0] || "auto" : cur.split("/")[0].split("|")[0], next = fast.filter((x) => x !== c).slice(0, 3);
  return <button class="field-at" onClick={open} aria-haspopup="dialog"><Flag c={c} /><span class="grow"><small>{auto ? (c === "auto" ? t("Location") : country(c)) : cur.includes("/") ? country(c) : t("Location")}</small><b>{auto ? t("Fastest") : cur.includes("/") ? placeName(cur) : country(c)}</b></span>
    {ms ? <span class={"badge " + tone(ms)}><i />{ms < 0 ? t("No answer") : <span class="ltr">{N(ms)} ms</span>}</span> : null}{next.length > 0 && <span class="trio3" aria-hidden="true">{next.map((x) => <img key={x} src={`flags/${x}.svg`} alt="" />)}</span>}<I n="next" c={"chev" + (lang === "fa" ? " flip" : "")} /></button>;
}

/* The different servers of a country. Links through Cloudflare or the device's own VPN are other ways into the same ones. */
const hosts = (g) => [...new Set(g.list.filter((s) => !s.native && !["ws", "httpupgrade", "grpc"].includes(s.out?.streamSettings?.network)).map((s) => s.host))], kinds = (g) => new Set(g.list.map((s) => s.kind)).size;
function List({ gs, sel, cur, here, st, pings, choose, sheet, first, all, recent, forget, fresh, use, leave = () => {} }) {
  const [kind, setKind] = useState("");
  const [q, setQ] = useState(""), [open, setOpen] = useState(null), ms = (g) => (here && here.startsWith(g.code) && pings[here]) || pings[g.code] || 0, w = q.trim().toLowerCase();
  const hit = (x) => x.toLowerCase().includes(w), cities = (g) => citiesIn(g.list), rank = (v) => (v > 0 ? v : 9e5);
  const l = gs.map((g, i) => ({ g, i: i + 1 })).filter(({ g }) => hit(country(g.code) + g.code) || cities(g).some((c) => hit(c + city(c)))).sort((a, b) => (b.g.code === first) - (a.g.code === first) || rank(ms(a.g)) - rank(ms(b.g)));
  const n = gs.reduce((x, g) => x + cities(g).length, 0), sub = (g) => (cities(g).length > 1 ? t("{0} cities", N(cities(g).length)) : cities(g).length ? city(cities(g)[0]) : hosts(g).length > 1 ? t("{0} servers", N(hosts(g).length)) : bridge.ext ? t("Location") : kinds(g) > 1 ? t("{0} protocols", N(kinds(g))) : t("1 protocol"));
  // What can be chosen inside a country: its cities, or its separate servers when it has no cities.
  const inside = (g) => (cities(g).length > 1 ? cities(g).map((c) => [g.code + "/" + c, city(c), pings[g.code + "/" + c] || 0]).sort((a, b) => rank(a[2]) - rank(b[2])) : !cities(g).length && hosts(g).length > 1 ? hosts(g).map((h, i) => [g.code + "|" + h, t("Server {0}", N(i + 1)), 0, h]) : []);
  // A search for a city shows that city, and choosing the card goes straight to it.
  const found = (g) => (w && !hit(country(g.code) + g.code) ? cities(g).filter((c) => hit(c + city(c))) : []);
  const choices = open && <div class="radios">{[[open.code, cities(open).length > 1 ? t("Fastest city") : t("Fastest in this country"), 0, t("AcclineVPN picks the quickest of these")], ...inside(open)].map(([k, a, v, b]) => <button key={k} class="rad" role="radio" aria-checked={cur === k} aria-pressed={cur === k} onClick={() => { setOpen(null); choose(k); }}><i /><span class="grow"><span class="b">{a}</span>{b && <><br /><span class="mute small one">{b}</span></>}</span>{v !== 0 && <span class={"ms " + (v < 0 ? "no" : v < 110 ? "good" : v < 220 ? "fair" : "slow")}>{v < 0 ? t("No answer") : <span class="ltr">{N(v)} ms</span>}</span>}</button>)}</div>;
  const special = kind && <Special k={kind} {...{ all, cur, pings, st, fresh }} choose={(c) => { setKind(""); leave(); use(c); }} />;
  if (sheet && kind) return <><button class="backto" onClick={() => setKind("")}><I n="next" c={lang === "fa" ? "" : "flip"} />{t("All locations")}</button><div class="inco"><span class="fl"><I n={kind} /></span><b>{t(KINDNAME[kind])}</b></div>{special}</>;
  if (sheet && open) return <><button class="backto" onClick={() => setOpen(null)}><I n="next" c={lang === "fa" ? "" : "flip"} />{t("All locations")}</button><div class="inco"><Flag c={open.code} /><b>{country(open.code)}</b></div>{choices}</>;
  return <>{(sheet || gs.length > 5 || n > 8) && <label class="search"><I n="find" /><input type="search" placeholder={t(n ? "Search countries and cities" : "Search countries")} aria-label={t(n ? "Search countries and cities" : "Search countries")} value={q} onInput={(e) => setQ(e.target.value)} /></label>}
    {!w && !bridge.clip && !bridge.ext && <><Recent {...{ all, cur, st }} choose={(c) => { leave(); use(c); }} list={recent} clear={forget} /><Specials all={all} cur={cur} go={setKind} /><h3 class="sh3">{t("All countries")}</h3></>}
    <div class="grid">{!w && !bridge.ext && <Card c="auto" flag={cur === "auto" && here ? here.split("/")[0] : quickest(gs, pings)[0]} on={cur === "auto"} st={st} sub={t("Always the quickest")} pick={() => choose("auto")} />}{l.map(({ g, i }) => <Card key={g.code} c={g.code} i={i} on={sel === g.code} st={st} ms={found(g).length === 1 ? pings[g.code + "/" + found(g)[0]] || ms(g) : ms(g)} sub={found(g).length ? found(g).map(city).join(", ") : sel === g.code && cur.includes("/") ? placeName(cur) : sub(g)} pick={() => (found(g).length === 1 ? choose(g.code + "/" + found(g)[0]) : inside(g).length ? setOpen(g) : choose(g.code))} />)}</div>
    {!sheet && <Sheet open={!!kind} close={() => setKind("")} title={kind ? t(KINDNAME[kind]) : ""} c="tall">{special}</Sheet>}{!sheet && <Sheet open={!!open} close={() => setOpen(null)} title={open ? country(open.code) : ""}>{choices}</Sheet>}{!l.length && <p class="mute" style="padding:24px 4px">{t("No match")}</p>}</>;
}
export function Places({ cls, test, busy, ...p }) {
  const n = p.gs.reduce((x, g) => x + citiesIn(g.list).length, 0);
  return <div class={cls}><header class="top"><div><h1>{t("Locations")}</h1><p class="sub">{p.gs.length === 1 ? t("1 country") : t("{0} countries", N(p.gs.length))}{n > p.gs.length ? (lang === "fa" ? "، " : ", ") + t("{0} cities", N(n)) : ""}</p></div><button class={"ib" + (busy ? " busy" : "")} aria-label={t("Test pings")} onClick={test}><I n="refresh" /></button></header><List {...p} /></div>;
}
/** The same cards over the home screen. The chosen country comes first. */
export function PlaceSheet({ open, close, first, choose, ...p }) {
  const [k, setK] = useState(0); useEffect(() => { const i = setTimeout(() => setK((x) => x + 1), open ? 0 : k ? 600 : 900); if (open && k) clearTimeout(i); return () => clearTimeout(i); }, [open]); // built while nobody waits for it, so that the sheet opens without a hitch
  return <Sheet open={open} close={close} title={t("Choose a location")} c="tall">{k > 0 && <List key={k} {...p} sheet first={first} leave={close} choose={(c) => { close(); choose(c); }} />}</Sheet>;
}

/** One list of protocols for every country. What the chosen country does not have cannot be picked. */
export function ProtoSheet({ more, other, open, close, all, at, proto, pick, refresh, busy, again }) {
  const here = inPlace(all, at), has = (l, k) => l.some((s) => s.kind === k), list = PROTOCOLS.filter((p) => (p.core && !bridge.clip) || has(all, p.k)), place = at === "auto" ? "" : placeName(at, true), ike = here.find((s) => s.native === "ikev2");
  const row = (k, a, b, ok = true) => <button key={k} class="rad" role="radio" aria-checked={proto === k} aria-pressed={proto === k} disabled={!ok} onClick={() => pick(k)}><i /><span class="grow"><span class="b">{a}</span><br /><span class="mute small">{b}</span></span></button>;
  const rows = (vpn) => list.filter((p) => !!p.vpn === vpn).map((p) => { const ok = has(here, p.k); return row(p.k, <span class="ltr">{p.k}</span>, ok ? t(p.d) : has(all, p.k) ? t("Not available in {0}", place) : t("Not in your subscription"), ok); });
  return <Sheet open={open} close={close} title={t("Protocol")}><div role="radiogroup" aria-label={t("Protocol")}><div class="radios">{row("auto", t("Automatic"), t("AcclineVPN finds the fastest open route"))}</div>
    {!bridge.clip && <div class="grp"><div class="radios">{rows(false)}</div></div>}<div class="grp"><h3>{t("Classic VPN")}</h3><div class="radios">{rows(true)}</div></div>
    {bridge.clip && <div class="grp"><h3>{t("In another app")}</h3>{more ? <div class="radios">{elsewhere(more).map((p) => <button key={p.k} class="rad" onClick={() => other(p)}><span class="grow"><span class="b ltr">{p.k}</span><br /><span class="mute small">{t(p.d)}</span></span><I n="next" c={"chev" + (lang === "fa" ? " flip" : "")} /></button>)}</div> : <p class="mute small">{t("Loading")}</p>}
      <p class="mute small hint">{t("Apple allows only IKEv2 without an App Store app. The others open in one, with your plan already in it.")}</p></div>}</div>
    {again && ike && <div class="nope"><p class="mute small">{t("macOS asks once to install the VPN profile. After that AcclineVPN switches IKEv2 on and off by itself.")}</p><button class="btn soft" onClick={() => again(ike)}>{t("Install the IKEv2 profile again")}</button></div>}
    {refresh && list.some((p) => !has(all, p.k)) && <div class="nope"><p class="mute small">{t("Added a protocol in the panel? Refresh to see it here.")}</p><button class="btn soft" disabled={busy} onClick={refresh}>{busy ? t("Refreshing") : t("Refresh subscription")}</button></div>}</Sheet>;
}
