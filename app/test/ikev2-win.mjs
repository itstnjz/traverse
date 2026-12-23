// node test/ikev2-win.mjs HOST [LINKS_FILE]: dials with the app's code. With a links file, takes the sign-in from the panel's own ikev2:// link.
import fs from "node:fs"; import os from "node:os"; import { createRequire } from "node:module"; import { parseLink } from "../src/engine.js";
const n = createRequire(import.meta.url)("../electron/native.cjs"), f = process.argv[3];
const s = f ? parseLink(fs.readFileSync(f, "utf8").split("\n").find((l) => l.startsWith("ikev2://")).trim()) : { host: process.argv[2], login: "sara", pass: "se&<cret'\"é" };
const api = n(fs.mkdtempSync(os.tmpdir() + "/ik-"), (m) => console.log("notice", m)), t = Date.now();
try { await api.ikev2Start(s); console.log("CONNECTED in", Date.now() - t, "ms; status", await api.ikev2Status()); const r = await (await fetch("https://1.1.1.1/cdn-cgi/trace")).text(); console.log(r.match(/ip=.*/)[0]); await api.ikev2Stop(); console.log("status after stop", await api.ikev2Status()); } catch (e) { console.log("RESULT", e.message, "after", Date.now() - t, "ms"); process.exitCode = f ? 1 : 0; }
