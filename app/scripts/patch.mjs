// node scripts/patch.mjs FOLDER|FILE.apk OUT.patch VERSION [OLD.patch]
// Writes what changed since the release that OLD.patch leads to, and everything that changed before it, back to the last
// complete start. So one small file updates people who skipped a few versions. When it would grow too large, it starts anew.
import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib"; import crypto from "node:crypto";
const [src, out, version, old] = process.argv.slice(2), sha = (b) => crypto.createHash("sha256").update(b).digest("hex"), apk = src.endsWith(".apk");
const open = (f) => { const b = f && fs.existsSync(f) ? fs.readFileSync(f) : null; if (!b) return null; try { const x = b[0] === 0x1f && b[1] === 0x8b ? zlib.gunzipSync(b) : zlib.brotliDecompressSync(b), n = x.readUInt32LE(4); return JSON.parse(x.toString("utf8", 8, 8 + n)); } catch { return null; } };
// Windows writes the version and a checksum into the program file, 230 MB of which stay the same. So large files are compared in chunks.
const CHUNK = 1 << 18, chunks = (b) => { let c = ""; for (let i = 0; i < b.length; i += CHUNK) c += sha(b.subarray(i, i + CHUNK)).slice(0, 12); return c; }, nth = (c, i) => c.slice(i * 12, i * 12 + 12);
let files = [], total = 0; const data = new Map();
if (!apk) {
  const walk = (d) => { for (const e of fs.readdirSync(path.join(src, d), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) { const p = d ? d + "/" + e.name : e.name, q = path.join(src, p); if (e.isSymbolicLink()) files.push({ p, l: fs.readlinkSync(q) }); else if (e.isDirectory()) walk(p); else { const b = fs.readFileSync(q), h = sha(b); data.set(h, b); total += b.length; files.push({ p, h, s: b.length, m: fs.statSync(q).mode & 0o777, ...(b.length > 8 << 20 ? { c: chunks(b) } : {}) }); } } };
  walk("");
} else { // an APK is a zip: the packed content of each entry is one piece, and what lies between them another
  const b = fs.readFileSync(src); total = b.length; let e = b.length - 22; while (b.readUInt32LE(e) !== 0x06054b50) e--;
  let at = b.readUInt32LE(e + 16), l = []; for (let i = 0, n = b.readUInt16LE(e + 10); i < n; i++) { const size = b.readUInt32LE(at + 20), h = b.readUInt32LE(at + 42), from = h + 30 + b.readUInt16LE(h + 26) + b.readUInt16LE(h + 28); if (size >= 2048) l.push([from, size]); at += 46 + b.readUInt16LE(at + 28) + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32); }
  l.sort((x, y) => x[0] - y[0]); let p = 0; const add = (a, z, own) => { if (z <= a) return; const x = b.subarray(a, z), h = sha(x); data.set(h, x); files.push({ h, s: x.length, ...(own ? { raw: 1 } : {}) }); };
  for (const [a, s] of l) { add(p, a, 1); add(a, a + s); p = a + s; } add(p, b.length, 1);
}
const was = open(old), hashes = (l) => new Set(l.filter((f) => f.h && !f.raw).map((f) => f.h));
const olds = new Map((was?.files || []).filter((f) => f.c).map((f) => [f.p, f]));
const make = (base, since) => { const some = (f) => { const o = f.c && olds.get(f.p); if (!o || (!since && o.at >= 0 && !o.x)) return null; const more = new Set(since ? [] : o.x || []), l = []; for (let i = 0; i * CHUNK < f.s; i++) if (more.has(i) || nth(o.c, i) !== nth(f.c, i)) l.push(i); return l.length * CHUNK < f.s * 0.6 ? l : null; }; const at = new Map(), l = []; let n = 0; const list = files.map((f) => { if (!f.h) return f; if (!f.raw && base.has(f.h)) return f; const x = some(f); if (x) { const b = data.get(f.h), from = n; for (const i of x) { const z = b.subarray(i * CHUNK, (i + 1) * CHUNK); l.push(z); n += z.length; } return { ...f, at: from, x }; }
    if (!at.has(f.h)) { at.set(f.h, n); l.push(data.get(f.h)); n += f.s; } return { ...f, at: at.get(f.h) }; }); return { list, l, n }; };
// Without an older release everything counts as known: the file then only says which files this version is made of.
let x = make(was ? hashes(was.files.filter((f) => !(f.at >= 0))) : hashes(files)); if (was && x.n > total * 0.3) x = make(hashes(was.files), 1);
const head = Buffer.from(JSON.stringify({ version, kind: apk ? "apk" : "tree", ...(apk ? { size: total, sha256: sha(fs.readFileSync(src)) } : {}), files: x.list })), n = Buffer.alloc(8); n.write("AVP1", "latin1"); n.writeUInt32LE(head.length, 4);
const all = Buffer.concat([n, head, ...x.l]); fs.writeFileSync(out, apk ? zlib.gzipSync(all, { level: 9 }) : zlib.brotliCompressSync(all, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_LGWIN]: 24, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: all.length } }));
console.log(path.basename(out), version, (fs.statSync(out).size / 1e6).toFixed(2) + " MB of " + (total / 1e6).toFixed(0) + " MB,", x.l.length, "changed of", files.length);
