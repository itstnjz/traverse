import { Spring } from "./beam.js";
const MARKS = [0, 5, 10, 25, 50, 100, 250, 500, 1000], A0 = Math.PI * 0.75, SW = Math.PI * 1.5;
export const pos = (v) => { for (let i = 1; i < MARKS.length; i++) if (v <= MARKS[i]) return (i - 1 + (v - MARKS[i - 1]) / (MARKS[i] - MARKS[i - 1])) / (MARKS.length - 1); return 1; };
export function startDial(cv, num) {
  const g = cv.getContext("2d"), d = new Spring(0, 7), u = new Spring(0, 7), n = new Spring(0, 9), lit = new Spring(0, 5);
  let raf = 0, last = 0, S = 0, dead = false, wave = 0;
  const size = () => { const r = cv.clientWidth, k = Math.min(devicePixelRatio || 1, 3); cv.width = cv.height = r * k; S = r; g.setTransform(k, 0, 0, k, 0, 0); wake(); };
  const arc = (r, a, b, w, c) => { g.beginPath(); g.arc(S / 2, S / 2, r, a, b); g.lineWidth = w; g.strokeStyle = c; g.lineCap = "round"; g.stroke(); };
  const dot = (r, a, c) => { const x = S / 2 + Math.cos(a) * r, y = S / 2 + Math.sin(a) * r; g.fillStyle = c; g.globalAlpha = 0.22; g.beginPath(); g.arc(x, y, 12, 0, 7); g.fill(); g.globalAlpha = 1; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); };
  const draw = (now) => {
    raf = 0; if (dead || !S) return; const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016); last = now; [d, u, n, lit].forEach((s) => s.step(dt)); wave += dt;
    g.clearRect(0, 0, S, S); const R = S / 2 - 16, gl = g.createRadialGradient(S / 2, S / 2, S * 0.05, S / 2, S / 2, S * 0.46); gl.addColorStop(0, `rgba(61,245,189,${0.17 * lit.x * (0.88 + 0.12 * Math.sin(wave * 3))})`); gl.addColorStop(1, "rgba(61,245,189,0)"); g.fillStyle = gl; g.fillRect(0, 0, S, S);
    arc(R, A0, A0 + SW, 5, "#1d2424"); arc(R - 15, A0, A0 + SW, 3, "#1a2020");
    const gr = g.createLinearGradient(0, S, S, 0); gr.addColorStop(0, "#127a63"); gr.addColorStop(1, "#3df5bd"); const gb = g.createLinearGradient(0, S, S, 0); gb.addColorStop(0, "#17597a"); gb.addColorStop(1, "#38bdf0");
    if (d.x > 0.002) { arc(R, A0, A0 + SW * d.x, 5, gr); dot(R, A0 + SW * d.x, "#3df5bd"); } if (u.x > 0.002) { arc(R - 15, A0, A0 + SW * u.x, 3, gb); dot(R - 15, A0 + SW * u.x, "#38bdf0"); }
    g.font = `500 ${Math.max(10, S * 0.036)}px Sora`; g.textAlign = "center"; g.textBaseline = "middle"; MARKS.forEach((m, i) => { const p = i / (MARKS.length - 1), a = A0 + SW * p, near = Math.max(0, 1 - Math.abs(Math.max(d.x, u.x) - p) * 7) * lit.x; g.fillStyle = `rgba(${200 + 30 * near},${215 + 30 * near},${212 + 20 * near},${0.42 + 0.58 * near})`; g.fillText(m, S / 2 + Math.cos(a) * (R - 38), S / 2 + Math.sin(a) * (R - 38)); });
    num(n.x); if (![d, u, n, lit].every((s) => s.still) || lit.to) wake();
  };
  const wake = () => { if (!raf && !dead) raf = requestAnimationFrame(draw); }, ro = new ResizeObserver(size); ro.observe(cv);
  return { set(o) { if ("down" in o) d.to = pos(o.down); if ("up" in o) u.to = pos(o.up); if ("num" in o) n.to = o.num; if ("run" in o) lit.to = o.run ? 1 : 0; last = raf ? last : 0; wake(); }, stop() { dead = true; ro.disconnect(); } };
}
