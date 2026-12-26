// A new version as the files that changed. Everything else is taken from the installed app after its checksum was compared,
// so the result is the same as a full download, byte for byte. Written by scripts/patch.mjs.
const fs = require("node:fs"), path = require("node:path"), zlib = require("node:zlib"), crypto = require("node:crypto");
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
exports.read = (file) => { const b = zlib.brotliDecompressSync(fs.readFileSync(file)); if (b.toString("latin1", 0, 4) !== "AVP1") throw new Error("format"); const n = b.readUInt32LE(4), h = JSON.parse(b.toString("utf8", 8, 8 + n)); return { ...h, data: b.subarray(8 + n) }; };
const inside = (p) => { if (!p || path.isAbsolute(p) || /^[A-Za-z]:|\\/.test(p) || p.split("/").includes("..")) throw new Error("path"); return p; };
/** What is not in the patch has to be in the installed app, unchanged. Returns the first file that is not. */
exports.missing = (x, app) => x.files.find((f) => { if (f.l !== undefined || f.at >= 0) return false; try { return sha(fs.readFileSync(path.join(app, inside(f.p)))) !== f.h; } catch { return true; } });
const blob = (x, f) => { const b = x.data.subarray(f.at, f.at + f.s); if (sha(b) !== f.h) throw new Error("damaged"); return b; };
/** A complete new app next to the old one. On a Mac's own disk format copying costs neither time nor space. */
exports.build = (x, app, to) => {
  for (const f of x.files) {
    const t = path.join(to, inside(f.p)); fs.mkdirSync(path.dirname(t), { recursive: true });
    if (f.l !== undefined) { if (path.isAbsolute(f.l) || path.relative(to, path.resolve(path.dirname(t), f.l)).startsWith("..")) throw new Error("path"); fs.symlinkSync(f.l, t); continue; }
    if (f.at >= 0) fs.writeFileSync(t, blob(x, f)); else fs.copyFileSync(path.join(app, f.p), t, fs.constants.COPYFILE_FICLONE); fs.chmodSync(t, f.m || 0o644);
  }
};
/** Only the changed files, to be put over the installed ones. */
exports.stage = (x, app, to) => { let n = 0; for (const f of x.files) if (f.at >= 0) { let same = false; try { same = sha(fs.readFileSync(path.join(app, inside(f.p)))) === f.h; } catch {} if (same) continue; const t = path.join(to, inside(f.p)); fs.mkdirSync(path.dirname(t), { recursive: true }); fs.writeFileSync(t, blob(x, f)); n++; } return n; };
