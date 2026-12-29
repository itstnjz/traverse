// The support connection: a way to sign in when the subscription's own link does not open on a restricted network. It goes to
// any of the locations with a sign-in that belongs to the app, and they let it reach subscriptions only (support.go).
// Nothing else on the device uses it: there is no VPN and no system proxy, just this app's own requests.
import { bridge } from "./bridge.js";
import { parseLink, buildConfig, readMetrics, DEFAULTS } from "./engine.js";
import { tries } from "./flux.js";
import { INSIDE } from "./home.js";
import { load, save } from "./i18n.js";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/* The ways in: those built into the app, or newer ones that came with the signed list of updates. */
const built = typeof __SUPPORT__ === "undefined" ? null : __SUPPORT__;
export const learnSupport = (s) => { if (Array.isArray(s?.links) && s.links.length && (s.at || 0) > (load("support", null)?.at || 0)) save("support", { at: s.at, links: s.links.slice(0, 40).map(String) }); };
const best = () => { const l = load("support", null); return l && l.at > (built?.at || 0) ? l : built; };
export const hasSupport = () => (globalThis.__support ?? !!best()?.links?.length) && !!bridge.start && bridge.platform !== "clip" && bridge.platform !== "ios";
let run = 0, on = false, busy = Promise.resolve();
/** Opens it, and returns true once the server has answered through it. */
export async function openSupport() {
  if (on) return true; const id = ++run, live = () => run === id, servers = (best()?.links || []).map(parseLink).filter((x) => x && !x.native);
  if (bridge.platform === "preview") { await sleep(1500); return (on = live()); }
  const o = { ...DEFAULTS, ads: false, bypass: false, sysProxy: false, whole: false, kill: false, turbo: false, sitesVpn: [], sitesDirect: [], lan: false };
  // The usual ways, then with the greeting cut into pieces, which hides the name in it from filters, and then once more.
  let n = 0; for (const more of [{}, { fragment: "all" }, {}, { fragment: "all" }]) for await (const doors of tries(servers, { ping: bridge.ping, memory: load("doors", {}), rounds: 2 })) {
    if (!live()) return false;
    try {
      await (busy = bridge.start(buildConfig(doors, { ...o, ...more, platform: "own", geo: false, ports: await bridge.ports(0), probe: INSIDE + "/s/support.json" }), "AcclineVPN", { ...o, own: true, dnsIp: "1.1.1.1", fresh: true }));
      for (const end = Date.now() + (n++ ? 8000 : 6000); Date.now() < end && live(); ) { await sleep(120); const m = await bridge.metrics().then(readMetrics).catch(() => null); if (m?.best >= 0) return (on = true); }
    } catch (e) { if (e.code === "DENIED") throw e; }
    if (live()) await bridge.stop().catch(() => {});
  }
  return false;
}
export async function closeSupport() { const was = on || run; run++; on = false; await busy.catch(() => {}); if (was) await bridge.stop().catch(() => {}); }
export const supportOn = () => on;
