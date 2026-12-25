// What the home screen says about the connection and about the data that was used.
import { h, Fragment } from "preact";
import { useEffect, useState } from "preact/hooks";
import { t, N, lang, size, mbps, country, placeName } from "./i18n.js";
import { I, Num, Seg, Sheet } from "./ui.jsx";
import { recent, listen } from "./usage.js";
const loc = () => (lang === "fa" ? "fa-IR-u-ca-persian" : "en"), dayName = (d, long) => d.toLocaleDateString(loc(), { weekday: long ? "long" : "narrow" }), dayDate = (d) => d.toLocaleDateString(loc(), { day: "numeric", month: "long" });

/** The address and the connection, on glass over the sky. A tap opens everything there is to know. */
export function LinkCard({ st, ip, proto, route, ms, fake, tap }) {
  const on = st === "on", tone = !on ? "" : !ms ? "" : ms < 150 ? "good" : ms < 350 ? "fair" : "slow";
  return <button class={"link" + (on ? " on" : "")} onClick={tap} aria-haspopup="dialog" aria-label={t("Connection details") + (ip ? ", " + ip.ip : "")}>
    <span class="li">{ip?.c ? <img src={`flags/${ip.c}.svg`} alt={country(ip.c)} /> : <I n="globe" />}<span><small dir="auto">{t(on ? "VPN IP address" : "Your IP address")}</small><b class="ltr">{ip ? ip.ip : "…"}</b></span></span>
    <span class="lr"><i class={"dot " + (on ? tone || "good" : st === "connecting" ? "wait" : "off red")} />{on ? <><span class="one2">{proto || route}</span>{ms > 0 && <span class="ltr">{N(ms)} ms</span>}</> : <span dir="auto">{t(st === "connecting" ? "Connecting" : "Not protected")}</span>}</span>
    {fake && <span class="lr"><I n="pin" /><span class="one2">{placeName(fake)}</span></span>}</button>;
}

const useDays = (n) => { const [l, set] = useState(() => recent(n)); useEffect(() => { let due = 0; const f = () => { if (!due) due = setTimeout(() => { due = 0; set(recent(n)); }, 900); }; set(recent(n)); const off = listen(f), v = () => document.hidden || set(recent(n)); document.addEventListener("visibilitychange", v); return () => { off(); clearTimeout(due); document.removeEventListener("visibilitychange", v); }; }, [n]); return l; };
const left = (sub) => (sub.expire ? Math.ceil((sub.expire * 1000 - Date.now()) / 864e5) : null), daysLeft = (n) => (n === null ? "" : n < 0 ? t("Ended") : n === 0 ? t("Ends today") : n === 1 ? t("1 day left") : t("{0} days left", N(n)));

/** Under the location: today, the speed now, the last week, and what is left of the plan. */
export function UsageCard({ sub, st, stat, live, open }) {
  const l = useDays(7), top = Math.max(1, ...l.map((x) => x.t)), n = left(sub), plan = sub.url && sub.total > 0;
  return <button class="usage" onClick={open} aria-haspopup="dialog" aria-label={t("Usage") + ", " + t("Today") + " " + size(l[6].t)}>
    <span class="u1"><span class="ut"><small>{t("Used today")}</small><b>{size(l[6].t)}</b><span class={"us" + (live ? "" : " hid")}><I n="down" /><Num v={stat.down} f={mbps} /><I n="up" /><Num v={stat.up} f={mbps} /> Mbps</span></span>
      <span class="week" aria-hidden="true">{l.map((x, i) => <span key={x.k} class={i === 6 ? "now" : ""}><i style={{ height: Math.max(x.t ? 9 : 4, (x.t / top) * 100) + "%" }} /><small>{dayName(x.date)}</small></span>)}</span></span>
    {(plan || n !== null) && <span class="u2">{plan && <span class="bar2"><i style={{ width: Math.min(100, Math.max(1.5, (sub.used / sub.total) * 100)) + "%" }} /></span>}<span class="ul"><span>{plan ? t("{0} left", size(Math.max(0, sub.total - sub.used))) : t("{0} used", size(sub.used))}</span><span>{daysLeft(n)}</span></span></span>}</button>;
}

/** The same in full: a column for each day that tells its numbers when it is tapped. */
export function UsageSheet({ open, close, sub, stat, on }) {
  const [m, setN] = useState(7), [at, setAt] = useState(-1), l = useDays(m), n = l.length, all = useDays(30); useEffect(() => { setAt(-1); }, [m, open]);
  const x = l[at < 0 || at >= n ? n - 1 : at], raw = Math.max(...l.map((y) => y.t), 1), G = 2 ** 30, unit = raw >= G ? G : 2 ** 20, p = 10 ** Math.floor(Math.log10(raw / unit)), top = ([1, 2, 3, 4, 6, 8, 10].find((x) => x * p >= raw / unit) || 10) * p * unit;
  const sum = (a) => a.reduce((s, y) => s + y.t, 0), w = 100 / n, d = left(sub);
  return <Sheet open={open} close={close} title={t("Usage")}><Seg label={t("Usage")} list={[[7, t("7 days")], [30, t("30 days")]]} on={m} set={setN} />
    <div class="uh"><div><small>{x.k === l[n - 1].k ? t("Today") : dayName(x.date, 1) + (lang === "fa" ? "، " : ", ") + dayDate(x.date)}</small><b>{size(x.t)}</b></div><div class="ud"><span><I n="down" />{size(x.d)}</span><span><I n="up" />{size(x.u)}</span></div></div>
    <div class="plot" role="img" aria-label={t("Data used each day")}><span class="tick2" style="top:0">{size(top)}</span><span class="tick2" style="top:50%">{size(top / 2)}</span>
      <div class={"cols n" + n}>{l.map((y, i) => <button key={y.k} class={(at < 0 ? i === n - 1 : at === i) ? "on" : ""} style={{ width: w + "%" }} onClick={() => setAt(i)} onPointerEnter={(e) => e.pointerType === "mouse" && setAt(i)} aria-label={dayDate(y.date) + ": " + size(y.t)}><i style={{ height: y.t ? Math.max(1.5, (y.t / top) * 100) + "%" : "0" }} /></button>)}</div></div>
    <div class={"axis n" + n} aria-hidden="true">{l.map((y, i) => <span key={y.k} style={{ width: w + "%" }}>{n === 7 ? y.date.toLocaleDateString(loc(), { weekday: lang === "fa" ? "narrow" : "short" }) : i % 7 === 1 && i < 28 ? y.date.toLocaleDateString(loc(), { day: "numeric", month: "short" }) : ""}</span>)}</div>
    <dl class="facts">{[[t("Last 7 days"), size(sum(all.slice(-7)))], [t("Last 30 days"), size(sum(all))], on && [t("This connection"), "↓ " + size(stat.td || 0) + "  ↑ " + size(stat.tu || 0)], sub.url && [t("Your plan"), sub.total ? t("{0} of {1} used", size(sub.used), size(sub.total)) : t("{0} used", size(sub.used))], d !== null && [t("Time left"), daysLeft(d)]].filter(Boolean).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    <p class="mute small hint">{t("Days are counted on this device. Your plan is counted by the server, over all your devices.")}</p></Sheet>;
}
