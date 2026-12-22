const { app, BrowserWindow, ipcMain, net, clipboard, shell, session, Tray, Menu, nativeTheme, nativeImage } = require("electron");
const { spawn } = require("node:child_process"), fs = require("node:fs"), path = require("node:path"), N = require("node:net"), proxy = require("./sysproxy.cjs");
const bin = process.env.TRAVERSE_BIN || (app.isPackaged ? path.join(process.resourcesPath, "bin") : path.join(__dirname, "../bin/dev"));
let win, tray, core = null, since = 0, ports = [0, 0], quitting = false;
const file = (n) => path.join(app.getPath("userData"), n), saved = () => file("proxy.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!app.requestSingleInstanceLock()) app.quit();
app.on("second-instance", () => show());
const show = () => { if (!win) return; win.show(); win.focus(); };

function open() {
  try { nativeTheme.themeSource = JSON.parse(fs.readFileSync(file("theme.json"), "utf8")); } catch { nativeTheme.themeSource = "system"; }
  win = new BrowserWindow({ width: 430, height: 830, minWidth: 370, minHeight: 600, backgroundColor: nativeTheme.shouldUseDarkColors ? "#080d18" : "#f7fafd", autoHideMenuBar: true, title: "Traverse", icon: path.join(__dirname, "../www/icon.png"), webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: true } });
  win.loadFile(path.join(__dirname, "../www/index.html"));
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" })); win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.on("close", (e) => { if (!quitting && core) { e.preventDefault(); win.hide(); } }); win.on("closed", () => (win = null));
}
const freePort = () => new Promise((ok, no) => { const s = N.createServer(); s.once("error", no); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
async function vars() { const r = await fetch(`http://127.0.0.1:${ports[1]}/debug/vars`, { signal: AbortSignal.timeout(1500) }); return r.json(); }

async function halt() {
  const c = core; core = null;
  await proxy.restore(saved()).catch(() => {});
  if (c && c.exitCode === null) { c.kill(); await Promise.race([new Promise((r) => c.once("exit", r)), sleep(2500)]); }
  fs.rmSync(file("run.json"), { force: true });
}
async function start(cfg, title, o = {}) {
  await halt();
  fs.writeFileSync(file("run.json"), JSON.stringify(cfg), { mode: 0o600 });
  // Once the person has allowed Traverse, macOS should not stop its own Xray as a separate download.
  if (process.platform === "darwin") try { require("node:child_process").execFileSync("/usr/bin/xattr", ["-dr", "com.apple.quarantine", bin], { stdio: "ignore" }); } catch {}
  let out = "";
  const c = spawn(path.join(bin, process.platform === "win32" ? "xray.exe" : "xray"), ["run", "-c", file("run.json")], { windowsHide: true, env: { ...process.env, XRAY_LOCATION_ASSET: bin } });
  core = c; const log = (d) => (out = (out + d).slice(-4000)); c.stdout.on("data", log); c.stderr.on("data", log);
  let dead = false; c.once("error", (e) => { dead = true; log(e.message); });
  c.once("exit", async () => { dead = true; if (core === c) { core = null; await proxy.restore(saved()).catch(() => {}); win?.webContents.send("t:state", { running: false, error: "core" }); } });
  for (let i = 0; i < 60; i++) { if (dead) { await halt(); throw new Error(out.trim().split("\n").pop() || "Xray did not start"); } try { await vars(); break; } catch { await sleep(120); } if (i === 59) { await halt(); throw new Error("Xray did not start"); } }
  if (core !== c) throw new Error("stopped");
  if (!process.env.TRAVERSE_NO_PROXY && o.sysProxy !== false) await proxy.set(ports[0], saved());
  since = Date.now();
}
const probe = ({ host, port, udp, quick }) => new Promise((ok) => { if (udp) return ok(0); const t = process.hrtime.bigint(), s = N.connect({ host, port }); s.setTimeout(quick ? 1400 : 2500); const end = (v) => { s.destroy(); ok(v); }; s.once("connect", () => end(Math.max(1, Number((process.hrtime.bigint() - t) / 1000000n)))); s.once("timeout", () => end(-1)); s.once("error", () => end(-1)); });

const api = {
  async fetchText(url) { if (!/^https?:\/\//.test(url)) throw new Error("address"); const r = await net.fetch(url, { headers: { "User-Agent": "Traverse/2.0 v2ray" }, signal: AbortSignal.timeout(20000) }); return { status: r.status, body: (await r.text()).slice(0, 8 << 20), headers: Object.fromEntries(r.headers) }; },
  ping: (l) => Promise.all(l.slice(0, 500).map(probe)), ports: async (fixed) => (ports = [fixed > 1023 && fixed < 65536 ? fixed : await freePort(), await freePort()]),
  start, stop: halt, status: () => ({ running: !!core, since }), metrics: vars, clipboard: () => clipboard.readText(),
  async testRoute(on) { await session.defaultSession.setProxy(on && core ? { proxyRules: "http://127.0.0.1:" + ports[0] } : { mode: "direct" }); await session.defaultSession.closeAllConnections(); },
  theme(dark, mode) { const m = { auto: "system", light: "light", dark: "dark" }[mode]; if (!m) return; nativeTheme.themeSource = m; fs.writeFileSync(file("theme.json"), JSON.stringify(m)); win?.setBackgroundColor(dark ? "#080d18" : "#f7fafd"); },
  openUrl(u) { if (/^https:\/\//.test(u)) shell.openExternal(u); },
};
const native = require("./native.cjs")(app.getPath("userData"), (m) => win?.webContents.send("t:native", m));
Object.assign(api, { ikev2Start: async (s) => { await halt(); return native.ikev2Start(s); }, ikev2Stop: () => native.ikev2Stop(), ikev2Status: () => native.ikev2Status(), openProfile: (n, t) => native.openProfile(n, t) });
app.on("before-quit", () => { native.ikev2Stop(); });
for (const k in api) ipcMain.handle("t:" + k, (e, ...a) => { if (e.senderFrame?.url.startsWith("file:")) return api[k](...a); throw new Error("refused"); });

app.whenReady().then(async () => {
  await proxy.restore(saved()).catch(() => {}); // after a crash the computer must not stay on a dead proxy
  fs.rmSync(file("run.json"), { force: true });
  await session.defaultSession.setProxy({ mode: "direct" });
  open(); app.on("activate", () => (win ? show() : open()));
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, "../www/icon.png")).resize({ width: 18, height: 18 })); tray.setToolTip("Traverse"); tray.on("click", show);
  tray.setContextMenu(Menu.buildFromTemplate([{ label: "Open Traverse", click: () => (win ? show() : open()) }, { label: "Quit", click: () => app.quit() }]));
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
app.on("before-quit", (e) => { if (quitting) return; quitting = true; if (core || fs.existsSync(saved())) { e.preventDefault(); halt().finally(() => app.quit()); } });
