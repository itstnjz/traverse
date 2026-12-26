// The Mac's IKEv2 with a stand-in for acclinevpn-ctl: switched on and off without a hand, asked for once, and the old way when macOS refuses.
import { test as run } from "node:test"; import assert from "node:assert"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { createRequire } from "node:module";
const test = (n, f) => run(n, { skip: process.platform === "win32" && "the stand-in is a script with a #! line", timeout: 90000 }, f);
const N = createRequire(import.meta.url)("../electron/native.cjs"), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = (h, pass = "p<&w") => ({ host: h, login: "sara", pass, ca: Buffer.from("ca").toString("base64"), cn: "Traverse CA", native: "ikev2" });
function world(mode = "ok") {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "mac-")), f = path.join(d, "vpns.json"), said = [], save = (l) => fs.writeFileSync(f, JSON.stringify(l)), all = () => JSON.parse(fs.readFileSync(f, "utf8")); save([]);
  fs.writeFileSync(path.join(d, "acclinevpn-ctl"), `#!${process.execPath}
const fs=require("fs"),f=${JSON.stringify(f)},m=${JSON.stringify(mode)},[c,id]=process.argv.slice(2);if(m==="broken"){console.error("x");process.exit(1)}
let l=JSON.parse(fs.readFileSync(f)),e=l.find(x=>x.id===id);const put=()=>fs.writeFileSync(f,JSON.stringify(l));fs.appendFileSync(f+".log",c+" "+(e?e.server:"")+"\\n");
for(const v of l)if(m==="dead"&&v.state===1&&Date.now()-v.at>2600){v.state=0;put()}
if(c==="list")console.log(JSON.stringify(l));else if(c==="stop"){e.state=0;put();console.log(0)}else{if(m!=="ignored"){e.state=m==="dead"?1:2;e.at=Date.now();put()}console.log(m==="ignored"?0:1)}`, { mode: 0o755 });
  const api = N(d, d, (m) => { said.push(m); if (m === "approve") setTimeout(() => { const x = fs.readFileSync(path.join(d, "AcclineVPN.mobileconfig"), "utf8"); save([...all().filter((v) => !v.name.startsWith("AcclineVPN ")), ...[...x.matchAll(/<key>UserDefinedName<\/key><string>(.*?)<\/string>/g)].map((r, i) => ({ id: "id" + i + "-" + Math.random(), name: r[1], server: r[1].split(" ").pop(), state: 0 }))]); }, 300); }, "darwin");
  N.mac.up = () => { const e = all().find((v) => v.state === 2); return e || api.__on ? "ipsec0" : ""; };
  return { api, said, all, save, on: () => all().filter((v) => v.state === 2).map((v) => v.server).join(), log: () => fs.readFileSync(f + ".log", "utf8") };
}
const A = srv("1.1.1.1"), B = srv("2.2.2.2");
test("asked once for every location, then on, moved and off by itself", async () => {
  const w = world(); await w.api.ikev2Start(A, [A, B]); assert.equal(w.on(), "1.1.1.1"); assert.deepEqual(w.said, ["approve"]); assert.equal(await w.api.ikev2Status(), true);
  await w.api.ikev2Stop(); assert.equal(w.on(), ""); assert.equal(await w.api.ikev2Status(), false);
  await w.api.ikev2Start(B, [A, B]); assert.equal(w.on(), "2.2.2.2"); await w.api.ikev2Start(A, [A, B]); assert.equal(w.on(), "1.1.1.1", "moved without two at once"); await w.api.ikev2Stop(true); assert.equal(w.on(), ""); assert.deepEqual(w.said, ["approve"], "nothing else was asked");
});
test("a new password is installed again, an old profile still works", async () => {
  const w = world(); await w.api.ikev2Start(A, [A]); await w.api.ikev2Stop(); await w.api.ikev2Start(srv("1.1.1.1", "new"), []); assert.deepEqual(w.said, ["approve", "approve"]); await w.api.ikev2Stop();
  for (const old of ["Traverse 1.1.1.1", "Traverse VPN 1.1.1.1"]) { const o = world(); o.save([{ id: "old", name: old, server: "1.1.1.1", state: 0 }]); const d = path.dirname(N.mac.tool); fs.writeFileSync(path.join(d, "ikev2-installed.json"), JSON.stringify([N.profileId(A)])); await o.api.ikev2Start(A, [A, B]); assert.equal(o.on(), "1.1.1.1"); assert.deepEqual(o.said, []); await o.api.ikev2Stop(); }
});
test("a server that does not answer is told apart from a macOS that refuses", async () => {
  const w = world("dead"); await assert.rejects(w.api.ikev2Start(A, [A]), (e) => e.code === "NOANSWER"); assert.deepEqual(w.said, ["approve"]);
  for (const m of ["ignored"]) { const x = world(m), p = x.api.ikev2Start(A, [A]); for (let i = 0; i < 80 && !x.said.includes("switch"); i++) await wait(200); assert.deepEqual(x.said, ["approve", "switch"]); x.save(x.all().map((v) => ({ ...v, state: 2 }))); await p; assert.equal(await x.api.ikev2Status(), true); }
});
test("stopping while it waits ends the wait", async () => { const w = world("ignored"), p = w.api.ikev2Start(A, [A]); await wait(2500); await w.api.ikev2Stop(); await assert.rejects(p, /stopped/); });
test("one profile with every server, valid and with each certificate once", () => { const x = N.mobileconfig([A, B]); assert.equal(x.split("com.apple.vpn.managed").length, 3); assert.equal(x.split("com.apple.security.root").length, 2); assert.ok(x.includes("p&lt;&amp;w")); const u = [...x.matchAll(/PayloadUUID<\/key><string>(.*?)</g)].map((m) => m[1]); assert.equal(new Set(u).size, u.length); fs.writeFileSync(path.join(os.tmpdir(), "t.mobileconfig"), x); });
