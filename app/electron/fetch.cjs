// Downloads one file in pieces, several at a time and from every source at once. Pieces that arrived are kept: when the
// connection drops the download waits, and it goes on from there, also after the app or the computer was restarted.
const fs = require("node:fs"), crypto = require("node:crypto");
const PIECE = 1 << 20, PART = 80 << 20, GITHUB = "https://raw.githubusercontent.com/", sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hash = (f) => new Promise((ok, no) => { const h = crypto.createHash("sha256"); fs.createReadStream(f, { highWaterMark: 1 << 20 }).on("data", (d) => h.update(d)).on("end", () => ok(h.digest("hex"))).on("error", no); });

/** get(url, vpn, ms, options, lane) fetches. sources() lists {u, vpn}. say({p, paused}) reports. Throws GONE when no source has the file any more. */
module.exports = async function fetchFile({ f, to, get, sources: known, say = () => {}, lanes = 6, stop = () => false, stall = 15000, fault = () => {}, rest = [1500, 3000, 6000, 10000] }) {
  if (fs.existsSync(to) && fs.statSync(to).size === f.size && (await hash(to)) === f.sha256) return;
  const part = to + ".part", map = to + ".map", n = Math.ceil(f.size / PIECE);
  for (let round = 0; ; round++) {
    // When the pieces did not fit together, a source had another file of that name: then only the first, which offered this release.
    const sources = () => { const l = known(); return round ? l.filter((s) => s.u === l[0].u) : l; };
    let have = new Set(); try { if (fs.statSync(part).size === f.size) have = new Set(JSON.parse(fs.readFileSync(map, "utf8")).filter((i) => i >= 0 && i < n)); } catch {}
    const o = fs.openSync(part, have.size ? "r+" : "w+"); fs.ftruncateSync(o, f.size);
    const len = (i) => Math.min(PIECE, f.size - i * PIECE), todo = [], rate = new Map(), bad = new Map(); let got = [...have].reduce((a, i) => a + len(i), 0), flying = 0, kept = Date.now(), shown = -1, paused = false;
    for (let i = 0; i < n; i++) if (!have.has(i)) todo.push(i);
    const keep = () => { fs.fsyncSync(o); fs.writeFileSync(map + ".new", JSON.stringify([...have])); fs.renameSync(map + ".new", map); kept = Date.now(); };
    const tell = () => { const p = Math.min(99, Math.floor(((got + flying) * 100) / f.size)); if (p !== shown || paused) { shown = p; say({ p, paused }); } };
    const key = (s) => s.u + (s.vpn ? "|v" : ""), ready = (s) => (bad.get(key(s))?.until || 0) < Date.now();
    /** The quickest source so far; now and then another one gets a try. */
    const choose = (lane) => { const l = sources().filter(ready); if (!l.length) return null; const fresh = l.filter((s) => !rate.has(key(s))); if (fresh.length && (lane % 2 || fresh.length === l.length)) return fresh[lane % fresh.length]; return Math.random() < 0.06 ? l[Math.floor(Math.random() * l.length)] : l.reduce((a, b) => ((rate.get(key(b)) || 0) > (rate.get(key(a)) || 0) ? b : a)); };
    async function piece(i, s, lane) {
      const from = i * PIECE, size = len(i), github = s.u.startsWith(GITHUB), many = github && f.parts.length > 1, name = github ? f.parts[many ? Math.floor(from / PART) : 0] : f.name, at = many ? from % PART : from, c = new AbortController(), t0 = Date.now(); let k = 0, timer = setTimeout(() => c.abort(), stall);
      try {
        const r = await get(s.u + name, s.vpn, 0, { headers: { Range: `bytes=${at}-${at + size - 1}`, "Accept-Encoding": "identity" }, signal: c.signal }, lane);
        const wrong = (m) => Object.assign(new Error(m), { gone: true }); if (r.status !== 206 && !(r.status === 200 && f.size === size && !many)) throw r.status < 500 && r.status !== 429 ? wrong("status " + r.status) : new Error("status " + r.status);
        const told = r.headers.get("content-length"); if (told && +told !== size) throw wrong("length");
        const whole = +(/\/(\d+)$/.exec(r.headers.get("content-range") || "") || [])[1]; if (whole && whole !== (many ? Math.min(PART, f.size - Math.floor(from / PART) * PART) : f.size)) throw wrong("another release");
        const b = Buffer.alloc(size), rd = r.body.getReader();
        for (;;) { const x = await rd.read(); if (x.done) break; clearTimeout(timer); timer = setTimeout(() => c.abort(), stall); if (k + x.value.length > size) throw new Error("too long"); b.set(x.value, k); k += x.value.length; flying += x.value.length; tell(); if (stop()) throw new Error("stopped"); }
        if (k !== size) throw new Error("cut off"); fs.writeSync(o, b, 0, size, from); have.add(i); got += size; const v = size / Math.max(1, Date.now() - t0), was = rate.get(key(s)); rate.set(key(s), was ? was * 0.7 + v * 0.3 : v); bad.delete(key(s));
      } finally { flying -= k; clearTimeout(timer); c.abort(); }
    }
    let dry = 0; tell();
    const run = async (lane) => {
      while (todo.length && !stop()) {
        const s = choose(lane); if (!s) { // nothing answers: wait, and take it up again where it stopped
          const l = sources(); const b = l.map((x) => bad.get(key(x))); if (b.some((x) => x?.gone > 2) && b.every((x) => x?.gone > 2 || x?.n > 4)) return; // one does not have it, and the others cannot be reached
          if (!paused) { paused = true; tell(); } await sleep(400 + lane * 30); continue; }
        const i = todo.shift();
        try { await piece(i, s, lane); dry = 0; if (paused) { paused = false; tell(); } if (Date.now() - kept > 1500) keep(); }
        catch (e) { fault(e); todo.unshift(i); const b = bad.get(key(s)) || { n: 0, gone: 0 }; b.n++; if (e.gone) b.gone++; dry++; b.until = Date.now() + (e.gone ? Math.min(4000, rest[rest.length - 1]) : rest[Math.min(rest.length - 1, b.n - 1)]); rate.set(key(s), (rate.get(key(s)) || 0) * 0.5); bad.set(key(s), b); }
      }
    };
    try { await Promise.all(Array.from({ length: Math.max(1, Math.min(lanes, todo.length)) }, (_, i) => run(i))); } finally { keep(); fs.closeSync(o); }
    if (stop()) throw new Error("stopped"); if (todo.length) throw Object.assign(new Error("gone"), { code: "GONE" });
    if ((await hash(part)) === f.sha256) { fs.renameSync(part, to); fs.rmSync(map, { force: true }); say({ p: 100, paused: false }); return; }
    fs.rmSync(part, { force: true }); fs.rmSync(map, { force: true }); if (round) throw Object.assign(new Error("damaged"), { code: "DAMAGED" });
  }
};
module.exports.hash = hash;
