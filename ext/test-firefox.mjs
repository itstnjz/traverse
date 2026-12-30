// Firefox through geckodriver (plain WebDriver). FIREFOX and GECKODRIVER say where they are.
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { spawn, execFileSync } from "node:child_process";
export default async function firefox(dir, shots) {
  fs.mkdirSync(shots, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "extf-")), id = "11111111-2222-4333-8444-555555555555", port = 4444 + (process.pid % 500), errors = [];
  const own = { env: { ...process.env, LD_LIBRARY_PATH: "" } }; // the system's certutil with the system's libraries
  execFileSync("certutil", ["-N", "-d", "sql:" + profile, "--empty-password"], own);
  execFileSync("certutil", ["-A", "-d", "sql:" + profile, "-n", "test", "-t", "C,,", "-i", process.env.ROOT], own);
  fs.writeFileSync(path.join(profile, "user.js"), [["extensions.webextensions.uuids", JSON.stringify({ "vpn@accountor.ac": id })], ["devtools.console.stdout.content", true], ["devtools.console.stdout.chrome", true], ["browser.dom.window.dump.enabled", true]]
    .map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join("\n"));
  const driver = spawn(process.env.GECKODRIVER || "geckodriver", ["--port", String(port), "--profile-root", os.tmpdir(), "--allow-system-access"]);
  const log = (b) => { for (const line of String(b).split("\n")) if (/(JavaScript error|console\.error).*(moz-extension|AcclineVPN)|AcclineVPN:/.test(line)) errors.push(line); };
  driver.stdout.on("data", log); driver.stderr.on("data", log);
  const at = `http://127.0.0.1:${port}`;
  const call = async (method, url, body) => {
    const r = await (await fetch(at + url, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) })).json();
    if (r.value?.error) throw Error(r.value.error + ": " + r.value.message);
    return r.value;
  };
  for (let i = 0; ; i++) try { await call("GET", "/status"); break; } catch (e) { if (i > 50) throw e; await new Promise((r) => setTimeout(r, 200)); }
  const session = await call("POST", "/session", { capabilities: { alwaysMatch: { "moz:firefoxOptions": { binary: process.env.FIREFOX, args: ["-headless", "-profile", profile] } } } });
  const s = `/session/${session.sessionId}`;
  await call("POST", s + "/moz/addon/install", { path: dir, temporary: true });
  await call("POST", s + "/window/rect", { width: 340, height: 700 });
  const popup = (await call("GET", s + "/window")), url = `moz-extension://${id}/popup.html`;
  const to = (handle) => call("POST", s + "/window", { handle });
  const run = async (code) => { await to(popup); return call("POST", s + "/execute/sync", { script: "if (window.wrappedJSObject) globalThis.browser = window.wrappedJSObject.browser; return eval(arguments[0]);", args: [code] }); };
  await call("POST", s + "/url", { url });
  return {
    popup: { run, shot: async (n) => { await to(popup); fs.writeFileSync(`${shots}/firefox-${n}.png`, Buffer.from(await call("GET", s + "/moz/screenshot/full"), "base64")); } },
    async visit(address, ms = 15000) {
      const { handle } = await call("POST", s + "/window/new", { type: "tab" });
      await to(handle);
      try {
        await call("POST", s + "/timeouts", { pageLoad: ms });
        await call("POST", s + "/url", { url: address });
        return await call("POST", s + "/execute/sync", { script: "return document.body.textContent.length;", args: [] });
      } finally { await call("DELETE", s + "/window"); await to(popup); }
    },
    reopen: async () => { await to(popup); await call("POST", s + "/url", { url: "about:blank" }); await call("POST", s + "/url", { url }); },
    errors: () => errors, close: async () => { await call("DELETE", s).catch(() => {}); driver.kill(); },
  };
}
