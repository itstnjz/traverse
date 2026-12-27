// Windows only, with administrator rights: opens real websites in the real browsers while connected, once for the whole
// computer and once through the system proxy. node test/browser.mjs BIN_FOLDER  (needs playwright-core)
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { spawn, execFileSync } from "node:child_process"; import { createRequire } from "node:module"; import { chromium } from "playwright-core";
import { parseLink, buildConfig } from "../src/engine.js";
const require = createRequire(import.meta.url), bin = path.resolve(process.argv[2]), W = fs.mkdtempSync(os.tmpdir() + "/br-"), wait = (ms) => new Promise((r) => setTimeout(r, ms)), id = "bbe44117-15ee-4d33-a6ff-31efc106ba0e";
setTimeout(() => { console.log("too slow"); process.exit(9); }, 840000).unref();
for (const f of ["geoip.dat", "geosite.dat"]) fs.copyFileSync(path.join(bin, f), path.join(W, f)); const server = path.join(W, "traverseserver.exe"); fs.copyFileSync(path.join(bin, "xray.exe"), server);
// Like most servers, this one has no IPv6.
fs.writeFileSync(W + "/server.json", JSON.stringify({ log: { access: W + "/access", loglevel: "warning" }, inbounds: [{ listen: "127.0.0.1", port: 18080, protocol: "vless", settings: { clients: [{ id }], decryption: "none" }, sniffing: { enabled: true, destOverride: ["tls"], routeOnly: true } }], outbounds: [{ protocol: "freedom", settings: { domainStrategy: "UseIPv4" } }] }));
const s = spawn(server, ["run", "-c", W + "/server.json"], { stdio: "inherit", env: { ...process.env, XRAY_LOCATION_ASSET: W } }); await wait(1500);
const helper = require("../electron/helper.cjs")(W, bin), proxy = require("../electron/sysproxy.cjs");
const conf = (o) => buildConfig([parseLink(`vless://${id}@127.0.0.1:18080?encryption=none&security=none&type=tcp#US`)], { platform: "win32", appsMode: "skip", apps: ["traverseserver"], bypass: true, ports: [23455, 23456], ...o });
const SITES = ["https://www.google.com/", "https://www.youtube.com/", "https://www.instagram.com/", "https://www.wikipedia.org/", "https://speed.cloudflare.com/cdn-cgi/trace", "https://github.com/"];
let bad = 0;
async function browse(title, channel, doh) {
  const dir = fs.mkdtempSync(W + "/u-"); if (doh) fs.writeFileSync(dir + "/Local State", JSON.stringify({ dns_over_https: doh }));
  let b; try { b = await chromium.launchPersistentContext(dir, { channel, headless: true, ignoreDefaultArgs: ["--disable-background-networking"] }); } catch (e) { console.log("     no", channel, e.message.split("\n")[0]); return; }
  const l = []; for (const u of SITES) { const p = await b.newPage(), t = Date.now(); let r; try { const a = await p.goto(u, { timeout: 20000, waitUntil: "domcontentloaded" }), at = await a.serverAddr(); r = a.status() + " " + (at?.ipAddress || ""); } catch (e) { r = "FAIL " + (/net::\w+|Timeout/.exec(e.message) || [e.message.slice(0, 80)])[0]; } l.push(new URL(u).hostname + " " + r + " " + (Date.now() - t) + "ms"); await p.close(); }
  const f = l.filter((x) => / FAIL /.test(x)).length; if (f) bad++; console.log((f ? "FAIL " : "ok   ") + title + ", " + channel + (doh ? ", own name lookups " + doh.mode : "") + "\n       " + l.join("\n       ")); await b.close().catch(() => {});
}
const CF = { mode: "secure", templates: "https://chrome.cloudflare-dns.com/dns-query" };
const all = async (t) => { for (const c of ["msedge", "chrome"]) { await browse(t, c); await browse(t, c, CF); } };
console.log(os.version(), os.release());
try {
  await browse("without the VPN", "msedge");
  const reg = (n, ty, d) => execFileSync("reg.exe", ["add", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings", "/v", n, "/t", ty, "/d", d, "/f"], { stdio: "ignore" });
  // What another VPN program leaves behind when it ends badly: a proxy that nobody answers.
  reg("ProxyServer", "REG_SZ", "127.0.0.1:10808"); reg("ProxyEnable", "REG_DWORD", "1"); await proxy.clear(W + "/left.json");
  await helper.install(); await helper.call("start", { config: conf({ whole: true }), kill: false, dns: "1.1.1.1" }); await wait(5000); await all("whole computer");
  console.log(execFileSync("powershell", ["-NoProfile", "-Command", "Get-NetIPInterface | Sort InterfaceMetric | Format-Table InterfaceAlias,AddressFamily,InterfaceMetric,NlMtu -Auto | Out-String; Get-DnsClientServerAddress | Format-Table InterfaceAlias,AddressFamily,ServerAddresses -Auto | Out-String; Get-NetConnectionProfile | Format-List Name,InterfaceAlias,NetworkCategory,IPv4Connectivity,IPv6Connectivity | Out-String"]).toString());
  console.log(JSON.stringify(await helper.call("status")).slice(-1500)); await helper.call("stop"); await proxy.restore(W + "/left.json"); await wait(1500); await browse("after disconnecting", "msedge");
  reg("AutoConfigURL", "REG_SZ", "http://127.0.0.1:10809/pac");
  fs.writeFileSync(W + "/p.json", JSON.stringify(conf({ whole: false }))); const x = spawn(path.join(bin, "xray.exe"), ["run", "-c", W + "/p.json"], { stdio: "inherit", env: { ...process.env, XRAY_LOCATION_ASSET: bin } }); await wait(2500); await proxy.set(23455, W + "/old.json"); await all("system proxy"); await proxy.restore(W + "/old.json"); x.kill();
} catch (e) { bad++; console.log("FAIL", e.message, JSON.stringify(await helper.call("status").catch(() => ""))); }
await helper.call("stop").catch(() => {}); s.kill(); console.log(bad ? "BAD " + bad : "ALL OK"); process.exit(bad ? 1 : 0);
