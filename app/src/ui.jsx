import { MARK } from "./mark.js";
import { h, Fragment } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { Spring, calm } from "./spring.js";
import { startDial } from "./dial.js";
import { runTest } from "./speedtest.js";
import { t, N, mbps, load, save, loc, lang } from "./i18n.js";
const P = {
  copy: "M9 9h11v11H9zM5 15H4V4h11v1", brush: "M12 3a9 9 0 1 0 0 18c1.600 0 2-1 1.500-2.100-.6-1.400.2-2.900 1.900-2.900H18a3 3 0 0 0 3-3.200C20.700 7 16.800 3 12 3ZM7.500 12h.01M10 7.800h.01M14.500 7.800h.01", bell: "M6 16.500V11a6 6 0 1 1 12 0v5.500l1.500 2h-15ZM10 21h4",
  pin: "M12 21.500c4-4.300 7-7.800 7-11.500a7 7 0 1 0-14 0c0 3.700 3 7.200 7 11.500ZM12 12.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5Z", get: "M12 4v11M7 10.500l5 5 5-5M5 20h14",
  web: "M5.500 4.500h13a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2ZM3.500 9h17M6.800 6.800h.01M9.300 6.800h.01",
  bolt: "M13 2.500 4.500 13.500H11l-1 8 8.500-11H12z", globe2: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3.300 9.500h17.400M3.300 14.500h17.400M12 3c2.300 2.500 3.400 5.500 3.400 9S14.300 18.500 12 21c-2.300-2.500-3.400-5.500-3.400-9S9.700 5.500 12 3Z", grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  power: "M12 3.200v8.600M17.800 6.400a8.200 8.200 0 1 1-11.600 0", next: "m9 5 7 7-7 7", back: "M20 12H5M11 5.500 4.500 12l6.500 6.500", refresh: "M20 12a8 8 0 1 1-2.500-5.800M20 4v4.500h-4.500", check: "m5 12.500 4.500 4.500L19 7.500", x: "M6 6l12 12M18 6 6 18", down: "M17.500 6.500 7 17M7 8.500V17h8.500", up: "M6.500 17.500 17 7M8.500 7H17v8.500",
  ping: "M12 12h.01M8.500 8.500a5 5 0 0 0 0 7M15.500 8.500a5 5 0 0 1 0 7M5.500 5.500a9.200 9.200 0 0 0 0 13M18.500 5.500a9.200 9.200 0 0 1 0 13", jitter: "M3 12h3l2.500-6 4 12 3-9 1.500 3h4", ip: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 12 7.500 8.500", clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3.500 2", find: "M10.500 17.500a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM16 16l4.500 4.500", lock: "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3", cloud: "M7 19a4.800 4.800 0 0 1-.4-9.600 6.200 6.200 0 0 1 11.900 1.400A4.100 4.100 0 0 1 18 19Z", bridge: "M3 17V8M21 17V8M3 13h18M3 8c3 3.500 6 5 9 5s6-1.500 9-5M8 13v4M16 13v4", wave: "M3 9c3-4 6 4 9 0s6 4 9 0M3 16c3-4 6 4 9 0s6 4 9 0",
};
export const I = ({ n, c = "" }) => <svg class={"i " + c} viewBox="0 0 24 24" aria-hidden="true"><path d={P[n]} /></svg>;
/* Solid icons for the tab bar. */
const S = {
  globe: "M8.300 2.700A9.800 9.800 0 0 0 2.300 9h4.800c.2-2.400.6-4.600 1.200-6.300ZM9.100 9h5.800c-.4-3.900-1.700-6.700-2.900-6.700S9.500 5.100 9.100 9Zm0 6c.4 3.900 1.700 6.700 2.900 6.700s2.500-2.800 2.900-6.700Zm-2 0H2.300a9.800 9.800 0 0 0 6 6.300C7.700 19.600 7.300 17.400 7.100 15Zm9.800 0c-.2 2.400-.6 4.600-1.200 6.300a9.800 9.800 0 0 0 6-6.300Zm4.800-6a9.800 9.800 0 0 0-6-6.300c.6 1.700 1 3.900 1.200 6.300ZM2 11v2h5V11Zm7 0v2h6V11Zm8 0v2h5V11Z",
  home: "M10.700 2.900 3.600 8.200A2.400 2.400 0 0 0 2.700 10.900l2.400 8.600A2.400 2.400 0 0 0 7.400 21.200h9.200a2.400 2.400 0 0 0 2.300-1.700l2.400-8.600a2.400 2.400 0 0 0-.9-2.700l-7.100-5.300a2.200 2.200 0 0 0-2.600 0Z", gear: "M10 2h4l.6 2.800 2 .9 2.500-1.500 2.800 2.800-1.500 2.400.9 2.100 2.700.5v4l-2.700.6-.9 2 1.500 2.500-2.800 2.800-2.500-1.500-2 .9L14 26h-4l-.6-2.700-2-.9-2.500 1.500-2.800-2.800 1.500-2.500-.9-2L0 16v-4l2.700-.5.9-2.100L2.100 7l2.800-2.800 2.500 1.500 2-.9Z", speed: "M13.700 1.900 4.300 12.800c-.6.700-.1 1.800.8 1.800h5.100l-1.100 7c-.2 1 1.100 1.600 1.800.8l8.900-11.200c.6-.7.1-1.800-.8-1.800h-4.800l1.300-6.700c.2-1-1.100-1.600-1.800-.8Z",
};
const Solid = ({ n }) => <svg class="so" viewBox={n === "gear" ? "0 1 24 26" : "0 0 24 24"} aria-hidden="true"><path d={S[n]} />{n === "home" && <path class="cut" d="M8 12.600a5.800 5.800 0 0 1 8 0M10 15.200a2.900 2.900 0 0 1 4 0" />}{n === "gear" && <circle class="hole" cx="12" cy="14" r="4" />}</svg>;
export const Mark = () => <svg class="m" viewBox="0 0 32 32" aria-hidden="true">{MARK.map((d) => <path key={d} d={d} />)}</svg>;
export const Logo = () => <div class="logo" dir="ltr" role="img" aria-label="Traverse by Accountor"><Mark /><b>Traverse</b><small>by Accountor</small></div>;

