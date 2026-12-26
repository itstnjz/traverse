// The desktop updater against honest, tampered and broken servers, and the coordinates behind the fake location.
import test from "node:test"; import assert from "node:assert"; import http from "node:http"; import fs from "node:fs"; import os from "node:os"; import crypto from "node:crypto"; import { createRequire } from "node:module";
import { GEO } from "../src/geo.js"; import { citiesOf } from "../src/cities.js";
const make = createRequire(import.meta.url)("../electron/update.cjs"), key = () => crypto.generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const good = key(), evil = key(), sha = (b) => crypto.createHash("sha256").update(b).digest("hex"), exe = crypto.randomBytes(300000);
const list = (v, k = good, b = exe) => { const data = JSON.stringify({ version: v, notes: { en: "x" }, files: { win: { version: v, name: "T.exe", size: b.length, sha256: sha(b), parts: ["T.exe.part-aa"] } } }); return JSON.stringify({ data, sig: crypto.sign("sha256", Buffer.from(data), k.privateKey).toString("base64") }); };
/** A server that knows ranges, like the panel's and GitHub's. */
const answer = (q, r, b) => { const m = /^bytes=(\d+)-(\d+)$/.exec(q.headers.range || ""); b = Buffer.from(b); if (!m) return r.end(b); const a = +m[1], z = Math.min(b.length - 1, +m[2]); if (a >= b.length) { r.statusCode = 416; return r.end(); } r.writeHead(206, { "content-length": z - a + 1 }); r.end(b.subarray(a, z + 1)); };
async function run(files, { version = "2.7.0", auto = true, second } = {}) {
  const srv = http.createServer((q, r) => { const b = files[q.url.slice(3)]; b ? answer(q, r, b) : ((r.statusCode = 404), r.end()); }).listen(0); await new Promise((r) => srv.once("listening", r));
  const base = `http://127.0.0.1:${srv.address().port}/a/`, seen = []; let up;
  const opts = { dir: fs.mkdtempSync(os.tmpdir() + "/up-"), version, exe: "/x", get: (u, _, __, o) => fetch(u, o), fetching: { stall: 1500, rest: [60, 60, 60] }, vpnOn: () => false, say: (s) => seen.push(s.state), key: good.publicKey, target: "win" };
  up = make(opts); await up.check([base], auto); if (auto) await up.download(); if (second) await second(up, base, opts); srv.close(); srv.closeAllConnections(); return { ...up.view(), seen, dir: opts.dir };
}
test("a signed newer release is downloaded", async () => { const r = await run({ "latest.json": list("2.8.0"), "T.exe": exe }); assert.equal(r.state, "ready"); assert.equal(r.version, "2.8.0"); assert.deepEqual(fs.readFileSync(r.dir + "/update/" + fs.readdirSync(r.dir + "/update")[0]), exe); });
test("the same, an older or a badly numbered version is ignored", async () => { for (const v of ["2.7.0", "2.6.9", "9", "2.8.0;x"]) assert.equal((await run({ "latest.json": list(v), "T.exe": exe })).state, "none", v); assert.equal((await run({ "latest.json": list("2.10.0"), "T.exe": exe }, { version: "2.9.0" })).state, "ready"); });
test("another key or an edited list is refused", async () => { const j = JSON.parse(list("2.8.0")); j.data = j.data.replace("2.8.0", "2.9.0"); for (const m of [list("2.8.0", evil), JSON.stringify(j), "{}", "<html>"]) assert.equal((await run({ "latest.json": m, "T.exe": exe })).version, ""); });
test("a swapped, short or missing file never becomes ready", async () => { const bad = Buffer.from(exe); bad[9] ^= 1; for (const f of [bad, exe.subarray(1), undefined]) { const r = await run({ "latest.json": list("2.8.0"), "T.exe": f }); assert.notEqual(r.state, "ready"); assert.ok(!fs.readdirSync(r.dir + "/update").some((x) => x.endsWith(".exe"))); } });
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

