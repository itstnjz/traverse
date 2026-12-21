import { h, Fragment } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { Spring, calm } from "./beam.js";
import { startDial } from "./dial.js";
import { runTest } from "./speedtest.js";
import { t, N, mbps, load, save, loc } from "./i18n.js";
const P = {
  power: "M12 3v9M17.700 6.300a8 8 0 1 1-11.400 0", home: "M4 11 12 4l8 7v8.500H4z", globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3 12h18M12 3c3 3 3.500 6 3.500 9S15 18 12 21c-3-3-3.500-6-3.500-9S9 6 12 3Z", speed: "M4.500 18a9 9 0 1 1 15 0M12 14l4-5", gear: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5", bolt: "M13 3 5 13.500h6L10 21l9-11h-6.500z",
  next: "m9 5 7 7-7 7", refresh: "M20 12a8 8 0 1 1-2.500-5.800M20 4v4.500h-4.500", check: "m5 12.500 4.500 4.500L19 7.500", x: "M6 6l12 12M18 6 6 18",
};
export const I = ({ n, c = "" }) => <svg class={"i " + c} viewBox="0 0 24 24" aria-hidden="true"><path d={P[n]} /></svg>;
export const Mark = () => <svg class="m" viewBox="0 0 32 32" aria-hidden="true"><path d="M1.500 5h9.400l-2.070 6.800H1.500zM14.200 5h7.200l-7 23H7.200zM24.700 5H31l-2.070 6.800h-6.300z" /></svg>;
/* A number that glides to its next value without re-rendering the page. */
export function Num({ v, f }) {
  const ref = useRef(), s = useRef(null), raf = useRef(0), last = useRef(0); s.current ||= new Spring(v, 7);
  useEffect(() => { s.current.to = v; if (calm()) { s.current.x = v; ref.current.textContent = f(v); return; } last.current = 0; const go = (n) => { if (!ref.current) return; const dt = last.current ? Math.min(0.05, (n - last.current) / 1000) : 0.016; last.current = n; ref.current.textContent = f(Math.max(0, s.current.step(dt))); if (!s.current.still) raf.current = requestAnimationFrame(go); else ref.current.textContent = f(v); }; raf.current = requestAnimationFrame(go); return () => cancelAnimationFrame(raf.current); }, [v, loc()]);
  return <span ref={ref} class="ltr" />;
}
export const Stat = ({ l, v, f, u, now }) => <div class={"stat" + (now ? " now" : "")}><span>{t(l)}</span><b>{v === null ? "–" : <Num v={v} f={f} />} <small>{v === null ? "" : t(u)}</small></b></div>;

export function Speed({ on, label, before, after }) {
  const cv = useRef(), num = useRef(), dial = useRef(), ctl = useRef(null), [r, setR] = useState({ phase: "idle" }), [hist, setH] = useState(load("hist", []));
  const ref = useRef("idle");
  useEffect(() => { dial.current = startDial(cv.current, (n) => { if (num.current) num.current.textContent = mbps(ref.current === "ping" ? 0 : n); }); return () => { dial.current.stop(); ctl.current?.abort(); }; }, []);
  useEffect(() => { if (!on) ctl.current?.abort(); }, [on]);
  const running = ["ping", "down", "up"].includes(r.phase);
  const go = async () => {
    if (running) return ctl.current.abort();
    const c = (ctl.current = new AbortController()), d = dial.current; ref.current = "ping"; setR({ phase: "ping" }); d.set({ down: 0, up: 0, num: 0, run: 1 });
    try {
      await before?.();
      const x = await runTest((e) => { ref.current = e.phase; if (e.phase === "down" && e.now) d.set({ down: e.now, num: e.now }); else if (e.phase === "up") d.set(e.down !== undefined ? { down: e.down, up: 0, num: 0 } : { up: e.now, num: e.now }); setR((o) => ({ ...o, ...e })); }, c.signal);
      d.set({ down: x.down, up: x.up, num: x.down, run: 0 }); const l = [{ ...x, via: label() }, ...hist].slice(0, 12); setH(l); save("hist", l);
    } catch { ref.current = "idle"; d.set({ down: 0, up: 0, num: 0, run: 0 }); setR({ phase: c.signal.aborted ? "idle" : "fail" }); }
    finally { after?.(); }
  };
  const cap = { idle: label(), ping: t("Measuring ping"), down: t("Measuring download"), up: t("Measuring upload"), done: t("Download"), fail: label() }[r.phase], f1 = (v) => mbps(v), f0 = (v) => N(Math.round(v));
  return <><h1 class="h">{t("Speed test")}</h1><div class="dial"><canvas ref={cv} /><div class="mid" dir="auto"><b ref={num} class="ltr">{mbps(0)}</b><span>{t("Mbps")}</span><span>{cap}</span></div></div>
    <div class="res"><Stat l="Ping" v={r.ping ?? null} f={f0} u="ms" now={r.phase === "ping"} /><Stat l="Jitter" v={r.jitter ?? null} f={f0} u="ms" /><Stat l="Download" v={r.down ?? null} f={f1} u="" now={r.phase === "down"} /><Stat l="Upload" v={r.phase === "done" ? r.up : null} f={f1} u="" now={r.phase === "up"} /></div>
    {r.phase === "fail" && <p class="err" role="alert">{t("The test could not finish. Check your internet and try again.")}</p>}
    <button class={"btn" + (running ? " soft" : "")} onClick={go}><I n={running ? "x" : "speed"} />{running ? t("Stop") : r.phase === "done" ? t("Test again") : t("Start test")}</button>
    {hist.length > 0 && <div class="hist"><div style="border:0"><span class="b grow">{t("Earlier tests")}</span><button class="mute small" onClick={() => { setH([]); save("hist", []); }}>{t("Clear")}</button></div>{hist.map((x) => <div key={x.at}><span class="grow one">{x.via}<br /><span class="mute small">{new Date(x.at).toLocaleString(loc(), { dateStyle: "medium", timeStyle: "short" })}</span></span><span class="ltr">↓ {mbps(x.down)}</span><span class="ltr">↑ {mbps(x.up)}</span><span class="mute">{N(Math.round(x.ping))} ms</span></div>)}</div>}</>;
}
export const LangSeg = ({ lang, set }) => <div class="seg" dir="ltr"><i style={{ transform: `translateX(${lang === "fa" ? "100%" : "0"})` }} />{[["en", "English"], ["fa", "فارسی"]].map(([k, n]) => <button type="button" aria-pressed={lang === k} onClick={() => set(k)}>{n}</button>)}</div>;
