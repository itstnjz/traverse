// Two gestures for fingers only: a sheet follows the finger down and closes, and the cards on the home screen stretch and snap back.
const finger = () => matchMedia("(pointer: coarse)").matches;

/** may tells whether a movement could be ours, start begins it, then come move and end. */
function pull(el, { may, start, move, end }) {
  let x = 0, y = 0, on = 0, held = 0, from = 0, last = 0, at = 0, v = 0; // on: 0 waiting, 1 ours, -1 not ours
  const down = (e) => { if (on === 1) { on = -1; end(last, 0); return; } on = e.touches.length === 1 && finger() ? 0 : -1; held = 0; x = e.touches[0].clientX; y = e.touches[0].clientY; };
  const go = (e) => {
    if (on < 0) return; const p = e.touches[0], dx = p.clientX - x, dy = p.clientY - y;
    if (!on) {
      if (!dx && !dy) return; const ours = Math.abs(dy) > Math.abs(dx) && e.cancelable && may(dy, e.target);
      // Safari scrolls by itself unless the first movement is taken, long before it is clear that this is no tap.
      if (Math.abs(dx) < 7 && Math.abs(dy) < 7) { if (ours) { e.preventDefault(); held = 1; } return; }
      if (!ours) { on = -1; return; } start(); on = 1; from = p.clientY; last = v = 0; at = e.timeStamp;
    }
    e.preventDefault(); const d = p.clientY - from, dt = e.timeStamp - at; if (dt > 0) { v = v * 0.4 + ((d - last) / dt) * 0.6; at = e.timeStamp; } last = d; move(d);
  };
  const up = (e) => {
    const lost = e.type === "touchcancel";
    if (on === 1) { if (e.cancelable) e.preventDefault(); end(last, lost || e.timeStamp - at > 90 ? 0 : v, lost); }
    else if (!on && held && !lost && e.cancelable) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); } // a tap with a trembling finger
    on = -1;
  };
  const list = [["touchstart", down, { passive: true }], ["touchmove", go, { passive: false }], ["touchend", up], ["touchcancel", up]];
  list.forEach(([n, f, o]) => el.addEventListener(n, f, o)); return () => list.forEach(([n, f, o]) => el.removeEventListener(n, f, o));
}

/** Down closes, but only from the top: anywhere else the finger scrolls. */
export function sheetDrag(el, veil, close) {
  let timer = 0;
  const free = () => { clearTimeout(timer); timer = 0; el.style.transition = el.style.transform = veil.style.transition = veil.style.opacity = ""; };
  const off = pull(el, {
    may(dy, n) {
      if (dy < 0 || timer || n.closest("input,textarea,select")) return false;
      for (; n; n = n.parentElement) { if (n.scrollTop > 0) return false; if (n === el) break; }
      return true;
    },
    start() { el.style.transition = veil.style.transition = "none"; },
    move(d) { d = Math.max(0, d); el.style.transform = `translate3d(0,${d}px,0)`; veil.style.opacity = Math.max(0, 1 - d / el.offsetHeight); },
    end(d, v, lost) {
      if (lost || !(d > Math.min(110, el.offsetHeight * 0.28) && v > -0.1) && !(v > 0.35 && d > 16)) { el.style.transition = "transform .42s cubic-bezier(.2,.8,.2,1)"; veil.style.transition = ""; el.style.transform = "translate3d(0,0,0)"; veil.style.opacity = ""; timer = setTimeout(free, 430); return; }
      const ms = Math.round(Math.max(130, Math.min(280, (el.offsetHeight - d) / Math.max(v, 1.6)))); el.style.transition = `transform ${ms}ms cubic-bezier(.3,.6,.4,1)`; veil.style.transition = `opacity ${ms}ms linear`; el.style.transform = "translate3d(0,105%,0)"; veil.style.opacity = 0;
      timer = setTimeout(() => { close(); timer = setTimeout(free, 60); }, ms); // the class goes first, so nothing jumps
    },
  });
  return () => { off(); free(); };
}

/** The cards give way like a spring, the lower the more, and come back when they are let go. */
export function stretch(el) {
  let raf = 0, at = 0, x = 0, v = 0; const put = () => el.style.setProperty("--pull", x.toFixed(2) + "px"), soft = (d) => (d < 0 ? -34 : 72) * (1 - 1 / (Math.abs(d) / 130 + 1)), box = el.closest(".page");
  const off = pull(el, {
    may(dy, n) { if (n.closest(".power")) return false; const room = box.scrollHeight - box.clientHeight; if (room > 1 && !(dy > 0 ? box.scrollTop <= 0 : box.scrollTop >= room - 1)) return false; return true; },
    start() { cancelAnimationFrame(raf); el.classList.add("held"); },
    move(d) { x = soft(d); put(); },
    end(d, s) {
      el.classList.remove("held"); v = Math.max(-900, Math.min(900, s * 350)); at = 0;
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) { x = 0; put(); return; }
      const step = (t) => { let dt = at ? Math.min(0.032, (t - at) / 1000) : 0.016; at = t; for (; dt > 0; dt -= 0.004) { const h = Math.min(dt, 0.004); v += (-340 * x - 21 * v) * h; x += v * h; } if (Math.abs(x) < 0.15 && Math.abs(v) < 4) { x = 0; el.style.removeProperty("--pull"); return; } put(); raf = requestAnimationFrame(step); };
      raf = requestAnimationFrame(step);
    },
  });
  return () => { off(); cancelAnimationFrame(raf); };
}
