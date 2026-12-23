// node test/ikev2-win.mjs HOST [LINKS_FILE]: dials with the app's code. With a links file, takes the sign-in from the panel's own ikev2:// link.
import fs from "node:fs"; import os from "node:os"; import { createRequire } from "node:module"; import { parseLink } from "../src/engine.js";
const n = createRequire(import.meta.url)("../electron/native.cjs"), f = process.argv[3];
const s = f ? parseLink(fs.readFileSync(f, "utf8").split("\n").find((l) => l.startsWith("ikev2://")).trim()) : { host: process.argv[2], login: "sara", pass: "se&<cret'\"é" };
const api = n(fs.mkdtempSync(os.tmpdir() + "/ik-"), (m) => console.log("notice", m)), t = Date.now();
// The page comes from an address that only the server has, so it can arrive only through the VPN.
try { await api.ikev2Start(s); console.log("CONNECTED in", Date.now() - t, "ms; status", await api.ikev2Status()); if (f) { const r = await fetch("http://203.0.113.5:8000/", { signal: AbortSignal.timeout(20000) }), b = await r.arrayBuffer(); console.log("TRAFFIC", b.byteLength, "bytes through the VPN"); if (b.byteLength !== 5000000) throw new Error("incomplete"); } }
catch (e) { console.log("RESULT", e.message, "after", Date.now() - t, "ms"); process.exitCode = f ? 1 : 0; }
finally { await api.ikev2Stop(); await new Promise((r) => setTimeout(r, 1500)); console.log("status after stop", await api.ikev2Status()); }
