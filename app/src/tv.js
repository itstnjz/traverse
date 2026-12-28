// Android TV: the page is used with a remote control. The arrows go to the nearest thing on the screen, OK presses it, Back goes back.
import { bridge } from "./bridge.js";
export const tv = !!bridge.tv;
const CAN = 'button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea,[tabindex="0"]';
/** What the arrows can reach: an open sheet stands before everything else. */
function scope() { const s = [...document.querySelectorAll(".sheet.on,.scan")].pop(); return s ? [s] : [...document.querySelectorAll(".page.on,nav,.upbar")]; }
const list = () => [...new Set(scope().flatMap((r) => [...r.querySelectorAll(CAN)]))].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== "hidden"; });
/** The nearest one in a direction. What lies straight ahead is preferred to what is closer but to the side. */
export function nearest(from, all, dir) {
  const flat = dir === "ArrowLeft" || dir === "ArrowRight", ahead = dir === "ArrowRight" || dir === "ArrowDown" ? 1 : -1; let best = null, low = Infinity;
  for (const [i, b] of all.entries()) {
    const start = flat ? (ahead > 0 ? b.left - from.right : from.left - b.right) : ahead > 0 ? b.top - from.bottom : from.top - b.bottom, mid = flat ? (b.left + b.right - from.left - from.right) * ahead : (b.top + b.bottom - from.top - from.bottom) * ahead;
    if (mid <= 4 || start < -Math.min(flat ? b.width : b.height, flat ? from.width : from.height) * 0.6) continue;
    const side = flat ? Math.max(0, b.top - from.bottom, from.top - b.bottom) : Math.max(0, b.left - from.right, from.left - b.right), off = Math.abs(flat ? b.top + b.bottom - from.top - from.bottom : b.left + b.right - from.left - from.right) / 2;
    const v = Math.max(0, start) + side * 3 + off * 0.15 + (side > 0 ? 40 : 0); if (v < low) { low = v; best = i; }
  }
  return best;
}
const show = (e) => { e.focus({ preventScroll: true }); const box = e.closest(".rl"); if (box) e.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" }); let p = e.parentElement; while (p && !(p.scrollHeight > p.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(p).overflowY))) p = p.parentElement; if (p) { const a = e.getBoundingClientRect(), b = p.getBoundingClientRect(), top = a.top - b.top, end = a.bottom - b.top; if (top < 70 || end > b.height - 60) p.scrollBy({ top: top - Math.max(70, (b.height - a.height) / 2), behavior: "smooth" }); } };
/** Where the remote control starts on a page or in a sheet. */
const first = () => { const l = list(), s = scope(); if (s[0]?.matches(".sheet,.scan")) return l.find((e) => e.getAttribute("aria-pressed") === "true" || e.getAttribute("aria-checked") === "true") || l[0]; return l.find((e) => e.matches(".power")) || l.find((e) => e.matches(".slide,.start .field input")) || l.find((e) => !e.closest("nav")) || l[0]; };
const typing = (e) => e?.matches?.("input:not([type=checkbox]):not([type=radio]),textarea");
export function startRemote() {
  document.documentElement.classList.add("tv"); let back = [], was = "", kept = null; addEventListener("focusin", (e) => { kept = e.target; });
  // A list that puts itself in a new order takes the focus off what was chosen.
  const lost = () => (kept?.isConnected && list().includes(kept) ? kept : null);
  addEventListener("keydown", (e) => {
    const on = document.activeElement;
    if (e.key === "Enter" && typing(on) && bridge.keyboard) { // the first OK opens the keyboard, and the one on the keyboard sends
      e.preventDefault(); bridge.keyboard().then((x) => x?.was && on.form && (on.form.requestSubmit ? on.form.requestSubmit() : on.form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true })))).catch(() => {}); return;
    }
    if (!/^Arrow/.test(e.key)) return;
    if (typing(on) && (e.key === "ArrowLeft" || e.key === "ArrowRight") && on.value) return;
    e.preventDefault(); const l = list(), here = on && on !== document.body && l.includes(on) ? on : null; if (!here) { const f = lost(); if (!f) { const g = first(); g && show(g); return; } f.focus({ preventScroll: true }); return dispatchEvent(new KeyboardEvent("keydown", { key: e.key })); }
    const rest = l.filter((x) => x !== here && !x.contains(here) && !here.contains(x)), i = nearest(here.getBoundingClientRect(), rest.map((x) => x.getBoundingClientRect()), e.key);
    if (i !== null) return show(rest[i]);
    let p = here.parentElement; while (p && !(p.scrollHeight > p.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(p).overflowY))) p = p.parentElement; if (p && /Up|Down/.test(e.key)) p.scrollBy({ top: e.key === "ArrowDown" ? 160 : -160, behavior: "smooth" });
  });
  // A sheet that opens takes the remote control, and gives it back when it closes. After a change of page it starts at the page.
  const look = () => {
    const s = [...document.querySelectorAll(".sheet.on,.scan")], p = document.querySelector(".page.on"), now = s.length + "/" + [...document.querySelectorAll(".page")].indexOf(p) + "/" + (p?.className || ""); if (now === was) { if (document.activeElement === document.body || !document.activeElement?.isConnected) { const f = lost() || first(); if (f) show(f); } return; }
    const more = s.length > (+was.split("/")[0] || 0), less = s.length < (+was.split("/")[0] || 0); was = now;
    if (more) back.push(document.activeElement); const old = less ? back.pop() : null; if (!s.length) back = [];
    setTimeout(() => { if (old?.isConnected && list().includes(old)) return show(old); if (document.activeElement?.closest("nav") && !s.length) return; const f = first(); if (f) show(f); }, 60);
  };
  let i = 0; new MutationObserver(() => { i ||= setTimeout(() => { i = 0; look(); }, 90); }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] }); setTimeout(look, 400);
}
