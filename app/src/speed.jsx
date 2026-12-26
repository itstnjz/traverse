// The speed test: a gauge, one button and four tiles.
import { h, Fragment } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { startDial } from "./dial.js";
import { runTest } from "./speedtest.js";
import { I, Num, Sheet } from "./ui.jsx";
import { t, N, mbps, load, save, loc } from "./i18n.js";

const Tile = ({ c, i, l, v, f, u, now }) => <div class={"tile " + c + (now ? " now" : "") + (v === null ? " idle" : "")}><I n={i} /><span>{t(l)}</span><b>{v === null ? "–" : typeof v === "string" ? <span class="ltr one">{v}</span> : <><Num v={v} f={f} /> <small>{t(u)}</small></>}</b></div>;
export function Speed({ ping, live, on, label, before, after, extra }) {
  const cv = useRef(), num = useRef(), dial = useRef(), ctl = useRef(null), [r, setR] = useState({ phase: "idle" }), [hist, setH] = useState(load("hist", [])), [log, setLog] = useState(false);
  useEffect(() => { dial.current = startDial(cv.current, (n) => { if (num.current) num.current.textContent = mbps(n); }); return () => { dial.current.stop(); ctl.current?.abort(); }; }, []);
  useEffect(() => { if (!on) { ctl.current?.abort(); setLog(false); } }, [on]);
  const running = ["ping", "down", "up"].includes(r.phase);
  const go = async () => {
    if (running) return ctl.current.abort();
    const c = (ctl.current = new AbortController()), d = dial.current; setR({ phase: "ping" }); d.set({ v: 0, up: 0, run: 1 });
    try {
      await before?.(); const place = await ping?.(); // through the VPN it is the ping of the place, the same number as everywhere in the app
      const x = await runTest((e) => { if (e.now !== undefined && e.phase !== "done") d.set({ v: e.now, up: e.phase === "up" }); setR((o) => ({ ...o, ...e, ...(place > 0 && e.ping !== undefined ? { ping: place } : {}) })); }, c.signal); if (place > 0) x.ping = place;
      d.set({ v: x.down, up: 0, run: 0 }); const l = [{ ...x, ip: undefined, via: label() }, ...hist].slice(0, 12); setH(l); save("hist", l);
    } catch { d.set({ v: 0, up: 0, run: 0 }); setR({ phase: c.signal.aborted ? "idle" : "fail" }); }
    finally { after?.(); }
  };
  const cap = { idle: t("Speed"), ping: t("Ping"), down: t("Download"), up: t("Upload"), done: t("Download"), fail: t("Speed") }[r.phase], f0 = (v) => N(Math.round(v));
  return <div class="speed"><header class="top"><div><h1>{t("Speed test")}</h1><p class="sub">{running ? { ping: t("Measuring ping"), down: t("Measuring download"), up: t("Measuring upload") }[r.phase] : label()}</p></div><button class="ib" aria-label={t("Earlier tests")} onClick={() => setLog(true)}><I n="clock" /></button></header>
    <div class="gauge"><canvas ref={cv} /><div class="mid"><span>{cap}</span><b ref={num} class="ltr">{mbps(0)}</b><span>{t("Mbps")}</span></div></div>
    <button class={"go" + (running ? " run" : "")} onClick={go}><I n={running ? "x" : "refresh"} />{running ? t("Stop") : r.phase === "done" || r.phase === "fail" ? t("Try again") : t("Start test")}</button>
    <p class="err mid" role="alert">{r.phase === "fail" ? t("The test could not finish. Check your internet and try again.") : ""}</p>
    <div class="tiles"><Tile c="blue" i="down2" l="Download" v={r.down ?? (r.phase === "down" ? r.now ?? 0 : null)} f={mbps} u="Mbps" now={r.phase === "down"} /><Tile c="yellow" i="up2" l="Upload" v={r.phase === "up" ? r.now ?? 0 : r.phase === "done" ? r.up : null} f={mbps} u="Mbps" now={r.phase === "up"} /><Tile c="violet" i="ping" l="Ping" v={r.ping === undefined ? null : live || r.ping} f={f0} u="ms" now={r.phase === "ping"} />{r.ip ? <Tile c="green" i="ip" l="IP address" v={r.ip} /> : <Tile c="green" i="jitter" l="Jitter" v={r.jitter ?? null} f={f0} u="ms" />}</div>{extra}
    <Sheet open={log} close={() => setLog(false)} title={t("Earlier tests")}><div class="hist">{hist.map((x) => <div key={x.at}><span class="grow one"><b>{x.via}</b><br /><span class="mute small">{new Date(x.at).toLocaleString(loc(), { dateStyle: "medium", timeStyle: "short" })}</span></span><span class="ltr">↓ {mbps(x.down)}</span><span class="ltr">↑ {mbps(x.up)}</span><span class="mute ltr">{N(Math.round(x.ping))} ms</span></div>)}{!hist.length && <p class="mute">{t("Your results will appear here.")}</p>}</div>{hist.length > 0 && <button class="btn soft" onClick={() => { setH([]); save("hist", []); }}>{t("Clear")}</button>}</Sheet></div>;
}
