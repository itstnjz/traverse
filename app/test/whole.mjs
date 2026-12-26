// Windows and Mac only, with administrator rights: installs the real helper and sends this computer's real traffic
// through it to a Traverse server on the same computer. node test/whole.mjs XRAY_FOLDER HELPER_BIN_FOLDER
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import net from "node:net"; import https from "node:https"; import dns from "node:dns"; import assert from "node:assert"; import { spawn, execFileSync } from "node:child_process"; import { createRequire } from "node:module";
import { parseLink, buildConfig } from "../src/engine.js";
const require = createRequire(import.meta.url), bin = path.resolve(process.argv[2]), W = fs.mkdtempSync(os.tmpdir() + "/whole-"), win = process.platform === "win32", x = win ? ".exe" : "", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const K = { s: "0BxmxDn3jOSNzoRgG+R0AoJDdgLZs/VkOzpdUPdBCVI=", S: "", c: "", C: "" }; // filled below
{ const c = await import("node:crypto"); for (const [a, b] of [["s", "S"], ["c", "C"]]) { const k = c.generateKeyPairSync("x25519"); K[a] = Buffer.from(k.privateKey.export({ format: "jwk" }).d, "base64url").toString("base64"); K[b] = Buffer.from(k.publicKey.export({ format: "jwk" }).x, "base64url").toString("base64"); } }
const wgIn = (port, mask) => JSON.stringify({ tag: "wg" + port, listen: "127.0.0.1", port, protocol: "wireguard", settings: { secretKey: K.s, address: ["10.79.255.1"], mtu: 1280, peers: [{ publicKey: K.C, allowedIPs: ["10.80.0.8/32"] }] }, ...(mask ? { streamSettings: { finalmask: { udp: [{ type: "salamander", settings: { password: mask } }] } } } : {}) });
setTimeout(() => { console.log("too slow"); process.exit(9); }, 300000).unref();
const id = "bbe44117-15ee-4d33-a6ff-31efc106ba0e", ports = [18080, 18081, 18082], server = path.join(W, "traverseserver" + x);
for (const f of ["geoip.dat", "geosite.dat"]) fs.copyFileSync(path.join(bin, f), path.join(W, f)); fs.copyFileSync(path.join(bin, "xray" + x), server); fs.chmodSync(server, 0o755);
fs.writeFileSync(W + "/server.json", JSON.stringify({ log: { access: W + "/access", loglevel: "warning" }, inbounds: ports.map((port) => ({ listen: "127.0.0.1", port, protocol: "vless", settings: { clients: [{ id }], decryption: "none" }, sniffing: { enabled: true, destOverride: ["tls"], routeOnly: true } })),  outbounds: [{ protocol: "freedom" }] }).replace('"inbounds":[', '"inbounds":[' + wgIn(18090) + "," + wgIn(18091, "hush") + ","));
const s = spawn(server, ["run", "-c", W + "/server.json"], { stdio: "inherit", env: { ...process.env, XRAY_LOCATION_ASSET: W } }); await wait(1500);
const seen = () => { try { return fs.readFileSync(W + "/access", "utf8").split("\n").length - 1; } catch { return 0; } };
const get = (url) => new Promise((ok) => { const r = https.get(url, { agent: false, timeout: 9000 }, (a) => { let t = ""; a.on("data", (d) => (t += d)); a.on("end", () => ok(t)); }); r.on("timeout", () => r.destroy(new Error("timeout"))); r.on("error", (e) => ok("failed " + e.message)); });
const helper = require("../electron/helper.cjs")(W, bin), race = require("../electron/race.cjs"), IP = "https://1.1.1.1/cdn-cgi/trace", SITE = "https://speed.cloudflare.com/cdn-cgi/trace";
const conf = (o = {}) => buildConfig(ports.map((p) => parseLink(`vless://${id}@127.0.0.1:${p}?encryption=none&security=none&type=tcp#US`)), { platform: process.platform, whole: true, lanes: true, appsMode: "skip", apps: ["traverseserver", "curl"], bypass: true, ports: [23455, 23456], race: { port: 23457, pass: "secret" }, ...o });
const alive = async () => { for (let i = 0; i < 60; i++) { try { const v = await (await fetch("http://127.0.0.1:23456/debug/vars", { signal: AbortSignal.timeout(1500) })).json(); if (Object.values(v.observatory || {}).filter((o) => o.alive).length === 3) return; } catch {} await wait(250); } throw new Error("no route came alive"); };
const xrayOff = () => win ? execFileSync("powershell", ["-NoProfile", "-Command", "Get-Process xray | Stop-Process -Force"]) : execFileSync("sudo", ["-n", "pkill", "-x", "xray"]);
let code = 1;
try {
  assert.match(await get(IP), /ip=/, "internet before"); assert.equal(await helper.ready(), false);
  let t = Date.now(); await helper.install(); console.log("ok   helper installed in", Date.now() - t, "ms"); assert.ok(await helper.ready(), "and stays installed");
  await helper.call("start", { config: conf(), kill: true, dns: "1.1.1.1" }); await alive(); await wait(1500);
  let n = seen(), r = await get(IP); assert.match(r, /ip=/, "an ordinary program reaches the internet: " + r); assert.ok(seen() > n, "through the server"); console.log("ok   whole computer goes through the server");
  n = seen(); r = await get(SITE); assert.match(r, /ip=/, "names work: " + r); assert.ok(fs.readFileSync(W + "/access", "utf8").includes("speed.cloudflare.com") || seen() > n); console.log("ok   websites open by name");
  console.log("     name servers now:", dns.getServers().join(" "));
  n = fs.readFileSync(W + "/access", "utf8"); const c = execFileSync("curl" + x, ["-s", "-m", "9", "https://1.0.0.1/cdn-cgi/trace"]).toString(); assert.match(c, /ip=/); assert.ok(!fs.readFileSync(W + "/access", "utf8").slice(n.length).includes("1.0.0.1")); console.log("ok   split tunneling: curl went around the VPN");
  const v = await race(23457, "secret", ["px-0", "px-1", "px-2"]); console.log("ok   Turbo measured", v.map((b) => (b * 8 / 1e6).toFixed(0) + " Mbps").join(", ")); assert.ok(v.every((b) => b > 0)); assert.deepEqual(await race(23457, "wrong", ["px-0"]), [0]);
  xrayOff(); await wait(1200); const st = await helper.call("status"); assert.equal(st.running, false); assert.equal(st.blocked, true);
  r = await get(IP); assert.match(r, /^failed/, "kill switch must block: " + r); r = await get(SITE); assert.match(r, /^failed/); console.log("ok   kill switch: nothing gets out after the VPN dies (" + r.slice(0, 60) + ")");
  const p = await helper.call("ping", [{ host: "1.1.1.1", port: 443 }, { host: "1.1.1.1", port: 81 + 9000, quick: true }]); assert.ok(p[0] > 0 && p[1] === -1, "search for open doors still works " + p); console.log("ok   while blocked, Traverse itself can still look for a server:", p[0], "ms");
  await helper.call("start", { config: conf(), kill: true, dns: "1.1.1.1" }); await alive(); await wait(1000); assert.match(await get(IP), /ip=/); console.log("ok   reconnected, internet is back through the VPN");
  for (const [i, name] of ["hidden WireGuard", "WireGuard"].entries()) {
    const w = parseLink(`wireguard://${encodeURIComponent(K.c)}@127.0.0.1:18090?publickey=${encodeURIComponent(K.S)}&address=10.80.0.8%2F32&mtu=1280&hidden=18091&mask=hush#US`);
    await helper.call("start", { config: buildConfig([w.doors[i]], { platform: process.platform, whole: true, appsMode: "skip", apps: ["traverseserver", "curl"], bypass: true, ports: [23455, 23456] }), kill: true, dns: "1.1.1.1" });
    n = seen(); for (let k = 0; k < 8 && !/ip=/.test((r = await get(SITE))); k++) await wait(1000); assert.match(r, /ip=/, name + ": " + r); assert.ok(seen() > n, "through " + name); console.log("ok   the whole computer goes through", name);
  }
  await helper.call("start", { config: conf({ appsMode: "only", apps: ["curl"] }), kill: false }); await wait(2500); await helper.call("stop"); await wait(1500);
  n = seen(); r = await get(IP); assert.match(r, /ip=/, "after stopping: " + r); assert.equal(seen(), n); r = await get(SITE); assert.match(r, /ip=/, r); console.log("ok   stopped, normal internet restored");
  t = Date.now(); assert.ok(await helper.ready()); console.log("ok   no second permission needed"); code = 0;
} catch (e) { console.log("FAILED", e.message); try { console.log(await helper.call("status")); } catch {} }
await helper.call("stop").catch(() => {}); s.kill(); if (code) console.log(fs.readFileSync(W + "/access", "utf8").slice(-1500)); process.exit(code);
