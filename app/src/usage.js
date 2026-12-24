// How much data went through the VPN, day by day. Counted on this device from what Xray reports, and kept here only.
import { load, save } from "./i18n.js";
const KEEP = 60; let days = load("days", {}), last = load("count", null), due = 0; const ears = new Set();
export const dayKey = (d = new Date()) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const write = () => { due = 0; const k = Object.keys(days).sort().slice(-KEEP); days = Object.fromEntries(k.map((x) => [x, days[x]])); save("days", days); save("count", last); };
if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => document.hidden && due && write());
/** Counters begin again at zero with every start of Xray. For the system's own VPN the first reading is only a starting point. */
export const restart = (known = true) => { last = known ? { u: 0, d: 0 } : null; save("count", last); };
/** Takes a reading of the counters. What passed since the last one, also while the app was closed, belongs to today. */
export function count(u, d, now = Date.now()) {
  if (last) { const du = u >= last.u ? u - last.u : u, dd = d >= last.d ? d - last.d : d; if (du + dd > 0) { const k = dayKey(new Date(now)), x = days[k] || [0, 0]; days = { ...days, [k]: [x[0] + dd, x[1] + du] }; ears.forEach((f) => f()); } }
  last = { u, d }; due ||= now; if (now - due > 8000 || now < due) write();
}
export const listen = (f) => { ears.add(f); return () => ears.delete(f); };
/** The last n days, oldest first: { k, date, d, u, t }. */
export const recent = (n, now = new Date()) => Array.from({ length: n }, (_, i) => { const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (n - 1 - i)), k = dayKey(date), [d, u] = days[k] || [0, 0]; return { k, date, d, u, t: d + u }; });
export const _set = (x) => { days = x; last = null; };
