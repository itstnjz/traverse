// Whether this device is connected to any network. That is known at once and needs no website, so it also works where many are blocked.
import { useEffect, useState } from "preact/hooks";
import { bridge } from "./bridge.js";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const online = async () => { if (navigator.onLine === false) return false; try { return bridge.online ? (await bridge.online()) !== false : true; } catch { return true; } };
/** Resolves after ms, or as soon as the network is back. */
export async function calmDown(ms, live) { const end = Date.now() + ms; let off = !(await online()); while (live()) { if (off) { if (await online()) return true; } else if (Date.now() >= end) return false; else if (!(await online())) off = true; await sleep(700); } return false; }
export function useOnline() {
  const [on, set] = useState(true);
  useEffect(() => { let miss = 0, busy = false; const f = async () => { if (busy || document.hidden) return; busy = true; miss = (await online()) ? 0 : miss + 1; busy = false; set(miss < 2); }, g = () => { miss = navigator.onLine === false ? 1 : 0; f(); }, i = setInterval(f, 1500); f(); addEventListener("online", g); addEventListener("offline", g); document.addEventListener("visibilitychange", f); return () => { clearInterval(i); removeEventListener("online", g); removeEventListener("offline", g); document.removeEventListener("visibilitychange", f); }; }, []);
  return on;
}
