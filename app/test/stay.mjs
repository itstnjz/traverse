// As root on a real Linux server with systemd: installs the panel with its own installer, connects people through several protocols, and
// installs again, as an update does, while they download and new ones keep coming. node test/stay.mjs FOLDER XRAY_FOLDER SIDE_PROGRAM
// FOLDER holds traverse-linux-amd64 and install.sh.   (needs: ip addr add 45.77.12.7/32 dev lo)
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import net from "node:net"; import http from "node:http"; import https from "node:https"; import { spawn, spawnSync, execFileSync } from "node:child_process";
import { parseSubscription, buildConfig, setSide } from "../src/engine.js"; import { doorsOf } from "../src/flux.js";
setSide(true); process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; const [dir, bin, side, before] = process.argv.slice(2).map((x) => path.resolve(x)), W = fs.mkdtempSync(os.tmpdir() + "/stay-"), A = "45.77.12.7", wait = (ms) => new Promise((r) => setTimeout(r, ms)); let bad = 0; const kids = [];
const ok = (n, v, x = "") => { console.log(v ? "ok  " : "FAIL", n, v ? "" : x); bad += !v; }, sh = (c) => spawnSync("bash", ["-c", c], { encoding: "utf8" }), out = (c) => sh(c).stdout.trim();
http.createServer((q, r) => { if (q.url !== "/slow") return r.end("hello"); const b = Buffer.alloc(4000, 120), i = setInterval(() => r.write(b), 25); r.on("close", () => clearInterval(i)); }).listen(8088, A);
execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-subj", "/CN=www.asus.com", "-days", "9", "-keyout", W + "/k", "-out", W + "/c"], { stdio: "ignore" }); fs.appendFileSync("/etc/hosts", `\n${A} www.asus.com\n`);
https.createServer({ key: fs.readFileSync(W + "/k"), cert: fs.readFileSync(W + "/c"), minVersion: "TLSv1.3", ALPNProtocols: ["h2", "http/1.1"] }, (q, r) => r.end("x")).listen(8444, A);
const free = () => new Promise((r) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
const ask = (port) => new Promise((r) => { const q = http.request({ host: "127.0.0.1", port, path: `http://${A}:8088/`, headers: { host: A + ":8088" }, timeout: 6000, agent: false }, (a) => { let t = ""; a.on("data", (d) => (t += d)); a.on("end", () => r(t === "hello")); a.on("error", () => r(false)); }); q.on("error", () => r(false)); q.on("timeout", () => q.destroy()); q.end(); });
const units = () => out("systemctl list-units --no-legend 'traverse*' | awk '{print $1}' | sort | tr '\\n' ' '"), pid = (u) => out(`systemctl show -p MainPID --value ${u}`), core = () => { const c = JSON.parse(fs.readFileSync("/var/lib/traverse/core.json")); return c.unit + ":" + c.pid; };
try {
  const inst = spawnSync("bash", [(before || dir) + "/install.sh", "--port", "24443", "--addr", A], { encoding: "utf8" }), said = inst.stdout; if (inst.status) throw new Error(said + inst.stderr);
  const pw = /Password\s+(\S+)/.exec(said)[1], base = /https:\/\/\S+/.exec(said)[0].replace(/\/$/, ""); let cookie = "";
  const api = async (m, p, b) => { const r = await fetch(base + "/api" + p, { method: m, headers: { "content-type": "application/json", "x-traverse": "1", cookie }, body: b && JSON.stringify(b) }); cookie = r.headers.get("set-cookie")?.split(";")[0] || cookie; const j = await r.json().catch(() => null); if (r.status !== 200) throw new Error(p + " " + r.status + " " + JSON.stringify(j)); return j; };
  await wait(1500); await api("POST", "/login", { name: "admin", password: pw }); await api("POST", "/users", { name: "sara", enabled: true });
  const KINDS = ["reality", "ss2022", "vmess-tcp", "hysteria2", "tuic", "anytls", "flux"]; for (const kind of KINDS) await api("POST", "/inbounds", { name: kind, kind, enabled: true, ...(/reality|flux/.test(kind) ? { target: "www.asus.com:8444" } : {}) });
  for (let i = 0; i < 60 && !/traverse-side/.test(units()) && !out("pgrep -f mihomo-v"); i++) await wait(1000); await wait(4000); console.log("     " + units()); const token = (await api("GET", "/users"))[0].token, r = await fetch(`https://${A}:24443/s/${token}`, { headers: { "user-agent": "Traverse/2.23.0 (win) v2ray" } }), sub = parseSubscription(await r.text(), Object.fromEntries(r.headers));
  const people = []; for (const s of sub.servers) {
    const ports = await Promise.all([...Array(11)].map(free)), c = buildConfig(doorsOf([s]).slice(0, 3), { platform: "linux", ports, geo: false, bypass: false, ads: false, probe: `http://${A}:8088/`, race: { port: ports[2], pass: "secret" } }), f = W + "/" + s.kind + ".json"; if (c.side) { fs.writeFileSync(f + ".side", JSON.stringify(c.side)); kids.push(spawn(side, [f + ".side"], { stdio: ["pipe", "ignore", "ignore"] })); await wait(800); } delete c.side; fs.writeFileSync(f, JSON.stringify(c)); kids.push(spawn(bin + "/xray", ["run", "-c", f], { stdio: "ignore", env: { ...process.env, XRAY_LOCATION_ASSET: bin } }));
    people.push({ kind: s.kind, port: ports[0], moved: 0, broke: 0, fine: 0, failed: 0, gap: 0, last: Date.now() });
  }
  ok("everyone is there", people.length === KINDS.length, people.map((p) => p.kind)); await wait(2500); for (const p of people) {
    const load = () => { const q = http.request({ host: "127.0.0.1", port: p.port, path: `http://${A}:8088/slow`, headers: { host: A + ":8088" }, agent: false }, (a) => { a.on("data", (d) => { p.moved += d.length; p.gap = Math.max(p.gap, Date.now() - p.last); p.last = Date.now(); }); a.on("close", () => { p.broke++; setTimeout(load, 200); }); }); q.on("error", () => setTimeout(load, 200)); q.end(); }; load();
    (async () => { for (;;) { (await ask(p.port)) ? p.fine++ : p.failed++; await wait(40); } })();
  }
  await wait(3000); const zero = () => people.forEach((p) => { p.broke = p.fine = p.failed = p.gap = p.moved = 0; p.last = Date.now(); }), tell = (what, strict) => { console.log("== " + what); for (const p of people) ok(`${p.kind}: ${p.moved >> 10} KB, longest pause ${p.gap} ms, broken downloads ${p.broke}, new connections ${p.fine}, failed ${p.failed}`, !strict(p) || (p.moved > 0 && p.fine > 5 && !p.broke && !p.failed)); zero(); };
  zero(); await wait(3000); tell("nothing happens", () => true);

  const heal = async (what) => { const t = Date.now(), back = await Promise.all(people.map(async (p) => { for (;;) { if (await ask(p.port)) return Date.now() - t; if (Date.now() - t > 60000) return -1; await wait(100); } })); ok(what + ": back after " + people.map((p, i) => p.kind + " " + (back[i] / 1000).toFixed(1) + " s").join(", "), back.every((b) => b >= 0)); await wait(1500); zero(); };
  if (before) { const u = spawn("bash", [dir + "/install.sh"], { stdio: "ignore" }), p = heal; await new Promise((r) => u.on("exit", r)); await p("the first update, from " + out(`${before}/traverse-linux-amd64 version`)); await wait(9000); zero(); await wait(3000); tell("after it", () => true); console.log("     " + units()); }
  const was = [pid("traverse"), core(), pid("traverse-side")]; let web = 0, off = 0; const t = setInterval(async () => { const s = Date.now(); (await fetch(base + "/", { signal: AbortSignal.timeout(900) }).then((r) => r.ok, () => false)) ? 0 : (web += 1); off = Math.max(off, Date.now() - s); }, 100);
  const up = spawnSync; const u = spawn("bash", [dir + "/install.sh"], { stdio: "ignore" }); await new Promise((r) => u.on("exit", r)); await wait(4000); clearInterval(t); tell("an update of the panel", () => true); const now = [pid("traverse"), core(), pid("traverse-side")];
  ok("the panel is a new process, the others are the same " + was + " -> " + now, was[0] !== now[0] && was[1] === now[1] && was[2] === now[2]); console.log(`     the panel's own page was away for about ${web * 100} ms`);

  fs.appendFileSync("/opt/traverse/bin/xray", "x"); const x = core(); sh("systemctl restart traverse"); await wait(9000); tell("a new version of Xray", (p) => !/Hysteria/i.test(p.kind)); await heal("a new version of Xray"); ok("a new Xray took over " + x + " -> " + core(), x !== core()); console.log("     " + units());
  for (let i = 0; i < 5 && 0; i++) await wait(1000);
  sh("kill -9 " + pid("traverse")); await wait(5000); tell("the panel crashes", () => true); ok("it is back", +pid("traverse") > 1);
  const c = core(); sh("kill -9 " + c.split(":")[1]); await heal("Xray crashes");
  const e = await api("GET", "/state").catch(() => null); ok("the panel answers", !!e);
  const seen = JSON.stringify(await api("GET", "/users")); ok("traffic is counted", /"used":[1-9]\d{4}/.test(seen), seen.slice(0, 300));
  sh("systemctl stop traverse"); ok("stopping the panel leaves people connected", (await ask(people[0].port))); sh("systemctl start traverse");
} catch (e) { ok("the test itself", false, e.stack); }
if (bad) console.log(out("journalctl -u traverse -u 'traverse-core*' --no-pager -n 60 | cut -c1-260; cat /var/lib/traverse/core*.json")); kids.forEach((k) => k.kill()); console.log(bad ? "BAD " + bad : "ALL OK"); process.exit(bad ? 1 : 0);
