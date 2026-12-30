// node web/page/test.mjs   Opens every tab of the customer's page, in both languages and as several devices. Needs web/dist
// (web/build.sh) and the playwright-core of the app.
import fs from "node:fs"; import http from "node:http"; import path from "node:path"; import assert from "node:assert/strict"; import { createRequire } from "node:module";
const root = path.resolve(import.meta.dirname, "../.."), { chromium } = createRequire(root + "/app/package.json")("playwright-core"), read = (f) => fs.readFileSync(path.join(root, "web", f), "utf8"), shots = process.env.SHOTS;
const file = (k) => ({ ready: true, name: "AcclineVPN-" + k }), apps = Object.fromEntries(["android", "win", "mac-arm64", "mac-x64", "linux"].map((k) => [k, file(k)]));
const plan = { server: "Accountor.ac", name: "Test", status: "active", used: 3e9, quota: 5e10, expires: 0, days: 30, sub: "https://127.0.0.1/s/x", items: [{ name: "DE", cc: "DE", city: "Frankfurt", via: "Flux", link: "vless://x" }], vpn: [], iphone: true, apps, ext: true, stores: {} };
let data; const srv = http.createServer((q, r) => { if (!/^\/s\/x\/?$/.test(q.url)) { r.statusCode = 404; return r.end(); } r.setHeader("Content-Type", "text/html"); r.end(read("user.html").replaceAll("{{.Base}}", "/s/x").replace("{{.CSS}}", () => read("dist/page.css")).replace("{{.QR}}", () => read("dist/qr.js")).replace("{{.JS}}", () => read("dist/page.js")).replace("{{.Data}}", () => JSON.stringify(data)).replace(/\{\{[^}]*\}\}/g, "")); }).listen(0, "127.0.0.1");
await new Promise((r) => srv.once("listening", r)); const url = `http://127.0.0.1:${srv.address().port}/s/x`;
const B = await chromium.launch({ executablePath: process.env.CHROME || "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome", args: ["--no-sandbox"] });
const UA = { win: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36", linux: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36", fox: "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0", android: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36" };
const visit = async (ua, d, locale = "en-US") => { data = { ...plan, ...d }; const c = await B.newContext({ userAgent: UA[ua], locale, viewport: { width: 430, height: 1000 } }), p = await c.newPage(), errs = []; p.on("pageerror", (e) => errs.push(e.message)); await p.goto(url); return { c, p, errs }; };
for (const ua of Object.keys(UA)) for (const locale of ["en-US", "fa-IR"]) for (const some of [apps, { android: file("android"), linux: file("linux") }, {}]) {
  const { c, p, errs } = await visit(ua, { apps: some }, locale), tabs = await p.locator(".tabs button").evaluateAll((l) => l.map((x) => x.id.slice(2)));
  assert.deepEqual(errs, [], ua); assert.equal(tabs.includes("linux"), !!some.linux); if (ua === "linux" && some.linux) assert.equal(await p.getAttribute("#t-linux", "aria-selected"), "true");
  for (const k of [...tabs, ...tabs.reverse()]) { await p.click("#t-" + k); assert.equal(await p.getAttribute("#t-" + k, "aria-selected"), "true", k); assert.deepEqual(errs, [], k); assert.ok((await p.innerText("#how")).length > 60, k + " has steps"); if (some.linux && k === "linux") assert.ok(await p.isVisible('a[href="/s/x/app/AcclineVPN-linux"]')); }
  if (shots && ua === "linux" && some === apps) { await p.click("#t-linux"); await p.waitForTimeout(700); await p.screenshot({ path: `${shots}/tab-linux-${locale}.png`, fullPage: true }); }
  await c.close();
}
console.log("ok   every tab opens on every device, in both languages");
const C = "https://chromewebstore.google.com/detail/a/b", M = "https://microsoftedge.microsoft.com/addons/detail/a/b", F = "https://addons.mozilla.org/firefox/downloads/latest/a/latest.xpi", Z = "/s/x/acclinevpn-chrome.zip", X = "/s/x/acclinevpn.xpi"; UA.edge = UA.win + " Edg/140.0";
for (const [ua, stores, want] of [["win", {}, [Z]], ["win", { chrome: C }, [C]], ["win", { chrome: C, firefox: F, edge: M }, [C, M, F]], ["win", { firefox: F, edge: M }, [Z, M, F]], ["edge", { chrome: C }, [C]], ["edge", { edge: M, firefox: F }, [M, F]], ["edge", { firefox: F }, [Z, F]], ["fox", { chrome: C, firefox: "acclinevpn.xpi" }, [X, C]], ["fox", { edge: M }, [Z, M]]]) {
  const { c, p, errs } = await visit(ua, { stores }); const d = p.locator("#how details", { hasText: "Only need your browser?" }); await d.locator("summary").click();
  assert.deepEqual(await d.locator("a").evaluateAll((l) => l.map((a) => a.getAttribute("href"))), want, ua + JSON.stringify(stores)); assert.deepEqual(errs, []); if (shots && want.length > 1) await p.screenshot({ path: `${shots}/store-${ua}.png`, fullPage: true }); await c.close();
}
console.log("ok   the browser's own store comes first, and the download only where there is none"); await B.close(); srv.close();
