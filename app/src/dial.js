// The speed gauge: a half circle of ticks that light up one after another.
import { Spring } from "./spring.js";
const MARKS = [0, 5, 10, 25, 50, 100, 250, 500, 1000], N = 51;
export const pos = (v) => { for (let i = 1; i < MARKS.length; i++) if (v <= MARKS[i]) return (i - 1 + (v - MARKS[i - 1]) / (MARKS[i] - MARKS[i - 1])) / (MARKS.length - 1); return 1; };
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export function startDial(cv, num) {
  const g = cv.getContext("2d"), p = new Spring(0, 7), n = new Spring(0, 9), up = new Spring(0, 6), run = new Spring(0, 5);
  let raf = 0, last = 0, W = 0, H = 0, dead = false, t = 0, C;
  const colors = () => { const s = getComputedStyle(cv), v = (k) => rgb(s.getPropertyValue(k).trim()); C = { off: v("--tick"), a: v("--tick-a"), b: v("--tick-b"), c: v("--tick-c") }; };
  const size = () => { const k = Math.min(devicePixelRatio || 1, 3); W = cv.clientWidth; H = cv.clientHeight; cv.width = W * k; cv.height = H * k; g.setTransform(k, 0, 0, k, 0, 0); colors(); wake(); };
  const mix = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k), css = (c) => `rgb(${c.map(Math.round)})`;
  const draw = (now) => {
    raf = 0; if (dead || !W) return; const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016); last = now; [p, n, up, run].forEach((s) => s.step(dt)); t += dt;
    g.clearRect(0, 0, W, H); const R = W / 2 - 5, len = R * 0.19, lit = p.x * N, hot = mix(C.a, C.c, up.x), cool = mix(C.b, C.a, up.x); g.lineCap = "round"; g.lineWidth = Math.max(2.4, W * 0.0098);
    for (let i = 0; i < N; i++) {
      const q = i / (N - 1), a = Math.PI + Math.PI * q, k = Math.max(0, Math.min(1, lit - i)), tip = Math.exp(-((i + 0.5 - lit) ** 2) / 5) * (lit > 0.4 ? 1 : 0), pulse = run.x * (1 - k) * 0.55 * Math.max(0, Math.sin(q * 9 - t * 5)) ** 6;
      const grow = 1 + tip * 0.16, x = Math.cos(a), y = Math.sin(a), r1 = R - len * grow * 0.98, r2 = R + Math.min(3, tip * 3);
      g.strokeStyle = css(mix(C.off, mix(cool, hot, q), Math.max(k, pulse))); g.beginPath(); g.moveTo(W / 2 + x * r1, H - 6 + y * r1); g.lineTo(W / 2 + x * r2, H - 6 + y * r2); g.stroke();
    }
    num(n.x); if (![p, n, up, run].every((s) => s.still) || run.to) wake(); else last = 0;
  };
  const wake = () => { if (!raf && !dead) raf = requestAnimationFrame(draw); }, ro = new ResizeObserver(size), mo = new MutationObserver(() => { colors(); wake(); }); ro.observe(cv); mo.observe(document.documentElement, { attributeFilter: ["data-theme"] }); colors();
  return { set(o) { if ("v" in o) p.to = pos((n.to = o.v)); if ("up" in o) up.to = o.up ? 1 : 0; if ("run" in o) run.to = o.run ? 1 : 0; wake(); }, stop() { dead = true; ro.disconnect(); mo.disconnect(); } };
}
