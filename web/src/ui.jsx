import { h, Fragment } from "preact";
import { useState, useEffect, useRef, useMemo, useLayoutEffect } from "preact/hooks";
import { MARK, WORD } from "../../app/src/mark.js";
import { ICON } from "./icon.js";
import qrcode from "qrcode-generator";
import { t, onToast, loc } from "./base.js";

const P = {
  lock: "M6 10.5h12V21H6zM8.500 10.500V7a3.500 3.500 0 0 1 7 0v3.500",
  home: "M3 3h7.500v7.500H3zM13.500 3H21v7.500h-7.500zM3 13.500h7.500V21H3zM13.500 13.500H21V21h-7.500z", users: "M9 11.500a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 20.500c.5-3.800 3.300-5.500 7-5.500s6.500 1.700 7 5.500M16 3.900a4 4 0 0 1 0 7.200M18.500 15.400c2 .8 3.200 2.500 3.500 5.100",
  group: "M12 3 3 7.500l9 4.500 9-4.500zM3 12l9 4.500 9-4.500M3 16.500 12 21l9-4.500", pin: "M12 21.500S4.500 15 4.500 9.700a7.500 7.500 0 0 1 15 0C19.500 15 12 21.500 12 21.500ZM12 12.300a2.700 2.700 0 1 0 0-5.400 2.700 2.700 0 0 0 0 5.400Z", link: "M6 3.500v7.500a4 4 0 0 0 4 4h4a4 4 0 0 1 4 4v1.500M6 3.500 3 6.500M6 3.500l3 3M18 20.500l-3-3M18 20.500l3-3",
  cloud2: "M7 15.500a4.300 4.300 0 0 1-.4-8.600 5.600 5.600 0 0 1 10.800 1.300A3.700 3.700 0 0 1 17 15.500ZM9 20h6M12 15.500V20", cloud: "M7 19a4.800 4.800 0 0 1-.4-9.600 6.200 6.200 0 0 1 11.900 1.400A4.100 4.100 0 0 1 18 19Z", bell: "M6 9.500a6 6 0 0 1 12 0c0 5 2 6.500 2 6.500H4s2-1.500 2-6.500ZM10 20a2.200 2.200 0 0 0 4 0", gear: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5",
  spark: "M12 3.500l1.900 5.100 5.100 1.900-5.100 1.900L12 17.500l-1.900-5.100L5 10.500l5.100-1.900zM18.500 15.500l.8 2.200 2.200.8-2.200.8-.8 2.200-.8-2.200-2.200-.8 2.200-.8z", bolt: "M13 3 5 13.500h5.500L10 21l8.500-11H13z", plus: "M12 5v14M5 12h14", x: "M6 6l12 12M18 6 6 18", dots: "M5 12h.01M12 12h.01M19 12h.01", down: "m6 9 6 6 6-6", check: "m5 12.500 4.500 4.500L19 7.500", clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3 2", stop: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM5.800 5.800l12.400 12.400", warn: "M12 4 2.500 20h19zM12 10v4M12 17v.01",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1", qr: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2M20 14v6h-6", moon: "M20 14.500A8.500 8.500 0 0 1 9.500 4 8.500 8.500 0 1 0 20 14.500Z", out: "M14 4h6v16h-6M10 8l-4 4 4 4M6 12h9", find: "M10.500 17.500a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM16 16l4.500 4.500", side: "M20 4v16M15 12H4M8 8l-4 4 4 4",
  grip: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01", edit: "M4 20h4L19.500 8.500l-4-4L4 16zM13 7l4 4", reset: "M4 12a8 8 0 1 0 2.500-5.800M4 4v4.500h4.500", phone: "M7 2.500h10v19H7zM11 18.500h2", data: "M4 20V10M10 20V4M16 20v-7M21 20H3", up: "M12 19V5M6 11l6-6 6 6", dn: "M12 5v14M6 13l6 6 6-6", globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3 12h18M12 3c3 3 3.500 6 3.500 9S15 18 12 21c-3-3-3.500-6-3.500-9S9 6 12 3Z", menu: "M4 7h16M4 12h16M4 17h16", send: "M20.500 3.500 10 14M20.500 3.500 14 20.500l-4-6.500-6.500-4z",
};
export const I = ({ n, c }) => <svg class={"i " + (c || "")} viewBox="0 0 24 24" aria-hidden="true"><path d={P[n]} stroke-width={n === "dots" || n === "grip" ? 3 : undefined} /></svg>;
/** The app's icon, the same picture as on a phone or a computer. */
export const Logo = () => <img class="m" src={ICON} alt="" />;
export const Mark = ({ c = "m" }) => <svg class={c} viewBox="0 0 32 32" aria-hidden="true">{MARK.map((d) => <path key={d} d={d} />)}</svg>;
export const Word = () => <span class="word" dir="ltr" role="img" aria-label="AcclineVPN by Accountor"><svg viewBox="0 -1 429 41" width="126" height="12">{WORD.map((d) => <path key={d} d={d} />)}</svg><small>by Accountor</small></span>;
export const Flag = ({ c, l }) => (c ? <img class={"fl" + (l ? " l" : "")} src={`assets/flags/${c}.svg`} alt={c} /> : <span class={"fl" + (l ? " l" : "")} style="background:var(--soft2)" />);
const COL = ["#dcebff", "#dcf5e4", "#ffefc7", "#ebe3ff", "#ffe0ea", "#e6ebf2"], TXT = ["#1257b8", "#146c3c", "#855300", "#5630b8", "#a81f49", "#425062"];
export const Ava = ({ name }) => { const w = name.trim().split(/[\s._@-]+/), k = [...name].reduce((a, c) => a + c.codePointAt(0), 0) % 6; return <span class="ava" aria-hidden="true" style={{ background: COL[k], color: TXT[k] }}>{([...w[0]][0] + (w[1] ? [...w[1]][0] || "" : [...w[0]][1] || "")).toUpperCase()}</span>; };
export const Btn = ({ kind = "", icon, children, busy, ...p }) => <button type="button" class={"btn " + kind + (icon && !children ? " icon" : "")} disabled={busy || p.disabled} {...p}>{icon && <I n={icon} />}{children}</button>;
const ST = { active: ["ok", "check"], waiting: ["blue", "clock"], limited: ["warn", "data"], expired: ["err", "x"], paused: ["warn", "clock"], disabled: ["", "stop"] };
export const Status = ({ s }) => <span class={"st " + ST[s][0]}><I n={ST[s][1]} />{t(s)[0].toUpperCase() + t(s).slice(1)}</span>;
export const St = ({ k, n, children }) => <span class={"st " + k}><I n={n} />{children}</span>;
export const Switch = ({ label, hint, value, set }) => <label class="sw"><input type="checkbox" role="switch" checked={value} onChange={(e) => set(e.target.checked)} /><span>{label}{hint && <div class="hint">{hint}</div>}</span></label>;
export const Field = ({ label, hint, children }) => <label class="f"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
export const Meter = ({ v }) => <div class={"meter " + (v >= 1 ? "full" : v > 0.85 ? "hot" : "")}><i style={{ width: Math.min(100, Math.max(0, v * 100)) + "%" }} /></div>;
export const Tabs = ({ list, on, set }) => <div class="tabs" role="tablist">{list.map(([k, l]) => <button type="button" role="tab" aria-selected={on === k} onClick={() => set(k)}>{t(l)}</button>)}</div>;
/** Choices side by side, with a thumb that slides to the one that is on. */
export function Seg({ list, on, set, c = "" }) {
  const ref = useRef(), thumb = useRef();
  useLayoutEffect(() => { const b = ref.current.querySelector('[aria-pressed="true"]'), i = thumb.current; i.style.opacity = b ? 1 : 0; if (b) { i.style.width = b.offsetWidth + "px"; i.style.transform = `translateX(${b.offsetLeft}px)`; } });
  return <div class={"seg " + c} ref={ref} dir="auto"><i ref={thumb} />{list.map(([k, l, n]) => <button type="button" aria-pressed={on === k} onClick={() => set(k)}>{t(l)}{n !== undefined && <small>{n}</small>}</button>)}</div>;
}
export function QR({ text }) {
  const svg = useMemo(() => { try { const q = qrcode(0, "L"); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); } catch { return ""; } }, [text]);
  return <div class="qr" role="img" aria-label="QR" dangerouslySetInnerHTML={{ __html: svg }} />;
}
export function Dialog({ title, close, children, foot, wide, submit, bare }) {
  const ref = useRef(), leave = () => { const d = ref.current; if (!d || matchMedia("(prefers-reduced-motion: reduce)").matches) return close(); d.classList.add("out"); setTimeout(() => { close(); d.classList.remove("out"); }, 160); };
  useEffect(() => { ref.current.showModal(); }, []);
  const body = bare ? children : <><div class="dh"><h2 class="grow">{title}</h2><Btn kind="quiet" icon="x" aria-label={t("Close")} onClick={leave} /></div><div class="db">{children}</div>{foot && <div class="df">{foot}</div>}</>;
  return <dialog ref={ref} class={wide ? "wide" : ""} aria-label={title} onCancel={(e) => { e.preventDefault(); leave(); }} onMouseDown={(e) => e.target === ref.current && leave()}>
    {submit ? <form onSubmit={(e) => { e.preventDefault(); submit(); }}>{body}</form> : body}</dialog>;
}
let askSet = () => {};
export const ask = (title, text, yes) => new Promise((done) => askSet({ title, text, yes, done }));
export function Ask() {
  const [a, set] = useState(null); askSet = set;
  if (!a) return null;
  const end = (v) => { set(null); a.done(v); };
  return <Dialog title={a.title} close={() => end(false)} foot={<><Btn onClick={() => end(false)}>{t("Cancel")}</Btn><Btn kind="danger" onClick={() => end(true)}>{a.yes}</Btn></>}><p>{a.text}</p></Dialog>;
}
export function Toast() {
  const [m, set] = useState(null), ref = useRef(); onToast(set);
  useEffect(() => { if (!m) return; try { ref.current.showPopover(); } catch {} const i = setTimeout(() => set(null), m.ms || (m.bad ? 7000 : 2400)); return () => clearTimeout(i); }, [m]);
  return m && <div key={m.k} ref={ref} popover="manual" class={"toast " + (m.bad ? "bad" : "")} role={m.bad ? "alert" : "status"}>{m.m}</div>;
}
function usePop() {
  const [open, set] = useState(false), ref = useRef();
  useEffect(() => { if (!open) return; const f = (e) => { if (e.key === "Escape" || (e.type === "mousedown" && !ref.current?.contains(e.target))) set(false); }; addEventListener("mousedown", f); addEventListener("keydown", f); return () => { removeEventListener("mousedown", f); removeEventListener("keydown", f); }; }, [open]);
  return [open, set, ref];
}
export function Menu({ items, label, up, children, side = "r" }) {
  const [open, set, ref] = usePop();
  return <div class="pop" ref={ref} onClick={(e) => e.stopPropagation()}>{children ? <Btn onClick={() => set(!open)} aria-expanded={open}>{children}<I n="down" /></Btn> : <Btn kind="quiet" icon="dots" aria-label={label || t("More")} aria-expanded={open} onClick={() => set(!open)} />}
    {open && <div class={"menu " + side + (up ? " u" : "")}>{items.filter(Boolean).map(([l, f, d]) => <button type="button" class={d ? "bad" : ""} onClick={() => { set(false); f(); }}>{l}</button>)}</div>}</div>;
}
/* A filter pill: dashed when idle, solid when it narrows the list. */
export function Pill({ label, options, value, set }) {
  const [open, setO, ref] = usePop(), cur = options.find((o) => o[0] === value);
  return <div class="pop" ref={ref}><button type="button" class={"pill " + (value ? "on" : "")} aria-expanded={open} onClick={() => setO(!open)}>{value && cur ? cur[1] : label}<I n="down" /></button>
    {open && <div class="menu"><button type="button" onClick={() => { set(""); setO(false); }}>{t("All")}{!value && <I n="check" />}</button>{options.map(([k, l, n]) => <button type="button" onClick={() => { set(k); setO(false); }}>{l}{n !== undefined && <span class="mute">{n}</span>}{value === k && <I n="check" />}</button>)}</div>}</div>;
}
/* A detail card that floats over the list and can be moved by its header. */
export function Float({ title, close, tools, children, foot }) {
  const ref = useRef(), [pos, set] = useState(null);
  useLayoutEffect(() => { const w = ref.current.offsetWidth, rail = innerWidth > 1180 ? 330 : 30, rtl = document.dir === "rtl"; set({ left: rtl ? rail : innerWidth - w - rail, top: 96 }); }, []);
  useEffect(() => { const f = (e) => e.key === "Escape" && !document.querySelector("dialog[open]") && close(); addEventListener("keydown", f); return () => removeEventListener("keydown", f); }, [close]);
  const drag = (e) => { if (e.target.closest("button") || innerWidth <= 900) return; e.preventDefault(); const dx = e.clientX - pos.left, dy = e.clientY - pos.top, mv = (v) => set({ left: Math.max(8, Math.min(innerWidth - 120, v.clientX - dx)), top: Math.max(8, Math.min(innerHeight - 60, v.clientY - dy)) }), up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); }; addEventListener("pointermove", mv); addEventListener("pointerup", up); };
  return <aside class="float up" ref={ref} aria-label={title} style={pos ? { left: pos.left + "px", top: pos.top + "px", maxHeight: `calc(100dvh - ${pos.top + 12}px)` } : { visibility: "hidden" }}><header onPointerDown={drag}><I n="grip" /><span class="grow one" dir="auto">{title}</span>{tools}<Btn kind="quiet" icon="x" aria-label={t("Close")} onClick={close} /></header><div class="in">{children}</div>{foot && <footer>{foot}</footer>}</aside>;
}
let names; export const country = (c) => { names = names?.l === loc() ? names : { l: loc(), f: new Intl.DisplayNames([loc()], { type: "region" }) }; try { return names.f.of(c); } catch { return c; } };
