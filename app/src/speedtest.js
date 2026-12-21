// Measures ping, download and upload against Cloudflare's public speed servers.
const H = "https://speed.cloudflare.com/";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function ping(sig) {
  const l = []; let ip = "";
  for (let i = 0; i < 9 && !sig.aborted; i++) { const t = performance.now(), r = await fetch(`${H}__down?bytes=0&r=${Math.random()}`, { cache: "no-store", signal: sig }); if (i > 1) l.push(performance.now() - t); ip ||= r.headers.get("cf-meta-ip") || ""; }
  l.sort((a, b) => a - b); return { ping: l[l.length >> 1] || 0, jitter: l.length ? l[Math.floor(l.length * 0.8)] - l[0] : 0, ip };
}
/** Runs several streams for a fixed time and reports a smoothed rate; the slow start is not counted in the result. */
async function flow(kind, ms, sig, on) {
  let total = 0, stop = false; const t0 = performance.now(), marks = [[0, 0]], ctl = new AbortController(), quit = () => { stop = true; ctl.abort(); };
  sig.addEventListener("abort", quit);
  let fails = 0;
  const down = async () => { while (!stop) { try { const r = await fetch(`${H}__down?bytes=25000000&r=${Math.random()}`, { cache: "no-store", signal: ctl.signal }); if (!r.ok) throw 0; const rd = r.body.getReader(); for (;;) { const { done, value } = await rd.read(); if (done || stop) break; total += value.length; } } catch { if (stop || ++fails > 6) return; await wait(300); } } };
  // Plain posts of growing size, counted when they finish. Progress events would need a permission the server may not give.
  const noise = kind === "up" ? crypto.getRandomValues(new Uint8Array(65536)) : null;
  const up = async () => { let n = 2; while (!stop) { const t = performance.now(); try { const r = await fetch(H + "__up", { method: "POST", body: new Blob(Array(n).fill(noise), { type: "text/plain" }), signal: ctl.signal }); if (!r.ok) throw 0; await r.text(); if (stop) return; total += n * 65536; if (performance.now() - t < 350 && n < 128) n *= 2; } catch { if (stop || ++fails > 6) return; await wait(300); } } };
  const jobs = Array.from({ length: kind === "up" ? 4 : 5 }, (_, i) => wait(i * 120).then(kind === "up" ? up : down));
  while (!stop && performance.now() - t0 < ms) { await wait(100); const n = performance.now() - t0; marks.push([n, total]); const a = marks[Math.max(0, marks.length - 11)]; on(((total - a[1]) * 8) / (n - a[0]) / 1000, Math.min(1, n / ms)); }
  quit(); await Promise.race([Promise.all(jobs), wait(500)]); sig.removeEventListener("abort", quit);
  const end = marks[marks.length - 1], from = marks.find((m) => m[0] > ms * 0.3) || marks[0];
  return end[0] > from[0] ? ((end[1] - from[1]) * 8) / (end[0] - from[0]) / 1000 : 0;
}
export async function runTest(on, sig) {
  on({ phase: "ping" }); const p = await ping(sig); on({ phase: "down", ...p });
  const down = await flow("down", 9000, sig, (v, k) => on({ phase: "down", now: v, k })); if (sig.aborted) throw new Error("stopped"); if (!down) throw new Error("network");
  on({ phase: "up", down, now: 0, k: 0 });
  const up = await flow("up", 8000, sig, (v, k) => on({ phase: "up", now: v, k })); if (sig.aborted) throw new Error("stopped"); if (!up) throw new Error("network");
  const r = { ...p, down, up, at: Date.now() }; on({ phase: "done", ...r, now: 0 }); return r;
}
