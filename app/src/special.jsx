// The special locations in the list: Double VPN, Onion over VPN and obfuscated servers, and the places used lately.
import { h, Fragment } from "preact";
import { useRef, useState } from "preact/hooks";
import { t, N, country, city, placeName, lang, load, KINDNAME } from "./i18n.js";
import { I } from "./ui.jsx";
import { groups, citiesIn, inPlace } from "./engine.js";
import { modeOf, codeOf, placesWith, pairOk } from "./special.js";
const Flag = ({ c }) => (c === "auto" || c === "??" ? <span class="fl"><I n="bolt" /></span> : <img class="fl" src={`flags/${c}.svg`} alt="" draggable={false} />), cc = (at) => at.split(/[|/]/)[0];
/** One flag for a place, two for a Double VPN: the way in stands behind the way out. */
export const Flags = ({ at, auto }) => { const m = modeOf(at); return m.k === "double" ? <span class="pairfl" aria-hidden="true"><Flag c={cc(m.at)} /><Flag c={cc(m.to)} /></span> : <span class={m.k ? "kindfl" : ""} aria-hidden="true"><Flag c={m.at === "auto" ? auto || "auto" : cc(m.at)} />{m.k && <i><I n={m.k} /></i>}</span>; };
const rank = (v) => (v > 0 ? v : 9e5), Ms = ({ v }) => (v ? <span class={"ms " + (v < 0 ? "no" : v < 110 ? "good" : v < 220 ? "fair" : "slow")}>{v < 0 ? t("No answer") : <span class="ltr">{N(v)} ms</span>}</span> : null);

/** The places used lately. A tap connects to one again. */
export function Recent({ list, all, cur, st, choose, clear }) {
  const l = (list || []).filter((x) => inPlace(all, x.at).length).slice(0, 10); if (!l.length) return null;
  return <section class="recent"><div class="rh"><h3>{t("Recent locations")}</h3><button onClick={clear}>{t("Clear")}</button></div><div class="rl">{l.map(({ at }) => { const m = modeOf(at), on = cur === at; return <button key={at} class={"rc" + (on ? " on" : "")} aria-pressed={on} onClick={() => choose(at)}><Flags at={at} /><span><b>{m.k && m.at === "auto" && !m.to ? t("Fastest") : placeName(at)}</b><small>{m.k ? t(KINDNAME[m.k]) : m.at.includes("/") ? country(cc(m.at)) : t("Location")}</small></span>{on && (st === "on" || st === "connecting") && <i class={"dot " + (st === "on" ? "good" : "wait")} />}</button>; })}</div></section>;
}

const many = (all) => { const g = groups(placesWith(all, "double")).filter((x) => x.code !== "??"); return g.some((a) => g.some((b) => pairOk(all, a.code, b.code))); };
const ABOUT = {
  double: ["Through two servers, one after the other", "Your traffic is encrypted twice and goes through two servers. The first one knows you but not what you open, the second one the other way round. It is a little slower, and counts twice on your plan."],
  onion: ["Through the Tor network, and to .onion sites", "Your traffic goes through a VPN server and then through three more in the Tor network, so nobody can tell where it came from. It is much slower, and calls and games do not work in it."],
  obf: ["For networks that block VPNs", "Only routes that look exactly like visits to ordinary websites. Use them where a VPN is blocked or slowed down: in Iran, at work, at school or in a hotel."],
};
/** The three kinds, as rows above the countries. */
export function Specials({ all, cur, go }) {
  const now = modeOf(cur).k, can = { double: many(all), onion: placesWith(all, "onion").length > 0, obf: placesWith(all, "obf").length > 0 };
  return <section class="kinds"><h3>{t("Special servers")}</h3><div class="card rows">{["double", "onion", "obf"].map((k) => <button key={k} class={"row kind" + (now === k ? " on" : "")} disabled={!can[k]} onClick={() => go(k)}><span class="fl"><I n={k} /></span><span class="grow"><b>{t(KINDNAME[k])}</b><small>{!can[k] ? t(k === "double" ? "Needs two locations on your plan" : "Not on your plan yet") : now === k ? placeName(cur) : t(ABOUT[k][0])}</small></span><I n="next" c={"chev" + (lang === "fa" ? " flip" : "")} /></button>)}</div></section>;
}

