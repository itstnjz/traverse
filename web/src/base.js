import { useState, useEffect, useRef, useCallback } from "preact/hooks";
import fa from "./fa.js";

/* ---------- basics ---------- */
export const store = { get(k, d) { try { return localStorage.getItem(k) || d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
export let lang = store.get("traverse-lang", "en");
export const setLang = (l) => { lang = l; store.set("traverse-lang", l); };
export const loc = () => (lang === "fa" ? "fa-IR" : "en-GB");
export const t = (s, ...a) => ((lang === "fa" && fa[s]) || s).replace(/\{(\d)\}/g, (_, i) => a[i]);
export const N = (n, o) => Number(n).toLocaleString(loc(), { maximumFractionDigits: 1, ...o });
export const bytes = (n) => { const u = ["B", "KB", "MB", "GB", "TB", "PB"]; let i = 0; while (n >= 1024 && i < 5) { n /= 1024; i++; } return "\u2066" + N(n, { maximumFractionDigits: i > 1 && n < 100 ? 1 : 0 }) + " " + u[i] + "\u2069"; };
export const rate = (n) => { n *= 8; const u = ["bps", "Kbps", "Mbps", "Gbps"]; let i = 0; while (n >= 1000 && i < 3) { n /= 1000; i++; } return "\u2066" + N(n, { maximumFractionDigits: n < 100 && i ? 1 : 0 }) + " " + u[i] + "\u2069"; };
export const GB = 1073741824;
export const now = () => Date.now() / 1000;
export const ago = (ts) => { if (!ts) return t("never"); const s = ts - now(), f = new Intl.RelativeTimeFormat(loc(), { numeric: "auto", style: "short" }); const a = -s; if (a < 60) return f.format(0, "second"); if (a < 3600) return f.format(Math.round(s / 60), "minute"); if (a < 86400) return f.format(Math.round(s / 3600), "hour"); return f.format(Math.round(s / 86400), "day"); };
export const uptime = (s) => { const d = Math.floor(s / 86400), hh = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); const u = (n, x) => new Intl.NumberFormat(loc(), { style: "unit", unit: x, unitDisplay: "short" }).format(n); return d ? u(d, "day") + " " + u(hh, "hour") : hh ? u(hh, "hour") + " " + u(m, "minute") : u(m, "minute"); };

let onSignedOut = () => {};
export const whenSignedOut = (f) => (onSignedOut = f);
export async function api(method, path, data) {
  let r;
  try { r = await fetch("api" + path, { method, headers: { "X-Traverse": "1", "Content-Type": "application/json" }, body: data === undefined ? undefined : typeof data === "string" ? data : JSON.stringify(data) }); }
  catch { throw new Error(t("The server did not answer. Check your connection.")); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== "/login") onSignedOut();
  if (!r.ok) throw Object.assign(new Error(j.error || r.statusText), j);
  return j;
}
/** Asks again for something that changes. When it is still the same the server says only that, and nothing is drawn again. */
const last = new Map();
export async function look(path) {
  const o = last.get(path); let r;
  try { r = await fetch("api" + path, { headers: { "X-Traverse": "1", ...(o ? { "If-None-Match": o.tag } : {}) }, cache: "no-store" }); } catch { throw new Error(t("The server did not answer. Check your connection.")); }
  if (r.status === 304 && o) return o.v;
  const j = await r.json().catch(() => ({})); if (r.status === 401) onSignedOut(); if (!r.ok) throw Object.assign(new Error(j.error || r.statusText), j);
  const tag = r.headers.get("Etag"); if (tag) { last.set(path, { tag, v: j }); if (last.size > 40) last.delete(last.keys().next().value); } return j;
}
let toastSet = () => {};
export const onToast = (f) => (toastSet = f);
export const toast = (m, bad, ms) => toastSet({ m, bad, ms, k: Math.random() });
export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const fail = (e) => toast(cap(e.message || String(e)), true);
export async function copy(s) {
  try { await navigator.clipboard.writeText(s); }
  catch { const a = document.createElement("textarea"); a.value = s; (document.querySelector("dialog[open]") || document.body).append(a); a.select(); document.execCommand("copy"); a.remove(); }
  toast(t("Copied"));
}
export function useLoad(path, every) {
  const [v, set] = useState(null);
  const load = useCallback(() => look(path).then(set).catch((e) => { if (!every) fail(e); }), [path]);
  useEffect(() => { load(); if (!every) return; const i = setInterval(() => { if (!document.hidden) load(); }, every); return () => clearInterval(i); }, [load]);
  return [v, load, set];
}
export function useWidth() {
  const ref = useRef(), [w, set] = useState(0);
  useEffect(() => { const o = new ResizeObserver(([e]) => set(e.contentRect.width)); o.observe(ref.current); return () => o.disconnect(); }, []);
  return [ref, w];
}

