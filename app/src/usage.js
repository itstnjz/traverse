// How much data the person used, day by day. The panel counts it for all of their devices together, so it is the same on
// each of them and an update of the app cannot lose it. What this device sent since the last answer is added on top, which
// keeps today's number moving. Without a panel (a person's own configs) the device's own count is all there is.
import { load, save } from "./i18n.js";
const KEEP = 60; let days = load("days", {}), last = load("count", null), srv = load("server-days", null), due = 0; const ears = new Set();
export const dayKey = (d = new Date()) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const tell = () => ears.forEach((f) => f());
const write = () => { due = 0; const k = Object.keys(days).sort().slice(-KEEP); days = Object.fromEntries(k.map((x) => [x, days[x]])); save("days", days); save("count", last); if (srv) save("server-days", srv); };
if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => document.hidden && due && write());
/** Counters begin again at zero with every start of Xray. For the system's own VPN the first reading is only a starting point. */
export const restart = (known = true) => { last = known ? { u: 0, d: 0 } : null; save("count", last); };
/** Takes a reading of the counters. What passed since the last one, also while the app was closed, belongs to today. */
export function count(u, d, now = Date.now()) {
  if (last) { const du = u >= last.u ? u - last.u : u, dd = d >= last.d ? d - last.d : d; if (du + dd > 0) { const k = dayKey(new Date(now)), x = days[k] || [0, 0]; days = { ...days, [k]: [x[0] + dd, x[1] + du] }; if (srv) srv.own[k] = (srv.own[k] || 0) + du + dd; tell(); } }
  last = { u, d }; due ||= now; if (now - due > 8000 || now < due) write();
}
const back = (k, i) => { const [y, m, d] = k.split("-").map(Number); return dayKey(new Date(y, m - 1, d - i)); };
/** The panel's answer: "2026-12-26;a,b,…", the newest day first. id tells one subscription from another. */
export function server(text, id) {
  const m = /^(\d{4}-\d\d-\d\d);([0-9a-z,]+)$/.exec(text || ""); if (!m) { if (srv && srv.id !== id) { srv = null; save("server-days", null); tell(); } return; }
  const l = {}; m[2].split(",").forEach((x, i) => { l[back(m[1], i)] = parseInt(x, 36) || 0; });
  // The panel hears of traffic a few seconds late. Today never goes backwards for that.
  const same = srv?.id === id, was = same ? of(m[1]) : 0; if (was > l[m[1]] && was - l[m[1]] < 2 ** 28) l[m[1]] = was; srv = { id, l, top: m[1], own: {} }; save("server-days", srv); tell();
}
const of = (k) => (srv ? (srv.l[k] || 0) + (srv.own[k] || 0) : (days[k] || [0, 0])[0] + (days[k] || [0, 0])[1]);
/** Whether the numbers are those of all devices. */
export const shared = () => !!srv;
export const listen = (f) => { ears.add(f); return () => ears.delete(f); };
/** The last n days, oldest first: { k, date, t }. */
export const recent = (n, now = new Date()) => Array.from({ length: n }, (_, i) => { const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (n - 1 - i)), k = dayKey(date); return { k, date, t: of(k) }; });
export const _set = (x) => { days = x; last = null; srv = null; };
