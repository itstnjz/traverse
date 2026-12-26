import { MARK, WORD } from "./mark.js";
import G from "./glyphs.json";
import { h, Fragment } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { Spring, calm } from "./spring.js";
import { sheetDrag } from "./drag.js";
import { startDial } from "./dial.js";
import { runTest } from "./speedtest.js";
import { t, N, mbps, load, save, loc, lang } from "./i18n.js";
/** An icon: two tones for things, plain lines for small signs. */
export const I = ({ n, c = "" }) => (n === "power" ? <svg class={"i " + c} viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.200v8.600M17.800 6.400a8.200 8.200 0 1 1-11.600 0" fill="none" stroke="currentColor" stroke-linecap="round" /></svg> : <svg class={"i " + c} viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: G[n] }} />);
export const Mark = () => <svg class="m" viewBox="0 0 32 32" aria-hidden="true">{MARK.map((d) => <path key={d} d={d} />)}</svg>;
export const Logo = () => <div class="logo" dir="ltr" role="img" aria-label="AcclineVPN by Accountor"><Mark /><svg class="w" viewBox="0 -1 429 41" width="108" height="10.320">{WORD.map((d) => <path key={d} d={d} />)}</svg><small>by Accountor</small></div>;

/* A number that glides to its next value without re-rendering the page. */
export function Num({ v, f }) {
  const ref = useRef(), s = useRef(null), raf = useRef(0), last = useRef(0), wrote = useRef(0); s.current ||= new Spring(v, 7);
  useEffect(() => { s.current.to = v; if (calm()) { s.current.x = v; ref.current.textContent = f(v); return; } last.current = 0; const go = (n) => { if (!ref.current) return; const dt = last.current ? Math.min(0.05, (n - last.current) / 1000) : 0.016; last.current = n; const x = f(Math.max(0, s.current.step(dt))); if (n - wrote.current > 70 && x !== ref.current.textContent) { wrote.current = n; ref.current.textContent = x; } if (!s.current.still) raf.current = requestAnimationFrame(go); else ref.current.textContent = f(v); }; raf.current = requestAnimationFrame(go); return () => cancelAnimationFrame(raf.current); }, [v, loc()]);
  return <span ref={ref} class="ltr" />;
}
export const Tabs = ({ list, on, set }) => <nav aria-label={t("Menu")}><div class="tabs">{list.map(([i, l], k) => <button key={i} class={"t-" + i} aria-label={t(l)} aria-current={on === k ? "page" : undefined} onClick={() => set(k)}><span class="k"><I n={on === k ? i + "1" : i} /></span><span class="l">{t(l)}</span></button>)}</div></nav>;
export const Seg = ({ list, on, set, label }) => { const k = Math.max(0, list.findIndex((x) => x[0] === on)); return <div class="seg" role="group" aria-label={label} style={{ "--n": list.length }}><i style={{ transform: `translateX(${k * 100 * (lang === "fa" ? -1 : 1)}%)` }} />{list.map(([v, n]) => <button type="button" key={v} aria-pressed={on === v} onClick={() => set(v)}>{n}</button>)}</div>; };
export const LangSeg = ({ set }) => <Seg label={t("Language")} list={[["en", "English"], ["fa", "فارسی"]]} on={lang} set={set} />;
export function Sheet({ open, close, title, children, c = "" }) {
  const box = useRef(), veil = useRef(), shut = useRef(); shut.current = close;
  useEffect(() => (open ? sheetDrag(box.current, veil.current, () => shut.current()) : undefined), [open]);
  useEffect(() => { if (!open) return; const k = (e) => e.key === "Escape" && close(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [open]);
  return <><div ref={veil} class={"veil" + (open ? " on" : "")} onClick={close} /><div ref={box} class={"sheet " + c + (open ? " on" : "")} role="dialog" aria-hidden={!open} aria-label={title}><h2 class="h2">{title}</h2>{children}</div></>;
}

const Tile = ({ c, i, l, v, f, u, now }) => <div class={"tile " + c + (now ? " now" : "") + (v === null ? " idle" : "")}><I n={i} /><span>{t(l)}</span><b>{v === null ? "–" : typeof v === "string" ? <span class="ltr one">{v}</span> : <><Num v={v} f={f} /> <small>{t(u)}</small></>}</b></div>;
export function Speed({ on, label, before, after, extra }) {
  const cv = useRef(), num = useRef(), dial = useRef(), ctl = useRef(null), [r, setR] = useState({ phase: "idle" }), [hist, setH] = useState(load("hist", [])), [log, setLog] = useState(false);
  useEffect(() => { dial.current = startDial(cv.current, (n) => { if (num.current) num.current.textContent = mbps(n); }); return () => { dial.current.stop(); ctl.current?.abort(); }; }, []);
  useEffect(() => { if (!on) { ctl.current?.abort(); setLog(false); } }, [on]);
  const running = ["ping", "down", "up"].includes(r.phase);
  const go = async () => {
    if (running) return ctl.current.abort();
    const c = (ctl.current = new AbortController()), d = dial.current; setR({ phase: "ping" }); d.set({ v: 0, up: 0, run: 1 });
    try {
      await before?.();
      const x = await runTest((e) => { if (e.now !== undefined && e.phase !== "done") d.set({ v: e.now, up: e.phase === "up" }); setR((o) => ({ ...o, ...e })); }, c.signal);
      d.set({ v: x.down, up: 0, run: 0 }); const l = [{ ...x, ip: undefined, via: label() }, ...hist].slice(0, 12); setH(l); save("hist", l);
    } catch { d.set({ v: 0, up: 0, run: 0 }); setR({ phase: c.signal.aborted ? "idle" : "fail" }); }
    finally { after?.(); }
  };
  const cap = { idle: t("Speed"), ping: t("Ping"), down: t("Download"), up: t("Upload"), done: t("Download"), fail: t("Speed") }[r.phase], f0 = (v) => N(Math.round(v));
  return <div class="speed"><header class="top"><div><h1>{t("Speed test")}</h1><p class="sub">{running ? { ping: t("Measuring ping"), down: t("Measuring download"), up: t("Measuring upload") }[r.phase] : label()}</p></div><button class="ib" aria-label={t("Earlier tests")} onClick={() => setLog(true)}><I n="clock" /></button></header>
    <div class="gauge"><canvas ref={cv} /><div class="mid"><span>{cap}</span><b ref={num} class="ltr">{mbps(0)}</b><span>{t("Mbps")}</span></div></div>
    <button class={"go" + (running ? " run" : "")} onClick={go}><I n={running ? "x" : "refresh"} />{running ? t("Stop") : r.phase === "done" || r.phase === "fail" ? t("Try again") : t("Start test")}</button>
    <p class="err mid" role="alert">{r.phase === "fail" ? t("The test could not finish. Check your internet and try again.") : ""}</p>
    <div class="tiles"><Tile c="blue" i="down2" l="Download" v={r.down ?? (r.phase === "down" ? r.now ?? 0 : null)} f={mbps} u="Mbps" now={r.phase === "down"} /><Tile c="yellow" i="up2" l="Upload" v={r.phase === "up" ? r.now ?? 0 : r.phase === "done" ? r.up : null} f={mbps} u="Mbps" now={r.phase === "up"} /><Tile c="violet" i="ping" l="Ping" v={r.ping ?? null} f={f0} u="ms" now={r.phase === "ping"} />{r.ip ? <Tile c="green" i="ip" l="IP address" v={r.ip} /> : <Tile c="green" i="jitter" l="Jitter" v={r.jitter ?? null} f={f0} u="ms" />}</div>{extra}
    <Sheet open={log} close={() => setLog(false)} title={t("Earlier tests")}><div class="hist">{hist.map((x) => <div key={x.at}><span class="grow one"><b>{x.via}</b><br /><span class="mute small">{new Date(x.at).toLocaleString(loc(), { dateStyle: "medium", timeStyle: "short" })}</span></span><span class="ltr">↓ {mbps(x.down)}</span><span class="ltr">↑ {mbps(x.up)}</span><span class="mute ltr">{N(Math.round(x.ping))} ms</span></div>)}{!hist.length && <p class="mute">{t("Your results will appear here.")}</p>}</div>{hist.length > 0 && <button class="btn soft" onClick={() => { setH([]); save("hist", []); }}>{t("Clear")}</button>}</Sheet></div>;
}
