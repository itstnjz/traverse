// The window that opens from the tray icon.
import { h, render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { SMALL } from "./mark.js";
import G from "./glyphs.json";
import { readMetrics } from "./engine.js";
if (/Linux/.test(navigator.userAgent)) document.documentElement.dataset.os = "linux"; // see theme.js
const T = globalThis.traverse;
const Stat = ({ a, v, u }) => <div><small>{a}</small><b dir="ltr">{v}<i> {u}</i></b></div>;
const look = ({ lang, colors: c }) => ({ dir: lang === "fa" ? "rtl" : "ltr", lang, style: { "--page": c.page, "--card": c.card, "--ink": c.ink, "--mute": c.mute, "--accent": c.accent, "--deep": c.deep, "--on": c.on, "--glow": c.mid, "--rim": c.rim } });
/** Says, when the window closes, that the VPN goes on. */
const Bye = ({ d }) => <main {...look(d)} class="bye on" role="status"><div class="head"><svg class="tile" viewBox="0 0 34 34" aria-hidden="true">{SMALL.map((d) => <path key={d} transform="translate(1 .8)" d={d} />)}</svg><div><h1>{d.words.bye}</h1><p class="addr">{d.words.state}: <span>{d.title}</span></p></div></div><p class="say">{d.words.stay}</p><div class="two"><button class="act" onClick={() => T.trayDo("hide")}>{d.words.okay}</button><button class="act soft" onClick={() => T.trayDo("quit")}>{d.words.quit}</button></div></main>;
function Card() {
  const [d, set] = useState(null), [m, setM] = useState({ up: 0, down: 0, ms: 0 }), last = useRef(null);
  useEffect(() => { T.onCard((x) => set(x)); T.trayReady(); addEventListener("keydown", (e) => e.key === "Escape" && T.trayDo("hide")); }, []);
  const on = d?.st === "on";
  useEffect(() => {
    last.current = null; setM({ up: 0, down: 0, ms: 0 }); if (!on) return;
    const i = setInterval(async () => { try { const y = await T.trayMetrics(); if (!y) { last.current = null; return; } const x = readMetrics(y), n = performance.now(), p = last.current; last.current = { ...x, n }; if (p) { const s = (n - p.n) / 1000, r = (a, b) => (Math.max(0, a - b) * 8) / s / 1e6; setM({ up: r(x.up, p.up), down: r(x.down, p.down), ms: x.delays[x.best] || 0 }); } } catch {} }, 1000);
    return () => clearInterval(i);
  }, [on]);
  if (!d) return null;
  if (location.hash === "#bye") return <Bye d={d} />;
  const w = d.words, f = (v) => (!on ? "–" : v >= 100 ? v.toFixed(0) : v.toFixed(1)), ms = d.ms || m.ms, bars = !ms ? 0 : ms < 110 ? 3 : ms < 220 ? 2 : 1;
  return <main {...look(d)} class={d.st}>
    <header>{d.c ? <img src={`flags/${d.c}.svg`} alt="" /> : <span class="any"><svg viewBox="0 0 24 24" dangerouslySetInnerHTML={{ __html: G.fast }} /></span>}<div><h1>{d.title}</h1><p class="addr">{on ? d.proto : w.state}: <span dir="ltr">{d.ip || "…"}</span></p></div><svg class="bars" viewBox="0 0 24 20" aria-hidden="true">{[0, 1, 2].map((i) => <rect key={i} x={2 + i * 7.5} y={12 - i * 5} width="4" height={7 + i * 5} rx="1.2" opacity={i < bars ? 1 : 0.25} />)}</svg></header>
    <p class={"prot" + (on ? " on" : "") + (parseInt(d.colors.ink.slice(1, 3), 16) > 128 ? " lit" : "")}><svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: on ? G.safe1 : G.unsafe1 }} />{w.safe}</p>
    <div class="stats"><Stat a={w.down} v={f(m.down)} u="Mbps" /><Stat a={w.up} v={f(m.up)} u="Mbps" /><Stat a={w.ping} v={ms || "–"} u="ms" /></div>
    <button class="act" onClick={() => T.trayDo("toggle")}>{w.act}</button>
    <footer><button class="link" onClick={() => T.trayDo("home")}>{w.open}</button><button class="link" onClick={() => T.trayDo("settings")}>{w.settings}</button><button class="link" onClick={() => T.trayDo("quit")}>{w.quit}</button></footer></main>;
}
render(<Card />, document.getElementById("app"));
