// node test/ikev2-win.mjs HOST [LINKS_FILE]: dials with the app's code. With a links file, takes the sign-in from the panel's own ikev2:// link.
import fs from "node:fs"; import os from "node:os"; import { createRequire } from "node:module"; import { parseLink } from "../src/engine.js";
const n = createRequire(import.meta.url)("../electron/native.cjs"), f = process.argv[3];
const s = f ? parseLink(fs.readFileSync(f, "utf8").split("\n").find((l) => l.startsWith("ikev2://")).trim()) : { host: process.argv[2], login: "sara", pass: "se&<cret'\"é" };
const dir = fs.mkdtempSync(os.tmpdir() + "/ik-"), api = n(dir, "", (m) => console.log("notice", m)), t = Date.now();
// The page comes from an address that only the server has, so it can arrive only through the VPN.
try { await api.ikev2Start(s); console.log("CONNECTED in", Date.now() - t, "ms; status", await api.ikev2Status()); if (f) { const count = async () => { for (let i = 0; i < 25; i++) { try { return await api.traffic(); } catch { await new Promise((r) => setTimeout(r, 1000)); } } throw new Error("no counters"); }, x = (await count()).stats.outbound["px-0"]; const r = await fetch("http://203.0.113.5:8000/", { signal: AbortSignal.timeout(20000) }), b = await r.arrayBuffer(); console.log("TRAFFIC", b.byteLength, "bytes through the VPN"); if (b.byteLength !== 5000000) throw new Error("incomplete"); await new Promise((r) => setTimeout(r, 3000)); const y = await count(), d = y.stats.outbound["px-0"].downlink - x.downlink; console.log("COUNTED", d, "bytes; ping", y.observatory["px-0"].delay, "ms"); if (d < 5000000 || d > 7000000) throw new Error("wrong count"); } }
catch (e) { console.log("RESULT", e.message, "after", Date.now() - t, "ms"); process.exitCode = f ? 1 : 0; }
finally { await api.ikev2Stop(); await new Promise((r) => setTimeout(r, 1500)); console.log("status after stop", await api.ikev2Status()); }
// Windows counts dials: after a second one, a single hang-up leaves the VPN on. And an app that was opened again did not dial at all.
if (f && !process.exitCode) {
  const { execFileSync, execFile } = await import("node:child_process"), ps = (c) => execFileSync("powershell", ["-NoProfile", "-Command", c]).toString().trim(), ok = (t, v) => { console.log(v ? "ok  " : "FAIL", t); if (!v) process.exitCode = 1; };
  await api.ikev2Start(s); const script = dir + "/again.ps1"; fs.writeFileSync(script, "\ufeff" + createRequire(import.meta.url)("../electron/ikev2-win.cjs").script);
  await new Promise((r) => execFile("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script], { env: { ...process.env, TRAVERSE_NAME: "AcclineVPN " + s.host, TRAVERSE_USER: s.login, TRAVERSE_PASS: s.pass } }, (e, out) => { console.log("second dial:", String(out).trim()); r(); }));
  const later = n(dir, "", () => {}); ok("the app finds a VPN that is already on", (await later.ikev2Found())?.host === s.host);
  await later.ikev2Stop(); ok("one Disconnect ends it, although it was dialed twice", !(await api.ikev2Status()) && !execFileSync("rasdial").toString().includes(s.host));
  const p = api.ikev2Start(s).then(() => "on", (e) => e.message); await new Promise((r) => setTimeout(r, 700)); await api.ikev2Stop(); console.log("called off:", await p); ok("Disconnect while it is still connecting", !execFileSync("rasdial").toString().includes(s.host));
  if (process.argv[4] === "clean") { const left = () => ps("@(Get-VpnConnection -AllUserConnection | Where-Object Name -match '^(AcclineVPN|Traverse) ').Count; @(Get-ChildItem Cert:\\LocalMachine\\Root | Where-Object Subject -match ' VPN$').Count").replace(/\s+/g, " "); console.log("entries and certificates before:", left()); await api.clean(); console.log("after:", left()); ok("deleting the app takes its VPN entry and certificate along", left() === "0 0"); }
}
process.exit(process.exitCode || 0);
