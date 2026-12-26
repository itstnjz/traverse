// electron test/big-fetch.cjs FILE   The downloader in the real app's own network stack, with a complete installer.
const { app, session } = require("electron"), http = require("node:http"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), crypto = require("node:crypto"), fetchFile = require("../electron/fetch.cjs");
app.whenReady().then(async () => {
  const b = fs.readFileSync(process.argv[process.argv.length - 1]), dir = fs.mkdtempSync(path.join(os.tmpdir(), "big-")), said = {};
  const srv = http.createServer((q, r) => { const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range), a = +m[1], z = Math.min(b.length - 1, +m[2]); r.writeHead(206, { "content-range": `bytes ${a}-${z}/${b.length}`, "content-length": z - a + 1 }); r.end(b.subarray(a, z + 1)); }).listen(0, "127.0.0.1"); await new Promise((r) => srv.once("listening", r));
  const get = async (u, _, ms, o, lane) => { const s = session.fromPartition("side-" + lane); await s.setProxy({ mode: "direct" }); try { return await s.fetch(u, { cache: "no-store", credentials: "omit", ...o }); } catch (e) { const k = "fetch: " + e.message; said[k] = (said[k] || 0) + 1; throw e; } };
  const w = fs.writeSync; fs.writeSync = (...a) => { try { return w(...a); } catch (e) { const k = "write: " + e.message; said[k] = (said[k] || 0) + 1; throw e; } };
  const f = { name: "A.exe", size: b.length, sha256: crypto.createHash("sha256").update(b).digest("hex"), parts: ["A.exe"] }, t = Date.now(); let end = false; setTimeout(() => (end = true), 60000);
  const bad = process.env.DEAD ? [{ u: "http://127.0.0.1:1/" }] : [];
  await fetchFile({ f, to: path.join(dir, "0123-A.exe"), get, sources: () => [{ u: `http://127.0.0.1:${srv.address().port}/` }, ...bad], stop: () => end, fault: (e) => { const k = "piece: " + (e.stack || e).toString().split("\n").slice(0, 2).join(" "); said[k] = (said[k] || 0) + 1; } }).then(() => console.log("ok   downloaded in", Date.now() - t, "ms"), (e) => { console.log("FAIL", e.message); process.exitCode = 1; });
  console.log(JSON.stringify(said, null, 1)); app.exit(process.exitCode || 0);
});
