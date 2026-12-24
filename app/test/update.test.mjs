// The desktop updater against honest, tampered and broken servers, and the coordinates behind the fake location.
import test from "node:test"; import assert from "node:assert"; import http from "node:http"; import fs from "node:fs"; import os from "node:os"; import crypto from "node:crypto"; import { createRequire } from "node:module";
import { GEO } from "../src/geo.js"; import { citiesOf } from "../src/cities.js";
const make = createRequire(import.meta.url)("../electron/update.cjs"), key = () => crypto.generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const good = key(), evil = key(), sha = (b) => crypto.createHash("sha256").update(b).digest("hex"), exe = crypto.randomBytes(300000);
const list = (v, k = good, b = exe) => { const data = JSON.stringify({ version: v, notes: { en: "x" }, files: { win: { version: v, name: "T.exe", size: b.length, sha256: sha(b), parts: ["T.exe.part-aa"] } } }); return JSON.stringify({ data, sig: crypto.sign("sha256", Buffer.from(data), k.privateKey).toString("base64") }); };
async function run(files, { version = "2.7.0", auto = true, second } = {}) {
  const srv = http.createServer((q, r) => { const b = files[q.url.slice(3)]; b ? r.end(b) : ((r.statusCode = 404), r.end()); }).listen(0); await new Promise((r) => srv.once("listening", r));
  const base = `http://127.0.0.1:${srv.address().port}/a/`, seen = []; let up;
  const opts = { dir: fs.mkdtempSync(os.tmpdir() + "/up-"), version, exe: "/x", get: (u) => fetch(u), vpnOn: () => false, say: (s) => seen.push(s.state), key: good.publicKey, target: "win" };
  up = make(opts); await up.check([base], auto); if (auto) await up.download(); if (second) await second(up, base, opts); srv.close(); srv.closeAllConnections(); return { ...up.view(), seen, dir: opts.dir };
}
test("a signed newer release is downloaded", async () => { const r = await run({ "latest.json": list("2.8.0"), "T.exe": exe }); assert.equal(r.state, "ready"); assert.equal(r.version, "2.8.0"); assert.deepEqual(fs.readFileSync(r.dir + "/update/" + fs.readdirSync(r.dir + "/update")[0]), exe); });
test("the same, an older or a badly numbered version is ignored", async () => { for (const v of ["2.7.0", "2.6.9", "9", "2.8.0;x"]) assert.equal((await run({ "latest.json": list(v), "T.exe": exe })).state, "none", v); assert.equal((await run({ "latest.json": list("2.10.0"), "T.exe": exe }, { version: "2.9.0" })).state, "ready"); });
test("another key or an edited list is refused", async () => { const j = JSON.parse(list("2.8.0")); j.data = j.data.replace("2.8.0", "2.9.0"); for (const m of [list("2.8.0", evil), JSON.stringify(j), "{}", "<html>"]) assert.equal((await run({ "latest.json": m, "T.exe": exe })).version, ""); });
test("a swapped, short or missing file never becomes ready", async () => { const bad = Buffer.from(exe); bad[9] ^= 1; for (const f of [bad, exe.subarray(1), Buffer.concat([exe, exe]), undefined]) { const r = await run({ "latest.json": list("2.8.0"), "T.exe": f }); assert.equal(r.state, "error"); assert.deepEqual(fs.readdirSync(r.dir + "/update"), []); } });
test("without automatic updates it only tells", async () => { const r = await run({ "latest.json": list("2.8.0"), "T.exe": exe }, { auto: false }); assert.equal(r.state, "found"); assert.ok(!r.seen.includes("loading")); });
test("a file changed after the download is not installed", async () => { await run({ "latest.json": list("2.8.0"), "T.exe": exe }, { second: async (up, _, o) => { const f = o.dir + "/update/" + fs.readdirSync(o.dir + "/update")[0]; fs.writeFileSync(f, Buffer.alloc(exe.length)); await assert.rejects(up.install(true)); assert.equal(up.view().state, "found"); } }); });
test("every suggested city has coordinates", () => { for (const c in GEO) { const n = GEO[c].split(";").map((x) => x.split("|")); assert.ok(n.every(([, a, b]) => Math.abs(a) <= 90 && Math.abs(b) <= 180), c); for (const x of citiesOf(c)) assert.ok(n.some((y) => y[0] === x), c + " " + x); } });

test("the system's own counters of IKEv2 are read", () => {
  const n = createRequire(import.meta.url)("../electron/native.cjs");
  const out = "Name       Mtu   Network       Address            Ipkts Ierrs     Ibytes    Opkts Oerrs     Obytes  Coll\nipsec0     1400  <Link#21>                          4312     0    5120331     2210     0     310022     0\nipsec0     1400  10.66.128.5/3 10.66.128.5         4312     -    5120331     2210     -     310022     -\n";
  assert.deepEqual(n.macBytes(out), { down: 5120331, up: 310022 }); assert.equal(n.macBytes("netstat: none"), null);
  assert.deepEqual(n.macBytes("en0 1500 <Link#11> aa:bb:cc:dd:ee:ff 10 0 1000 20 0 2000 0"), { down: 1000, up: 2000 });
  assert.equal(n.pingTime("64 bytes from 1.1.1.1: icmp_seq=0 ttl=57 time=48.312 ms"), 48); assert.equal(n.pingTime("Reply from 1.1.1.1: bytes=32 time<1ms TTL=57"), 1); assert.equal(n.pingTime("Request timed out."), 0);
});
