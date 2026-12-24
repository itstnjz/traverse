import { h, Fragment } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import maps from "./maps.json";
import { t, N, country, city, placeName, lang } from "./i18n.js";
import { I, Sheet } from "./ui.jsx";
import { PROTOCOLS, inPlace, citiesIn } from "./engine.js";
const Shape = ({ c }) => (maps[c] ? <svg class="map" viewBox="-2 -2 104 104" aria-hidden="true"><path d={maps[c]} /></svg> : <svg class="map bolt" viewBox="0 0 24 24" aria-hidden="true"><path d="M13.700 1.900 4.300 12.800c-.6.700-.1 1.800.8 1.800h5.100l-1.100 7c-.2 1 1.100 1.600 1.800.8l8.900-11.200c.6-.7.1-1.800-.8-1.800h-4.800l1.300-6.700c.2-1-1.100-1.600-1.800-.8Z" /></svg>);
export const Flag = ({ c }) => (c === "auto" || c === "??" ? <span class="fl"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.700 1.900 4.300 12.800c-.6.700-.1 1.800.8 1.800h5.100l-1.100 7c-.2 1 1.100 1.600 1.800.8l8.900-11.200c.6-.7.1-1.800-.8-1.800h-4.800l1.300-6.700c.2-1-1.100-1.600-1.800-.8Z" /></svg></span> : <img class="fl" src={`flags/${c}.svg`} alt="" draggable={false} />);
const TINT = ["violet", "green", "yellow", "blue", "rose"];
export const Card = ({ c, i = 0, on, st, ms, pick, sub, el }) => <button ref={el} class={"place " + TINT[i % 5] + (on ? " on" : "")} aria-pressed={on} onClick={pick}><span class="r"><Flag c={c} />{on && (st === "on" || st === "connecting") ? <span class={"badge " + st}><i />{t(st === "on" ? "Connected" : "Connecting")}</span> : ms ? <span class={"badge " + (ms < 0 ? "no" : ms < 110 ? "good" : ms < 220 ? "fair" : "slow")}><i />{ms < 0 ? t("No answer") : <span class="ltr">{N(ms)} ms</span>}</span> : null}</span><Shape c={c} /><span class="w"><small>{sub || t("Location")}</small><b>{c === "auto" ? t("Fastest") : country(c)}</b></span></button>;

/* The row of countries under the connect button. */
export function Rail({ gs, sel, cur, proto, st, pings, tap, shown, real }) {
  const box = useRef(), here = useRef(), drag = useRef(null), first = useRef(true), n = gs.map((g, i) => ({ code: g.code, i: i + 1 })), auto = { code: "auto", i: 0 }, list = n.length > 2 ? [n[n.length - 1], auto, ...n.slice(0, -1)] : [auto, ...n];
  useEffect(() => { if (!shown || !here.current) return; const b = box.current, c = here.current, q = b.getBoundingClientRect(), r = c.getBoundingClientRect(); b.scrollBy({ left: r.left + r.width / 2 - q.left - q.width / 2, behavior: first.current ? "auto" : "smooth" }); first.current = false; }, [sel, shown, gs.length]);
  // A mouse can drag the row too. Moving it does not count as choosing a country.
  const down = (e) => { if (e.pointerType === "mouse") drag.current = { x: e.clientX, at: box.current.scrollLeft, far: false }; }, move = (e) => { const d = drag.current; if (!d || !e.buttons) return; if (Math.abs(e.clientX - d.x) > 5) { d.far = true; box.current.classList.add("drag"); } if (d.far) box.current.scrollLeft = d.at - (e.clientX - d.x); }, up = () => { box.current.classList.remove("drag"); setTimeout(() => (drag.current = null)); };
  return <div class="rail" ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} onClickCapture={(e) => { if (drag.current?.far) { e.stopPropagation(); e.preventDefault(); } }} onWheel={(e) => { if (!e.deltaX && e.deltaY) box.current.scrollLeft += e.deltaY; }}>{list.map((g) => <Card key={g.code} el={sel === g.code ? here : undefined} c={g.code} i={g.i} on={sel === g.code} st={st} sub={g.code === "auto" && real ? country(real) : g.code === sel ? [cur.includes("/") ? placeName(cur) : "", proto !== "auto" ? proto : ""].filter(Boolean).join(", ") || undefined : undefined} ms={g.code === "auto" ? 0 : pings[g.code]} pick={() => tap(g.code)} />)}</div>;
}