const fetchFile = createRequire(import.meta.url)("../electron/fetch.cjs"), patch = createRequire(import.meta.url)("../electron/patch.cjs"), tmp = () => fs.mkdtempSync(os.tmpdir() + "/pt-"), wait = (ms) => new Promise((r) => setTimeout(r, ms));
test("a broken connection pauses the download, and it goes on where it stopped", async () => {
  const b = crypto.randomBytes((9 << 20) + 1234), f = { name: "T.exe", size: b.length, sha256: sha(b), parts: ["T.exe"] }, asked = new Map(); let up = true, sent = 0;
  const srv = http.createServer((q, r) => { if (!up) return r.destroy(); asked.set(q.headers.range, (asked.get(q.headers.range) || 0) + 1); if (++sent === 5) { up = false; setTimeout(() => (up = true), 700); } setTimeout(() => (up ? answer(q, r, b) : r.destroy()), 30); }).listen(0); await new Promise((r) => srv.once("listening", r));
  const u = `http://127.0.0.1:${srv.address().port}/`, to = tmp() + "/x", said = [], o = { f, to, get: (u, _, __, x) => fetch(u, x), sources: () => [{ u, vpn: false }], say: (x) => said.push(x), rest: [80, 80], lanes: 2 };
  let halt = false; await assert.rejects(fetchFile({ ...o, stop: () => halt, say: (x) => { said.push(x); if (x.p > 55) halt = true; } }), /stopped/); // the app is closed half-way
  const before = [...asked.values()].reduce((a, x) => a + x, 0); assert.ok(fs.existsSync(to + ".map")); await fetchFile(o); srv.close(); srv.closeAllConnections();
  assert.deepEqual(fs.readFileSync(to), b); assert.ok(said.some((x) => x.paused)); assert.ok([...asked.values()].reduce((a, x) => a + x, 0) - before <= 6, "only what was missing"); const p = said.map((x) => x.p); assert.ok(p.indexOf(0) === 0 && Math.max(...p) === 100 && !fs.existsSync(to + ".part"));
});
test("the quicker of two sources carries most of it, a dead one nothing", async () => {
  const b = crypto.randomBytes(14 << 20), f = { name: "T.exe", size: b.length, sha256: sha(b), parts: ["T.exe"] }, n = [0, 0], srv = [4, 220].map((ms, i) => http.createServer((q, r) => { n[i]++; setTimeout(() => answer(q, r, b), ms); }).listen(0)); await wait(50);
  const l = srv.map((x) => ({ u: `http://127.0.0.1:${x.address().port}/` })), to = tmp() + "/x"; await fetchFile({ f, to, get: (u, _, __, x) => fetch(u, x), sources: () => [{ u: "http://127.0.0.1:1/" }, ...l], rest: [50, 50] }); srv.forEach((x) => (x.close(), x.closeAllConnections())); assert.ok(n[0] > n[1] * 1.5, n.join()); assert.deepEqual(fs.readFileSync(to), b);
});
test("a source that still has another release never spoils the download", async () => {
  const b = crypto.randomBytes((6 << 20) + 77), f = { name: "T.exe", size: b.length, sha256: sha(b), parts: ["T.exe"] };
  for (const other of [crypto.randomBytes(b.length + 9000), crypto.randomBytes(b.length)]) { const srv = [b, other].map((x) => http.createServer((q, r) => answer(q, r, x)).listen(0)); await wait(50); const to = tmp() + "/x"; await fetchFile({ f, to, get: (u, _, __, x) => fetch(u, x), sources: () => srv.map((x) => ({ u: `http://127.0.0.1:${x.address().port}/` })), rest: [50, 50] }); srv.forEach((x) => (x.close(), x.closeAllConnections())); assert.deepEqual(fs.readFileSync(to), b); }
});
test("when one source does not have a file and the other cannot be reached, it ends", async () => {
  const srv = http.createServer((q, r) => { r.statusCode = 404; r.end(); }).listen(0); await wait(50); const f = { name: "T.exe", size: 5000, sha256: "0".repeat(64), parts: ["T.exe"] };
  await assert.rejects(fetchFile({ f, to: tmp() + "/x", get: (u, _, __, x) => fetch(u, x), sources: () => [{ u: `http://127.0.0.1:${srv.address().port}/` }, { u: "http://127.0.0.1:1/" }], rest: [40, 40] }), (e) => e.code === "GONE"); srv.close(); srv.closeAllConnections();
});
test("only changed files travel, and the result is the new version exactly", async () => {
  const { execFileSync } = await import("node:child_process"), d = tmp(), tree = (n, o) => { for (const k in o) { const p = `${d}/${n}/${k}`; fs.mkdirSync(p.replace(/\/[^/]*$/, ""), { recursive: true }); o[k]?.to ? fs.symlinkSync(o[k].to, p) : fs.writeFileSync(p, o[k], { mode: 0o755 }); } return `${d}/${n}`; }, big = crypto.randomBytes(200000), all = (n) => { const out = [], walk = (p) => { for (const e of fs.readdirSync(`${d}/${n}/${p}`, { withFileTypes: true })) { const q = p + "/" + e.name; e.isSymbolicLink() ? out.push(q + " > " + fs.readlinkSync(`${d}/${n}/${q}`).replace(/\\/g, "/")) : e.isDirectory() ? walk(q) : out.push(q + " " + sha(fs.readFileSync(`${d}/${n}/${q}`))); } }; walk(""); return out.sort().join("\n"); };
  const v = [{ "a/big": big, "a/x": "1", l: { to: "a/big" }, gone: "1" }, { "a/big": big, "a/x": "2", l: { to: "a/big" }, new: "n" }, { "a/big": big, "a/x": "2", l: { to: "a/big" }, new: "n2" }].map((o, i) => tree("v" + i, o)), make = (i, old) => execFileSync(process.execPath, ["scripts/patch.mjs", v[i], `${d}/${i}.patch`, "2.0." + i, ...(old === undefined ? [] : [`${d}/${old}.patch`])]);
  make(0); make(1, 0); make(2, 1); assert.ok(fs.statSync(d + "/2.patch").size < 2000);
  for (const from of [0, 1]) { const x = patch.read(d + "/2.patch"); assert.equal(patch.missing(x, v[from]), undefined); patch.build(x, v[from], `${d}/out${from}`); assert.equal(all("out" + from), all("v2")); }
  const x = patch.read(d + "/2.patch"); assert.equal(patch.stage(x, v[1], d + "/st"), 1); assert.deepEqual(fs.readdirSync(d + "/st"), ["new"]);
  fs.appendFileSync(v[0] + "/a/big", "!"); assert.equal(patch.missing(x, v[0]).p, "a/big"); // changed by something else: the complete download is used
  // A large program file in which a few bytes changed: only those chunks travel, also over two versions at once.
  const huge = crypto.randomBytes(9 << 20), prog = (i) => { const b = Buffer.from(huge); if (i > 0) b.write("version 1", 5000); if (i > 1) { b.write("version 2", 5000); b.write("sum", 7 << 20); } return b; };
  for (const i of [0, 1, 2]) { const at = tree("w" + i, { "a.exe": "" }); fs.writeFileSync(at + "/a.exe", prog(i)); execFileSync(process.execPath, ["scripts/patch.mjs", at, `${d}/w${i}.patch`, "3.0." + i, ...(i ? [`${d}/w${i - 1}.patch`] : [])]); }
  assert.ok(fs.statSync(d + "/w2.patch").size < 700000); for (const from of [0, 1]) { const w = patch.read(d + "/w2.patch"); assert.equal(patch.missing(w, d + "/w" + from), undefined); assert.equal(patch.stage(w, d + "/w" + from, d + "/ws" + from), 1); assert.ok(fs.readFileSync(d + `/ws${from}/a.exe`).equals(prog(2))); }
  fs.truncateSync(d + "/w0/a.exe", 99); assert.equal(patch.missing(patch.read(d + "/w2.patch"), d + "/w0").p, "a.exe");
  const y = patch.read(d + "/2.patch"); y.files.find((f) => f.p === "new").p = "../../evil"; assert.throws(() => patch.build(y, v[1], d + "/bad"), /path/);
});
