// Windows and Mac, with administrator rights: the real app with the real Xray and helper connects to a server on the same
// computer, and a real browser must then open real websites. node test/app-real.mjs BIN_FOLDER
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import http from "node:http"; import { spawn, execFileSync } from "node:child_process"; import { _electron, chromium } from "playwright-core";
const bin = path.resolve(process.argv[2]), win = process.platform === "win32", x = win ? ".exe" : "", W = fs.mkdtempSync(os.tmpdir() + "/ar-"), wait = (ms) => new Promise((r) => setTimeout(r, ms)), id = "bbe44117-15ee-4d33-a6ff-31efc106ba0e"; let bad = 0;
setTimeout(() => { console.log("too slow"); process.exit(9); }, 900000).unref(); const ok = (n, v, m = "") => { console.log((v ? "ok   " : "FAIL ") + n, v ? "" : m); if (!v) bad++; };
for (const f of ["geoip.dat", "geosite.dat"]) fs.copyFileSync(path.join(bin, f), path.join(W, f)); const server = path.join(W, "traverseserver" + x); fs.copyFileSync(path.join(bin, "xray" + x), server); fs.chmodSync(server, 0o755);
fs.writeFileSync(W + "/server.json", JSON.stringify({ log: { access: W + "/access", loglevel: "warning" }, inbounds: [18080, 18081].map((port) => ({ listen: "127.0.0.1", port, protocol: "vless", settings: { clients: [{ id }], decryption: "none" }, sniffing: { enabled: true, destOverride: ["tls"], routeOnly: true } })), outbounds: [{ protocol: "freedom", settings: { domainStrategy: "UseIPv4" } }] }));
const s = spawn(server, ["run", "-c", W + "/server.json"], { stdio: "ignore", env: { ...process.env, XRAY_LOCATION_ASSET: W } }); await wait(1500);
const seen = (h) => fs.existsSync(W + "/access") ? fs.readFileSync(W + "/access", "utf8").split(h).length - 1 : 0;
const sub = http.createServer((q, r) => { r.setHeader("profile-title", "Accountor.ac"); r.end(Buffer.from([18080, 18081].map((p) => `vless://${id}@127.0.0.1:${p}?encryption=none&security=none&type=tcp#${encodeURIComponent("Accountor.ac | DE 🇩🇪")}`).join("\n")).toString("base64")); }).listen(18099, "127.0.0.1");
const app = await _electron.launch({ executablePath: win ? "node_modules/electron/dist/electron.exe" : "node_modules/electron/dist/Electron.app/Contents/MacOS/Electron", args: [".", "--user-data-dir=" + W + "/user"], env: { ...process.env, TRAVERSE_BIN: bin, TRAVERSE_SUDO: "1" } }), p = await app.firstWindow(); p.on("pageerror", (e) => ok("no error in the app", false, e.message));
await p.waitForSelector(".slide"); await p.click(".slide"); await wait(800); await p.fill(".field input", "http://127.0.0.1:18099/s/x"); await p.click(".btn"); await p.waitForSelector(".power");
const opt = async (o) => { await p.evaluate((o) => { const k = Object.keys(localStorage).find((k) => k.endsWith("opt")) || "tv-opt"; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) || "{}"), ...o })); }, o); await p.reload(); await p.waitForSelector(".power"); await wait(800); };
async function browser(n) { // with its own private name lookups, as many people have it
  const dir = fs.mkdtempSync(W + "/b-"), h = "www.wikipedia.org", was = seen(h); fs.writeFileSync(dir + "/Local State", JSON.stringify({ dns_over_https: { mode: "secure", templates: "https://chrome.cloudflare-dns.com/dns-query" } }));
  const b = await chromium.launchPersistentContext(dir, { channel: win ? "msedge" : "chrome", headless: true }), l = []; for (const u of ["https://www.google.com/", "https://www.youtube.com/", "https://" + h + "/"]) { const g = await b.newPage(); l.push(await g.goto(u, { timeout: 20000, waitUntil: "domcontentloaded" }).then((a) => a.status(), (e) => (/net::\w+|Timeout/.exec(e.message) || [e.message])[0])); await g.close(); } await b.close();
  ok(n + ": the browser opens websites " + l.join(" "), l.every((v) => v === 200)); ok(n + ": through the VPN", seen(h) > was, "went around");
}
async function on(n, ms = 60000) { const t = Date.now(); await p.click(".power"); const up = await p.waitForSelector(".power.on", { timeout: ms }).then(() => 1, () => 0); ok(n + ": connected in " + ((Date.now() - t) / 1000).toFixed(1) + " s", up, (await p.innerText("body")).slice(0, 300)); return up; }
const off = async () => { await p.click(".power"); await p.waitForSelector(".power.on", { state: "detached" }); await wait(3500); };
const ps = (c) => execFileSync("powershell", ["-NoProfile", "-Command", c]).toString().trim(), reg = (n, ty, d) => execFileSync("reg.exe", ["add", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings", "/v", n, "/t", ty, "/d", d, "/f"], { stdio: "ignore" });
try {
  await opt({ whole: false, appsMode: "skip", apps: ["traverseserver"], login: false });
  if (await on("browsers only")) await browser("browsers only"); await off();
  if (win) { reg("AutoConfigURL", "REG_SZ", "http://127.0.0.1:10809/pac"); if (await on("a proxy script of another program")) await browser("a proxy script of another program"); await off(); }
  if (win) { reg("ProxyServer", "REG_SZ", "127.0.0.1:10808"); reg("ProxyEnable", "REG_DWORD", "1"); }
  await opt({ whole: true }); if (await on("whole computer")) await browser("whole computer"); await off(); if (await on("whole computer, again")) await browser("whole computer, again"); await off();
  if (win) { // an antivirus or a firewall that lets nothing into the VPN's network card
    ps("New-NetFirewallRule -DisplayName avtest -Direction Outbound -LocalAddress 172.19.0.1 -Action Block | Out-Null"); if (await on("blocked by an antivirus", 150000)) { console.log("     " + (await p.innerText("body")).split("\n").filter((l) => /antivirus/.test(l)).join(" ")); await browser("blocked by an antivirus"); } await off(); ps("Remove-NetFirewallRule -DisplayName avtest");
  }
} catch (e) { ok("the test itself", false, e.stack); }
await app.close().catch(() => {}); s.kill(); sub.close(); console.log(bad ? "BAD " + bad : "ALL OK"); process.exit(bad ? 1 : 0);
