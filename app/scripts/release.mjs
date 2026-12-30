// node scripts/release.mjs FOLDER KEY.pem [OLD-latest.json]   Writes the signed list that the apps and panels read.
// Files too large for GitHub are cut into parts. An installer kept from an earlier release keeps its earlier version.
import fs from "node:fs"; import crypto from "node:crypto"; import path from "node:path";
const [dir, key, old] = process.argv.slice(2), here = (f) => new URL("../" + f, import.meta.url), version = JSON.parse(fs.readFileSync(here("package.json"))).version, MAX = 95 << 20;
let before = {}; try { before = JSON.parse(JSON.parse(fs.readFileSync(old)).data).files; } catch {}
const files = {}, sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
// The .patch next to each holds only what changed since earlier versions (patch.mjs); apps from 2.20 on download that.
for (const [k, name] of [["android", "AcclineVPN.apk"], ["win", "AcclineVPN-win-x64.exe"], ["mac-arm64", "AcclineVPN-mac-arm64.dmg"], ["mac-x64", "AcclineVPN-mac-x64.dmg"], ["linux", "AcclineVPN-linux-x64.deb"]].flatMap(([k, n]) => [[k, n], [k + (k === "win" ? "-files" : "-patch"), n.replace(/\.\w+$/, ".patch")]])) {
  const f = path.join(dir, name); if (!fs.existsSync(f)) continue; const b = fs.readFileSync(f), h = sha(b), kept = fs.existsSync(f + ".old"); fs.rmSync(f + ".old", { force: true });
  const parts = b.length <= MAX ? [name] : Array.from({ length: Math.ceil(b.length / (80 << 20)) }, (_, i) => name + ".part-a" + "abcdefghij"[i]);
  if (parts.length > 1) { parts.forEach((p, i) => fs.writeFileSync(path.join(dir, p), b.subarray(i * (80 << 20), (i + 1) * (80 << 20)))); fs.rmSync(f); }
  if (kept && before[k]?.sha256 !== h) continue; // of unknown version, so it is not offered as an update
  files[k] = { version: kept ? before[k].version : version, name, size: b.length, sha256: h, parts };
}
let support = null; try { const x = JSON.parse(fs.readFileSync(here("support.json"))); if (x.links?.length) support = x; } catch {} if (!support) try { support = JSON.parse(JSON.parse(fs.readFileSync(old)).data).support || null; } catch {}
if (key) { const data = JSON.stringify({ ...(support ? { support } : {}), version, at: Math.floor(Date.now() / 1000), notes: JSON.parse(fs.readFileSync(here("RELEASE.json"))), files }); fs.writeFileSync(path.join(dir, "latest.json"), JSON.stringify({ data, sig: crypto.sign("sha256", Buffer.from(data), fs.readFileSync(key, "utf8")).toString("base64") })); }
console.log(version, Object.entries(files).map(([k, f]) => `${k} ${f.version} ${f.size}`).join(", "), key ? "signed" : "not signed");
