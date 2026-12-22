import { h } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import maps from "./maps.json";
import { t, N, country } from "./i18n.js";
import { I, Sheet } from "./ui.jsx";
import { skey } from "./engine.js";
const Shape = ({ c }) => (maps[c] ? <svg class="map" viewBox="-2 -2 104 104" aria-hidden="true"><path d={maps[c]} /></svg> : <svg class="map bolt" viewBox="0 0 24 24" aria-hidden="true"><path d="M13.700 1.900 4.300 12.800c-.6.700-.1 1.800.8 1.800h5.100l-1.100 7c-.2 1 1.100 1.600 1.800.8l8.900-11.200c.6-.7.1-1.800-.8-1.800h-4.800l1.300-6.700c.2-1-1.100-1.600-1.800-.8Z" /></svg>);
const Flag = ({ c }) => (c === "auto" || c === "??" ? <span class="fl"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.700 1.900 4.300 12.800c-.6.700-.1 1.800.8 1.800h5.100l-1.100 7c-.2 1 1.100 1.600 1.800.8l8.900-11.200c.6-.7.1-1.800-.8-1.800h-4.800l1.300-6.700c.2-1-1.100-1.600-1.800-.8Z" /></svg></span> : <img class="fl" src={`flags/${c}.svg`} alt="" draggable={false} />);
const TINT = ["violet", "green", "yellow", "blue", "rose"];
export const Card = ({ c, i = 0, on, st, ms, pick, sub, el }) => <button ref={el} class={"place " + TINT[i % 5] + (on ? " on" : "")} aria-pressed={on} onClick={pick}><span class="r"><Flag c={c} />{on && (st === "on" || st === "connecting") ? <span class={"badge " + st}><i />{t(st === "on" ? "Connected" : "Connecting")}</span> : ms ? <span class={"badge " + (ms < 0 ? "no" : ms < 110 ? "good" : ms < 220 ? "fair" : "slow")}><i />{ms < 0 ? t("No answer") : <span class="ltr">{N(ms)} ms</span>}</span> : null}</span><Shape c={c} /><span class="w"><small>{sub || t("Location")}</small><b>{c === "auto" ? t("Fastest") : country(c)}</b></span></button>;

/* The row of countries under the connect button. */
export function Rail({ gs, sel, one, st, pings, choose, shown, real }) {
  const box = useRef(), cur = useRef(), drag = useRef(null), first = useRef(true), n = gs.map((g, i) => ({ code: g.code, i: i + 1 })), auto = { code: "auto", i: 0 }, list = n.length > 2 ? [n[n.length - 1], auto, ...n.slice(0, -1)] : [auto, ...n];
  useEffect(() => { if (!shown || !cur.current) return; const b = box.current, c = cur.current, q = b.getBoundingClientRect(), r = c.getBoundingClientRect(); b.scrollBy({ left: r.left + r.width / 2 - q.left - q.width / 2, behavior: first.current ? "auto" : "smooth" }); first.current = false; }, [sel, shown, gs.length]);
  // A mouse can drag the row too. Moving it does not count as choosing a country.
  const down = (e) => { if (e.pointerType === "mouse") drag.current = { x: e.clientX, at: box.current.scrollLeft, far: false }; }, move = (e) => { const d = drag.current; if (!d || !e.buttons) return; if (Math.abs(e.clientX - d.x) > 5) { d.far = true; box.current.classList.add("drag"); } if (d.far) box.current.scrollLeft = d.at - (e.clientX - d.x); }, up = () => { box.current.classList.remove("drag"); setTimeout(() => (drag.current = null)); };
  return <div class="rail" ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} onClickCapture={(e) => { if (drag.current?.far) { e.stopPropagation(); e.preventDefault(); } }} onWheel={(e) => { if (!e.deltaX && e.deltaY) box.current.scrollLeft += e.deltaY; }}>{list.map((g) => <Card key={g.code} el={sel === g.code ? cur : undefined} c={g.code} i={g.i} on={sel === g.code} st={st} sub={g.code === "auto" && real ? country(real) : one && g.code === sel ? one.kind : undefined} ms={g.code === "auto" ? 0 : pings[g.code]} pick={() => choose(g.code)} />)}</div>;
}