/* The different servers of a country. Links through Cloudflare or the device's own VPN are other ways into the same ones. */
const hosts = (g) => [...new Set(g.list.filter((s) => !s.native && !["ws", "httpupgrade", "grpc"].includes(s.out?.streamSettings?.network)).map((s) => s.host))], kinds = (g) => new Set(g.list.map((s) => s.kind)).size;
function List({ gs, sel, cur, st, pings, choose, sheet, first }) {
  const [q, setQ] = useState(""), [open, setOpen] = useState(null), ms = (g) => pings[g.code] || 0, w = q.trim().toLowerCase();
  const hit = (x) => x.toLowerCase().includes(w), cities = (g) => citiesIn(g.list), rank = (v) => (v > 0 ? v : 9e5);
  const l = gs.map((g, i) => ({ g, i: i + 1 })).filter(({ g }) => hit(country(g.code) + g.code) || cities(g).some((c) => hit(c + city(c)))).sort((a, b) => (b.g.code === first) - (a.g.code === first) || rank(ms(a.g)) - rank(ms(b.g)));
  const n = gs.reduce((x, g) => x + cities(g).length, 0), sub = (g) => (cities(g).length > 1 ? t("{0} cities", N(cities(g).length)) : cities(g).length ? city(cities(g)[0]) : hosts(g).length > 1 ? t("{0} servers", N(hosts(g).length)) : kinds(g) > 1 ? t("{0} protocols", N(kinds(g))) : t("1 protocol"));
  // What can be chosen inside a country: its cities, or its separate servers when it has no cities.
  const inside = (g) => (cities(g).length > 1 ? cities(g).map((c) => [g.code + "/" + c, city(c), pings[g.code + "/" + c] || 0]).sort((a, b) => rank(a[2]) - rank(b[2])) : !cities(g).length && hosts(g).length > 1 ? hosts(g).map((h, i) => [g.code + "|" + h, t("Server {0}", N(i + 1)), 0, h]) : []);
  // A search for a city shows that city, and choosing the card goes straight to it.
  const found = (g) => (w && !hit(country(g.code) + g.code) ? cities(g).filter((c) => hit(c + city(c))) : []);
  const choices = open && <div class="radios">{[[open.code, cities(open).length > 1 ? t("Fastest city") : t("Fastest in this country"), 0, t("Traverse picks the quickest of these")], ...inside(open)].map(([k, a, v, b]) => <button key={k} class="rad" role="radio" aria-checked={cur === k} aria-pressed={cur === k} onClick={() => { setOpen(null); choose(k); }}><i /><span class="grow"><span class="b">{a}</span>{b && <><br /><span class="mute small one">{b}</span></>}</span>{v !== 0 && <span class={"ms " + (v < 0 ? "no" : v < 110 ? "good" : v < 220 ? "fair" : "slow")}>{v < 0 ? t("No answer") : <span class="ltr">{N(v)} ms</span>}</span>}</button>)}</div>;
  if (sheet && open) return <><button class="backto" onClick={() => setOpen(null)}><I n="next" c={lang === "fa" ? "" : "flip"} />{t("All locations")}</button><div class="inco"><Flag c={open.code} /><b>{country(open.code)}</b></div>{choices}</>;
  return <>{(sheet || gs.length > 5 || n > 8) && <label class="search"><I n="find" /><input type="search" placeholder={t(n ? "Search countries and cities" : "Search countries")} aria-label={t(n ? "Search countries and cities" : "Search countries")} value={q} onInput={(e) => setQ(e.target.value)} /></label>}
    <div class="grid">{!w && <Card c="auto" on={sel === "auto"} st={st} sub={t("Always the quickest")} pick={() => choose("auto")} />}{l.map(({ g, i }) => <Card key={g.code} c={g.code} i={i} on={sel === g.code} st={st} ms={found(g).length === 1 ? pings[g.code + "/" + found(g)[0]] || ms(g) : ms(g)} sub={found(g).length ? found(g).map(city).join(", ") : sel === g.code && cur.includes("/") ? placeName(cur) : sub(g)} pick={() => (found(g).length === 1 ? choose(g.code + "/" + found(g)[0]) : inside(g).length ? setOpen(g) : choose(g.code))} />)}</div>
    {!sheet && <Sheet open={!!open} close={() => setOpen(null)} title={open ? country(open.code) : ""}>{choices}</Sheet>}{!l.length && <p class="mute" style="padding:24px 4px">{t("No match")}</p>}</>;
}
export function Places({ cls, test, busy, ...p }) {
  const n = p.gs.reduce((x, g) => x + citiesIn(g.list).length, 0);
  return <div class={cls}><header class="top"><div><h1>{t("Locations")}</h1><p class="sub">{p.gs.length === 1 ? t("1 country") : t("{0} countries", N(p.gs.length))}{n > p.gs.length ? ", " + t("{0} cities", N(n)) : ""}</p></div><button class={"ib" + (busy ? " busy" : "")} aria-label={t("Test pings")} onClick={test}><I n="refresh" /></button></header><List {...p} /></div>;
}
/** The same cards over the home screen. The country that was tapped comes first. */
export function PlaceSheet({ open, close, first, choose, ...p }) {
  const [k, setK] = useState(0); useEffect(() => { if (open) setK(k + 1); }, [open]);
  return <Sheet open={open} close={close} title={t("Choose a location")} c="tall">{k > 0 && <List key={k} {...p} sheet first={first} choose={(c) => { close(); choose(c); }} />}</Sheet>;
}

