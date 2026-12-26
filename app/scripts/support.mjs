// node scripts/support.mjs            Fetches the support connection from the owner's panel into app/support.json, if it has one.
// node scripts/support.mjs LIST KEY   Puts it into the signed list of updates LIST and signs that again, when it has changed.
import fs from "node:fs"; import crypto from "node:crypto";
const FROM = process.env.SUPPORT_URL ? [process.env.SUPPORT_URL] : [":8443", ":2087", ":2096", ""].map((p) => `https://vpn.accoundor.online${p}/s/support.json`), file = new URL("../support.json", import.meta.url), [list, key] = process.argv.slice(2);
let x = null; for (const u of FROM) try { const r = await fetch(u, { signal: AbortSignal.timeout(20000) }); if (r.ok) { x = await r.json(); break; } } catch {}
const good = Array.isArray(x?.links) && x.links.length > 0 && x.links.length <= 40 && x.links.every((l) => typeof l === "string" && l.length < 4000 && /^(vless|vmess|trojan|flux|hysteria2):\/\//.test(l));
if (!good) { console.log("no support connection there"); process.exit(); }
const now = { at: +x.at || Math.floor(Date.now() / 1000), links: x.links };
if (!list) { fs.writeFileSync(file, JSON.stringify(now)); console.log(now.links.length, "ways in"); process.exit(); }
const d = JSON.parse(JSON.parse(fs.readFileSync(list)).data); if (JSON.stringify(d.support?.links) === JSON.stringify(now.links)) { console.log("unchanged"); process.exit(); }
d.support = now; const data = JSON.stringify(d); fs.writeFileSync(list, JSON.stringify({ data, sig: crypto.sign("sha256", Buffer.from(data), fs.readFileSync(key, "utf8")).toString("base64") })); console.log("changed:", now.links.length, "ways in");
