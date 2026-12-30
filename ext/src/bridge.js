// What the screens of the app ask their device for, as far as a browser has it. It stands in for app/src/bridge.js (build.mjs).
const api = globalThis.browser || globalThis.chrome;
export const bridge = {
  platform: "browser", ext: true, firefox: !!api.proxy.onRequest,
  ask: (m) => api.runtime.sendMessage(m),
  openUrl: (url) => api.tabs.create({ url }),
  clipboard: () => navigator.clipboard.readText(),
  /** The address that websites see. Fetched by this page, so it goes the way that every page goes. */
  async myIp() {
    for (const u of ["https://www.cloudflare.com/cdn-cgi/trace", "https://1.1.1.1/cdn-cgi/trace"]) {
      try { const r = await fetch(u, { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(7000) }); if (r.ok) return (await r.text()).slice(0, 4000); } catch { /* the next one */ }
    }
    throw Error("no answer");
  },
  /** The time a small request takes through the location, there and back. The first one opens the connection and does not count. */
  async trip() {
    let best = 0;
    for (let i = 0; i < 3; i++) {
      const at = performance.now();
      try { await fetch("https://www.gstatic.com/generate_204", { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(5000) }); } catch { return 0; }
      const ms = performance.now() - at; if (i) best = best ? Math.min(best, ms) : ms;
    }
    return Math.max(1, Math.round(best));
  },
};
