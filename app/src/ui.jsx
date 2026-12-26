import { MARK, WORD } from "./mark.js";
import G from "./glyphs.json";
import { h, Fragment } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { Spring, calm } from "./spring.js";
import { sheetDrag } from "./drag.js";
import { t, loc, lang } from "./i18n.js";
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