export function Places({ cls, gs, sel, cur, st, pings, choose, test, busy }) {
  const [q, setQ] = useState(""), [open, setOpen] = useState(null), ms = (g) => pings[g.code] || 0, w = q.trim().toLowerCase();
  const l = gs.map((g, i) => ({ g, i: i + 1 })).filter(({ g }) => (country(g.code) + g.code).toLowerCase().includes(w)).sort((a, b) => (ms(a.g) > 0 ? ms(a.g) : 9e5) - (ms(b.g) > 0 ? ms(b.g) : 9e5));
  return <div class={cls}><header class="top"><div><h1>{t("Locations")}</h1><p class="sub">{gs.length === 1 ? t("1 country") : t("{0} countries", N(gs.length))}</p></div><button class={"ib" + (busy ? " busy" : "")} aria-label={t("Test pings")} onClick={test}><I n="refresh" /></button></header>
    {gs.length > 5 && <label class="search"><I n="find" /><input type="search" placeholder={t("Search countries")} aria-label={t("Search countries")} value={q} onInput={(e) => setQ(e.target.value)} /></label>}
    <div class="grid">{!w && <Card c="auto" on={sel === "auto"} st={st} sub={t("Always the quickest")} pick={() => choose("auto")} />}{l.map(({ g, i }) => <Card key={g.code} c={g.code} i={i} on={sel === g.code} st={st} ms={ms(g)} sub={g.list.length > 1 ? t("{0} servers", N(g.list.length)) : t("1 server")} pick={() => (g.list.length > 1 ? setOpen(g) : choose(g.code))} />)}</div>
    <Sheet open={!!open} close={() => setOpen(null)} title={open ? country(open.code) : ""}>{open && <div class="radios">{[[open.code, t("Fastest in this country"), t("Traverse picks the quickest of these")], ...open.list.map((s) => [skey(s), s.kind, s.host + (s.port ? ":" + s.port : "")])].map(([k, a, b]) => <button key={k} class="rad" aria-pressed={cur === k} onClick={() => { setOpen(null); choose(k); }}><i /><span class="grow"><span class="b">{a}</span><br /><span class="mute small ltr one">{b}</span></span></button>)}</div>}</Sheet>{!l.length && <p class="mute" style="padding:24px 4px">{t("No match")}</p>}</div>;
}

/** Every protocol in the subscription in one list, with those of the device's own VPN first. */
export function ProtoSheet({ open, close, all, cur, pick, refresh, busy, again }) {
  const l = [...all].sort((a, b) => (a.native ? 0 : 1) - (b.native ? 0 : 1)), row = (k, a, b) => <button key={k} class="rad" aria-pressed={cur === k} onClick={() => pick(k)}><i /><span class="grow"><span class="b">{a}</span><br /><span class="mute small">{b}</span></span></button>;
  return <Sheet open={open} close={close} title={t("Protocol")}><div class="radios">{row("auto", t("Automatic"), t("Traverse finds the fastest open route"))}{l.map((s) => row(skey(s), <span class="ltr">{s.kind}</span>, country(s.country || "??") + (s.native === "ikev2" ? " · " + t("Uses this device's own VPN") : s.native ? " · " + t("Opens in the OpenVPN app") : "")))}</div>
    {again && l[0]?.native === "ikev2" && <div class="nope"><p class="mute small">{t("macOS lets only System Settings switch IKEv2 on and off. Traverse opens the page for you.")}</p><button class="btn soft" onClick={() => again(l[0])}>{t("Install the IKEv2 profile again")}</button></div>}
    {!all.some((s) => s.native === "ikev2") && <div class="nope"><b>{t("IKEv2 is not in your subscription")}</b><p class="mute small">{t("Turn it on in the panel, or ask your provider. Then refresh here.")}</p>{refresh && <button class="btn soft" disabled={busy} onClick={refresh}>{busy ? t("Refreshing") : t("Refresh subscription")}</button>}</div>}</Sheet>;
}