/* A number that glides to its next value without re-rendering the page. */
export function Num({ v, f }) {
  const ref = useRef(), s = useRef(null), raf = useRef(0), last = useRef(0); s.current ||= new Spring(v, 7);
  useEffect(() => { s.current.to = v; if (calm()) { s.current.x = v; ref.current.textContent = f(v); return; } last.current = 0; const go = (n) => { if (!ref.current) return; const dt = last.current ? Math.min(0.05, (n - last.current) / 1000) : 0.016; last.current = n; ref.current.textContent = f(Math.max(0, s.current.step(dt))); if (!s.current.still) raf.current = requestAnimationFrame(go); else ref.current.textContent = f(v); }; raf.current = requestAnimationFrame(go); return () => cancelAnimationFrame(raf.current); }, [v, loc()]);
  return <span ref={ref} class="ltr" />;
}
export const Tabs = ({ list, on, set }) => <nav aria-label={t("Menu")}>{list.map(([i, l], k) => <button key={i} class={"t-" + i} aria-label={t(l)} aria-current={on === k ? "page" : undefined} onClick={() => set(k)}><span class="k"><Solid n={i} /></span><span class="l">{t(l)}</span></button>)}</nav>;
export const Seg = ({ list, on, set, label }) => { const k = Math.max(0, list.findIndex((x) => x[0] === on)); return <div class="seg" role="group" aria-label={label} style={{ "--n": list.length }}><i style={{ transform: `translateX(${k * 100 * (lang === "fa" ? -1 : 1)}%)` }} />{list.map(([v, n]) => <button type="button" key={v} aria-pressed={on === v} onClick={() => set(v)}>{n}</button>)}</div>; };
export const LangSeg = ({ set }) => <Seg label={t("Language")} list={[["en", "English"], ["fa", "فارسی"]]} on={lang} set={set} />;
export function Sheet({ open, close, title, children, c = "" }) {
  useEffect(() => { if (!open) return; const k = (e) => e.key === "Escape" && close(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [open]);
  return <><div class={"veil" + (open ? " on" : "")} onClick={close} /><div class={"sheet " + c + (open ? " on" : "")} role="dialog" aria-hidden={!open} aria-label={title}><h2 class="h2">{title}</h2>{children}</div></>;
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
    <div class="tiles"><Tile c="blue" i="down" l="Download" v={r.down ?? (r.phase === "down" ? r.now ?? 0 : null)} f={mbps} u="Mbps" now={r.phase === "down"} /><Tile c="yellow" i="up" l="Upload" v={r.phase === "up" ? r.now ?? 0 : r.phase === "done" ? r.up : null} f={mbps} u="Mbps" now={r.phase === "up"} /><Tile c="violet" i="ping" l="Ping" v={r.ping ?? null} f={f0} u="ms" now={r.phase === "ping"} />{r.ip ? <Tile c="green" i="ip" l="IP address" v={r.ip} /> : <Tile c="green" i="jitter" l="Jitter" v={r.jitter ?? null} f={f0} u="ms" />}</div>{extra}
    <Sheet open={log} close={() => setLog(false)} title={t("Earlier tests")}><div class="hist">{hist.map((x) => <div key={x.at}><span class="grow one"><b>{x.via}</b><br /><span class="mute small">{new Date(x.at).toLocaleString(loc(), { dateStyle: "medium", timeStyle: "short" })}</span></span><span class="ltr">↓ {mbps(x.down)}</span><span class="ltr">↑ {mbps(x.up)}</span><span class="mute ltr">{N(Math.round(x.ping))} ms</span></div>)}{!hist.length && <p class="mute">{t("Your results will appear here.")}</p>}</div>{hist.length > 0 && <button class="btn soft" onClick={() => { setH([]); save("hist", []); }}>{t("Clear")}</button>}</Sheet></div>;
}
