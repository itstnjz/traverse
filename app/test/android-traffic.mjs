// Drives the app in the emulator through its own page. See android-traffic.sh.
import { execFileSync } from "node:child_process"; import fs from "node:fs";
const adb = (...a) => { try { return execFileSync("adb", a, { timeout: 40000 }).toString(); } catch (e) { return String(e.stdout || ""); } }, wait = (ms) => new Promise((r) => setTimeout(r, ms)), link = fs.readFileSync("/tmp/sub", "utf8").trim(); let bad = 0, ws, id = 0; const calls = new Map(), ok = (n, v, x = "") => { console.log(v ? "ok  " : "FAIL", n, v ? "" : x); bad += !v; };
async function page() {
  for (let i = 0; i < 40; i++) try { const pid = adb("shell", "pidof", "ac.accountor.traverse").trim().split(" ")[0]; adb("forward", "tcp:9222", "localabstract:webview_devtools_remote_" + pid); const l = await (await fetch("http://127.0.0.1:9222/json")).json(), p = l.find((x) => /localhost/.test(x.url)); ws?.close(); ws = new WebSocket(p.webSocketDebuggerUrl); await new Promise((r, n) => { ws.onopen = r; ws.onerror = n; }); ws.onmessage = (m) => { const j = JSON.parse(m.data); calls.get(j.id)?.(j); calls.delete(j.id); }; return; } catch { await wait(1500); }
  throw new Error("the app's page was not found");
}
const run = (code) => new Promise((r, n) => { const i = ++id; calls.set(i, (j) => (j.result?.exceptionDetails ? n(new Error(j.result.exceptionDetails.exception?.description || "page")) : r(j.result?.result?.value))); ws.send(JSON.stringify({ id: i, method: "Runtime.evaluate", params: { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true } })); setTimeout(() => n(new Error("the page did not answer")), 60000); });
const until = async (code, s) => { for (const e = Date.now() + s * 1000; Date.now() < e; await wait(700)) try { if (await run("return " + code)) return true; } catch {} return false; }, text = () => run("return document.body.innerText.replace(/\\s+/g,' ').slice(0,300)");
await page(); await until("!!document.querySelector('.slide')", 40); await run("document.querySelector('.slide').click()"); await wait(1200);
await run(`const i=document.querySelector('.field input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(link)});i.dispatchEvent(new Event('input',{bubbles:true}));`); await wait(300); await run("[...document.querySelectorAll('.btn')].pop().click()");
ok("the link is taken", await until("!!document.querySelector('.power')", 60), await text());
const kinds = await run("return JSON.parse(localStorage['tv-sub']).servers.map(s=>s.kind)"); console.log("    ", kinds.join(", "));
const curl = () => adb("shell", "command -v curl >/dev/null && curl -s -m 12 https://1.1.1.1/cdn-cgi/trace || echo none"), had = curl(); console.log("     curl in this Android:", /ip=/.test(had));
for (const k of [...new Set(kinds.filter((x) => !/^(IKEv2|OpenVPN)/.test(x))), "game"]) {
  await run(`localStorage['tv-proto']=JSON.stringify(${JSON.stringify(k === "game" ? "auto" : k)});const o=JSON.parse(localStorage['tv-opt']||'{}');localStorage['tv-opt']=JSON.stringify({...o,game:${k === "game" ? '"eu"' : '""'}});localStorage['tv-fast']='{}';localStorage['tv-doors']='{}';location.reload()`).catch(() => {}); await wait(3500); await page();
  await until("!!document.querySelector('.power')", 30); await run("document.querySelector('.power').click()"); const on = await until("document.querySelector('.power').classList.contains('on')", 50), used = await run("return JSON.parse(localStorage['tv-used']||'[]').map(x=>x.kind)").catch(() => []), t = on && /ip=/.test(had) ? curl() : "ip=";
  ok(k + " connects", on && /ip=/.test(t) && (k === "game" || used.every((x) => x === k)), JSON.stringify({ on, used, t, text: await text().catch(() => "") }));
  if (k === "game") console.log("     ", (await text()).slice(0, 220)); if (on) { await run("document.querySelector('.power').click()"); await until("!document.querySelector('.power').classList.contains('on')", 20); await wait(800); }
}
ok("the side program ends with the connection", !/libside/.test(adb("shell", "ps -A | grep libside")), adb("shell", "ps -A | grep libside")); console.log(bad ? "BAD " + bad : "ALL OK"); process.exit(bad ? 1 : 0);