/** Countries and their cities as one flat list, the quickest first. */
function rowsOf(l, pings) {
  return groups(l).filter((g) => g.code !== "??").sort((a, b) => rank(pings[a.code]) - rank(pings[b.code])).flatMap((g) => { const c = citiesIn(g.list); return c.length > 1 ? [{ at: g.code, a: country(g.code), b: t("Fastest city") }, ...c.map((x) => ({ at: g.code + "/" + x, a: city(x), b: country(g.code) }))] : [{ at: g.code, a: country(g.code), b: c.length ? city(c[0]) : "" }]; });
}
const Row = ({ r, on, off, why, pings, pick }) => <button class="rad fl2" role="radio" aria-checked={on} aria-pressed={on} disabled={off} onClick={pick}><Flag c={r.at === "auto" ? "auto" : cc(r.at)} /><span class="grow"><span class="b">{r.a}</span>{(off ? why : r.b) && <><br /><span class="mute small">{off ? why : r.b}</span></>}</span>{!off && <Ms v={pings[r.at]} />}<i /></button>;
const FAST = () => ({ at: "auto", a: t("Fastest"), b: t("Always the quickest") });

/** Which server comes first and which second. */
function Pair({ all, cur, pings, choose, st }) {
  const l = placesWith(all, "double"), rows = rowsOf(l, pings), now = modeOf(cur), old = [now, ...(load("recent", []) || []).map((x) => modeOf(x.at))].find((m) => m.k === "double" && pairOk(all, m.at, m.to));
  const [p, set] = useState(() => { if (old) return [old.at, old.to]; const c = rows.map((r) => r.at).filter((x) => !x.includes("/")); for (const a of c) for (const b of c) if (a !== b && pairOk(all, a, b)) return [a, b]; for (const a of c) for (const b of c) if (pairOk(all, a, b)) return [a, b]; return ["auto", c[0] || ""]; }), [slot, setSlot] = useState(1), top = useRef(), see = () => { const e = top.current, s = e?.closest(".sheet"); if (s && e.getBoundingClientRect().top < s.getBoundingClientRect().top) e.scrollIntoView({ block: "start", behavior: "smooth" }); };
  const pick = (at) => { const o = slot ? p[0] : p[1], n = slot ? [o, at] : [at, o]; if (!pairOk(all, n[0], n[1])) { const x = rows.map((r) => r.at).find((y) => y !== at && pairOk(all, slot ? y : at, slot ? at : y)); if (!x) return; n[slot ? 0 : 1] = x; } set(n); if (!slot) setSlot(1); see(); };
  const able = (at) => rows.some((r) => pairOk(all, slot ? r.at : at, slot ? at : r.at)), code = codeOf({ k: "double", at: p[0], to: p[1] }), here = cur === code && (st === "on" || st === "connecting"), back = p[0] !== "auto" && pairOk(all, p[1], p[0]);
  const part = (n, title) => <button class={"slot" + (slot === n ? " on" : "")} aria-pressed={slot === n} onClick={() => setSlot(n)}><Flag c={cc(p[n])} /><span class="grow"><small>{title}</small><b>{p[n] === "auto" ? t("Fastest") : placeName(p[n])}</b></span><em>{N(n + 1)}</em></button>;
  return <><div class="slots" ref={top}>{part(0, t("First server, the way in"))}<button class="swap" disabled={!back} aria-label={t("Swap the two servers")} onClick={() => set([p[1], p[0]])}><I n="swap" /></button>{part(1, t("Second server, the way out"))}</div>
    <button class="btn go2" disabled={here || !pairOk(all, p[0], p[1])} onClick={() => choose(code)}>{here ? t(st === "on" ? "Connected" : "Connecting") : t("Connect")}</button>
    <h3 class="sh3">{t(slot ? "Choose the second server" : "Choose the first server")}</h3><div class="radios" role="radiogroup">{(slot ? rows : [FAST(), ...rows]).map((r) => <Row key={r.at} r={r} pings={pings} on={p[slot] === r.at} off={r.at !== "auto" && !able(r.at)} why={t("Cannot be used here")} pick={() => pick(r.at)} />)}</div></>;
}
/** What opens for one of the three kinds. */
export function Special({ k, all, cur, pings, choose, st, fresh }) {
  const m = modeOf(cur), l = placesWith(all, k), rows = k === "double" ? [] : rowsOf(l, pings);
  return <div class="spec"><p class="mute">{t(ABOUT[k][1])}</p>{k === "double" ? <Pair {...{ all, cur, pings, choose, st }} /> : <>
    {k === "onion" && m.k === "onion" && st === "on" && fresh && <button class="btn soft" onClick={fresh}><I n="refresh" />{t("New identity")}</button>}
    <div class="radios" role="radiogroup">{[...(rows.length > 1 ? [FAST()] : []), ...rows].map((r) => <Row key={r.at} r={r} pings={pings} on={m.k === k && (m.at === r.at || (rows.length === 1 && m.at === "auto"))} pick={() => choose(codeOf({ k, at: r.at }))} />)}</div>
    {k === "onion" && <p class="mute small">{t(".onion sites open in most browsers. Firefox needs its setting network.dns.blockDotOnion switched off. For the strongest privacy, use Tor Browser.")}</p>}</>}</div>;
}