/** One list of protocols for every country. What the chosen country does not have cannot be picked. */
export function ProtoSheet({ open, close, all, at, proto, pick, refresh, busy, again }) {
  const here = inPlace(all, at), has = (l, k) => l.some((s) => s.kind === k), list = PROTOCOLS.filter((p) => p.core || has(all, p.k)), place = at === "auto" ? "" : placeName(at), ike = here.find((s) => s.native === "ikev2");
  const row = (k, a, b, ok = true) => <button key={k} class="rad" role="radio" aria-checked={proto === k} aria-pressed={proto === k} disabled={!ok} onClick={() => pick(k)}><i /><span class="grow"><span class="b">{a}</span><br /><span class="mute small">{b}</span></span></button>;
  const rows = (vpn) => list.filter((p) => !!p.vpn === vpn).map((p) => { const ok = has(here, p.k); return row(p.k, <span class="ltr">{p.k}</span>, ok ? t(p.d) : has(all, p.k) ? t("Not available in {0}", place) : t("Not in your subscription"), ok); });
  return <Sheet open={open} close={close} title={t("Protocol")}><div role="radiogroup" aria-label={t("Protocol")}><div class="radios">{row("auto", t("Automatic"), t("Traverse finds the fastest open route"))}</div>
    <div class="grp"><div class="radios">{rows(false)}</div></div><div class="grp"><h3>{t("Classic VPN")}</h3><div class="radios">{rows(true)}</div></div></div>
    {again && ike && <div class="nope"><p class="mute small">{t("macOS lets only System Settings switch IKEv2 on and off. Traverse opens the page for you.")}</p><button class="btn soft" onClick={() => again(ike)}>{t("Install the IKEv2 profile again")}</button></div>}
    {refresh && list.some((p) => !has(all, p.k)) && <div class="nope"><p class="mute small">{t("Added a protocol in the panel? Refresh to see it here.")}</p><button class="btn soft" disabled={busy} onClick={refresh}>{busy ? t("Refreshing") : t("Refresh subscription")}</button></div>}</Sheet>;
}
