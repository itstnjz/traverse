const { app, BrowserWindow, ipcMain, net, clipboard, shell, session, Tray, Menu, nativeTheme, nativeImage, Notification, screen } = require("electron");
const { spawn } = require("node:child_process"), fs = require("node:fs"), path = require("node:path"), N = require("node:net"), proxy = require("./sysproxy.cjs"), names = require("./names.cjs");
const bin = process.env.TRAVERSE_BIN || (app.isPackaged ? path.join(process.resourcesPath, "bin") : path.join(__dirname, "../bin/dev"));
// The app was called Traverse until 2.17, and its files until 2.19. Settings stay in the folder they are already in.
const former = path.join(app.getPath("appData"), "Traverse"); app.setPath("userData", app.commandLine.getSwitchValue("user-data-dir") || (fs.existsSync(former) ? former : path.join(app.getPath("appData"), "AcclineVPN"))); app.setName("AcclineVPN");
const rename = require("./rename.cjs")({ app, fs, path, spawn }); if (rename.move()) app.exit(0); // it opens again under the new name
let win, tray, look, core = null, since = 0, ports = [0, 0, 0], quitting = false, whole = false, watch = 0;
const file = (n) => path.join(app.getPath("userData"), n), saved = () => file("proxy.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), SLOW = app.isPackaged ? 0 : +process.env.TRAVERSE_SLOW || 0; // tests: changing the system proxy takes time on real computers
// Without a graphics driver, as on many Linux computers and virtual machines, the planet is drawn by the processor. The app shows only its own files.
if (process.platform === "linux") app.commandLine.appendSwitch("enable-unsafe-swiftshader");
app.commandLine.appendSwitch("disable-features", "IntensiveWakeUpThrottling"); // connecting from the tray must work while the window is hidden
// The uninstaller asks the app itself to take away what it added to the computer. No window opens for that.
const cleaning = process.argv.includes("--cleanup");
// Opened while an update is being put in place (apply/main.go): it opens the app itself when it is done.
if (process.platform === "win32" && app.isPackaged && !cleaning) try { const at = path.join(app.getPath("userData"), "update"), pid = +fs.readFileSync(path.join(at, "busy"), "utf8"); if (Date.now() - fs.statSync(path.join(at, "busy")).mtimeMs < 6e5 && pid && process.kill(pid, 0)) { fs.writeFileSync(path.join(at, "open"), "1"); app.exit(0); } } catch {}
if (!cleaning && !app.requestSingleInstanceLock()) app.quit();
app.on("second-instance", () => show());
const show = () => { card.quiet(); if (!win) return; win.show(); win.focus(); };

function open(hidden) {
  let t = {}; try { t = JSON.parse(fs.readFileSync(file("theme.json"), "utf8")); if (typeof t === "string") t = { m: t }; } catch {}
  nativeTheme.themeSource = ["light", "dark"].includes(t.m) ? t.m : "system";
  win = new BrowserWindow({ show: !hidden, width: 384, height: 724, useContentSize: true, resizable: false, maximizable: false, fullscreenable: false, backgroundColor: t.page || (nativeTheme.shouldUseDarkColors ? "#0c0d10" : "#f3f5f8"), autoHideMenuBar: true, title: "AcclineVPN", icon: look.window(), webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: true } });
  win.loadFile(path.join(__dirname, "../www/index.html"));
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" })); win.webContents.on("before-input-event", (e, k) => (k.control || k.meta) && ["+", "-", "=", "0"].includes(k.key) && e.preventDefault()); win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.on("close", (e) => { if (!quitting && (core || native.active())) { e.preventDefault(); win.hide(); card.bye(tray?.getBounds()); } }); win.on("show", () => card.quiet()); win.on("closed", () => (win = null));
}
const freePort = () => new Promise((ok, no) => { const s = N.createServer(); s.once("error", no); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
const isFree = (p) => new Promise((ok) => { const s = N.createServer(); s.once("error", () => ok(false)); s.listen(p, "127.0.0.1", () => s.close(() => ok(true))); });
async function vars() { const r = await fetch(`http://127.0.0.1:${ports[1]}/debug/vars`, { signal: AbortSignal.timeout(1500) }); return r.json(); }

// Starting and stopping take turns: an attempt that a newer one has replaced gives up, and never touches what came after it.
let turn = 0, line = Promise.resolve();
const inTurn = (f) => { const n = ++turn, r = line.then(() => { if (n !== turn) throw new Error("replaced"); return f(() => n !== turn); }); line = r.catch(() => {}); return r; };
const stop = () => { const r = line.then(halt); ++turn; line = r.catch(() => {}); return r; };

let setTo = 0; // the port that the system's proxy setting names
let beside = null; // the small program for TUIC, AnyTLS and Mieru
const endSide = () => { const s = beside; beside = null; if (s && s.exitCode === null) s.kill(); fs.rmSync(file("side.json"), { force: true }); };
/** Starts it and waits until its doors are open. If it ends by itself later, the connection counts as lost. */
async function startSide(list) {
  endSide(); if (!list?.length) return;
  fs.writeFileSync(file("side.json"), JSON.stringify(list), { mode: 0o600 }); let said = "";
  const s = (beside = spawn(path.join(bin, "acclinevpn-side" + (process.platform === "win32" ? ".exe" : "")), [file("side.json")], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] }));
  s.stdin.on("error", () => {}); s.stderr.on("data", (d) => (said = (said + d).slice(-600)));
  await new Promise((ok, no) => { const t = setTimeout(() => no(new Error("The program for this protocol did not start")), 6000); s.once("error", (e) => { clearTimeout(t); no(e); }); s.stdout.once("data", () => { clearTimeout(t); ok(); }); s.once("exit", () => { clearTimeout(t); no(new Error(said.trim().split("\n").pop() || "The program for this protocol stopped")); if (beside === s) { beside = null; core?.kill?.(); } }); });
}
/** Ends what is running. "soft" when another connection follows at once: the system's proxy setting may then stay as it is. */
async function halt(soft) {
  const c = core; core = null; clearInterval(watch);
  if (whole) { whole = false; await helper.call("stop").catch(() => {}); }
  endSide();
  if (soft !== true) { setTo = 0; await proxy.restore(saved()).catch(() => {}); } if (SLOW) await sleep(SLOW);
  if (c && c.exitCode === null) { c.kill(); await Promise.race([new Promise((r) => c.once("exit", r)), sleep(2500)]); }
  fs.rmSync(file("run.json"), { force: true });
}
/** The whole computer: Xray runs in the helper. A new configuration replaces the old one without lifting the kill switch. */
async function startWhole(cfg, side, o, old) {
  scoutEnd(); if (core && !whole) await halt();
  { const t = Date.now(), at = await names.pin(cfg, side); if (at.size) tell("names", [...at].join(" "), Date.now() - t); if (old()) throw new Error("replaced"); }
  if (!(await helper.ready())) { win?.webContents.send("t:native", "helper"); const t = Date.now(); await helper.install(); tell("helper installed", Date.now() - t); } if (old()) throw new Error("replaced");
  clearInterval(watch); whole = true; const me = (core = { whole: true }); if (!process.env.TRAVERSE_NO_PROXY) await proxy.clear(saved()).catch(() => {});
  // The helper answers a while after Xray is up, so Xray itself is asked meanwhile.
  let no = null; const job = helper.call("start", { config: cfg, side, kill: !!o.kill, dns: o.dnsIp }).catch((e) => { no = e; }); me.job = job;
  for (const end = Date.now() + 22000; ; ) { if (core !== me || old()) { await job; throw new Error("stopped"); } if (no) throw no; try { await vars(); break; } catch { await sleep(50); } if (Date.now() > end) throw new Error((await helper.call("status")).error || "Xray did not start"); }
  // Windows and macOS refuse to look up .onion names, but browsers pass them on to a proxy without looking.
  const onion = !!cfg.fakedns && o.sysProxy !== false && !process.env.TRAVERSE_NO_PROXY; if (onion) await proxy.set(ports[0], saved()).catch(() => {}); if (core !== me) { if (onion && !core) await proxy.restore(saved()).catch(() => {}); throw new Error("stopped"); }
  since = Date.now(); tell("whole started");
  watch = setInterval(async () => { const s = await helper.call("status").catch(() => null); if (core === me && s && !s.running) { clearInterval(watch); core = null; whole = s.blocked; if (onion) proxy.restore(saved()).catch(() => {}); win?.webContents.send("t:state", { running: false, error: "core" }); } }, 2000);
}
async function start(cfg, title, o, old) {
  const at = (t) => cfg.inbounds.find((i) => i.tag === t)?.port || 0; ports = [at("local"), +cfg.metrics.listen.split(":")[1], at("race")];
  const side = cfg.side || []; delete cfg.side; if (o.whole) return startWhole(cfg, side, o, old);
  scoutEnd(); const byP = o.sysProxy !== false && !process.env.TRAVERSE_NO_PROXY; await halt(byP && setTo === ports[0]); if (old()) { if (setTo) await halt(); throw new Error("replaced"); }
  await startSide(side).catch((e) => console.error(e.message)); if (old()) { if (setTo) await halt(); endSide(); throw new Error("replaced"); }
  fs.writeFileSync(file("run.json"), JSON.stringify(cfg), { mode: 0o600 });
  // Once the person has allowed AcclineVPN, macOS should not stop its own Xray as a separate download.
  allowTools();
  let out = "";
  const c = spawn(path.join(bin, process.platform === "win32" ? "xray.exe" : "xray"), ["run", "-c", file("run.json")], { windowsHide: true, env: { ...process.env, XRAY_LOCATION_ASSET: bin } });
  core = c; const log = (d) => (out = (out + d).slice(-4000)); c.stdout.on("data", log); c.stderr.on("data", log);
  let dead = false; c.once("error", (e) => { dead = true; log(e.message); });
  c.once("exit", async () => { dead = true; if (core === c) { core = null; setTo = 0; await proxy.restore(saved()).catch(() => {}); win?.webContents.send("t:state", { running: false, error: "core" }); } });
  // The system's setting takes a moment to change, so that is done while Xray starts.
  byProxy = o.sysProxy !== false; const set = byP && setTo !== ports[0] ? proxy.set((setTo = ports[0]), saved()).catch((e) => e) : null, bad = async () => { await set; await halt(); };
  for (let i = 0; i < 180; i++) { if (old()) { await bad(); throw new Error("replaced"); } if (dead) { await bad(); throw new Error(out.trim().split("\n").pop() || "Xray did not start"); } try { await vars(); break; } catch { await sleep(40); } if (i === 179) { await bad(); throw new Error("Xray did not start"); } }
  const wrong = await set; if (core !== c) { if (!core && set) await proxy.restore(saved()).catch(() => {}); throw new Error("stopped"); } if (wrong) throw wrong;
  since = Date.now();
}
let allowed = process.platform !== "darwin"; const allowTools = () => { if (!allowed) try { allowed = true; require("node:child_process").execFileSync("/usr/bin/xattr", ["-dr", "com.apple.quarantine", bin], { stdio: "ignore" }); } catch {} };
/* The scout: a second Xray that only looks for the ways that answer. Nothing goes through it and nothing on this computer is
   changed for it, so the real connection has to be started only once, with the ways that are known to work. */
let scouting = null;
function scoutEnd() { const s = scouting; scouting = null; if (s) for (const k of s.kids) if (k.exitCode === null) k.kill(); }
async function scout(cfg) {
  scoutEnd(); allowTools(); const n = file("scout.json"), m = file("scout-side.json"), side = cfg.side || [], me = (scouting = { port: +cfg.metrics.listen.split(":")[1], kids: [] }); delete cfg.side;
  const go = (exe, args) => { const k = spawn(path.join(bin, exe + (process.platform === "win32" ? ".exe" : "")), args, { windowsHide: true, env: { ...process.env, XRAY_LOCATION_ASSET: bin }, stdio: ["pipe", "ignore", "ignore"] }); k.on("error", () => { me.dead = true; }); k.stdin.on("error", () => {}); k.once("exit", () => { me.dead = true; }); me.kids.push(k); };
  if (side.length) { fs.writeFileSync(m, JSON.stringify(side), { mode: 0o600 }); go("acclinevpn-side", [m]); me.dead = false; }
  fs.writeFileSync(n, JSON.stringify(cfg), { mode: 0o600 }); go("xray", ["run", "-c", n]);
  try { for (let i = 0; i < 150; i++) { if (scouting !== me) throw new Error("replaced"); if (me.kids.at(-1).exitCode !== null) throw new Error("The search could not start"); try { await seen(me); return; } catch { await sleep(40); } } throw new Error("The search could not start"); } catch (e) { if (scouting === me) scoutEnd(); throw e; } finally { for (const f of [n, m]) fs.rmSync(f, { force: true }); }
}
const seen = async (s) => (await fetch(`http://127.0.0.1:${s.port}/debug/vars`, { signal: AbortSignal.timeout(1500) })).json();
const probe = ({ host, port, udp, quick }) => new Promise((ok) => { if (udp) return ok(0); const t = process.hrtime.bigint(), s = N.connect({ host, port }); s.setTimeout(quick ? 1400 : 2500); const end = (v) => { s.destroy(); ok(v); }; s.once("connect", () => end(Math.max(1, Number((process.hrtime.bigint() - t) / 1000000n)))); s.once("timeout", () => end(-1)); s.once("error", () => end(-1)); });

/** Whether this computer's own programs get through, by the same path that a browser takes. Xray's own check cannot see that. */
let byProxy = false; const tell = (...a) => process.env.TRAVERSE_SAY && console.log(...a);
const taken = async () => { try { return (await vars()).stats?.inbound?.tun?.uplink ?? -1; } catch { return -1; } }; // bytes that came in through the VPN's network card
async function reaches() {
  const me = core; if (!me || !["win32", "darwin", "linux"].includes(process.platform) || process.env.TRAVERSE_NO_PROXY || (!whole && !byProxy)) return true;
  await me.job; // before that the VPN's network card may not carry anything yet, and the check would go around it
  const { session } = require("electron"), s = session.fromPartition("reach"), at = Date.now() + 15000; await s.setProxy({ mode: whole ? "direct" : "system" });
  let calm = !whole || process.platform !== "win32"; // Windows tells its programs about the new network a moment later, and a page that is opened before that is cut off
  for (let i = 0; core === me && Date.now() < at; i++) {
    await s.forceReloadProxyConfig().catch(() => {}); await s.closeAllConnections().catch(() => {}); const t = Date.now();
    const was = whole ? await taken() : -1, used = whole || (await s.resolveProxy("https://www.google.com/")).includes(":" + ports[0]);
    if (used && (await Promise.any(["https://www.gstatic.com/generate_204", "https://cp.cloudflare.com/generate_204"].map((u) => s.fetch(u, { cache: "no-store", signal: AbortSignal.timeout(6000) }))).catch((e) => ((calm = !whole || process.platform !== "win32"), tell("reach", (e.errors || [e]).map((x) => x.message).join(" | ")), null)))) {
      // An answer alone says little: where the website is not blocked, it also comes when everything goes around the VPN.
      if (was >= 0 && (await taken()) <= was) { tell("reach: went around the VPN"); calm = !whole || process.platform !== "win32"; await sleep(900); continue; }
      if (calm) return tell("reach yes", Date.now() - t), true; calm = true; await sleep(500); continue; }
    await sleep(Math.max(0, 900 - (Date.now() - t)));
  }
  return core !== me;
}

// Linux has no login items in Electron: a file in the autostart folder does it.
const autostart = (on) => {
  const f = path.join(process.env.XDG_CONFIG_HOME || path.join(app.getPath("home"), ".config"), "autostart/acclinevpn.desktop");
  if (on === undefined) return fs.existsSync(f);
  if (on) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `[Desktop Entry]\nType=Application\nName=AcclineVPN\nExec="${process.execPath}" --hidden\nIcon=acclinevpn\nTerminal=false\n`); } else fs.rmSync(f, { force: true });
  return !!on;
};
const api = {
  reaches, scout: async (cfg) => { if (whole) await stop(); return scout(cfg); }, scoutEnd, scoutVars: () => (scouting ? seen(scouting) : null),
  async fetchText(url, { vpn = false, pin = "" } = {}) {
    if (!/^https?:\/\//.test(url)) throw new Error("address"); if (vpn && !core) throw new Error("off");
    const o = { headers: { "User-Agent": `Traverse/${app.getVersion().startsWith("2.") ? app.getVersion() : "2.0"} (${{ win32: "win", darwin: "mac" }[process.platform] || "linux"}) v2ray` } }; let r;
    if (vpn || pin) r = await side(url, vpn, 20000, o, /^[\da-f]{64}$/.test(pin) ? pin : ""); else r = await net.fetch(url, { ...o, signal: AbortSignal.timeout(20000) });
    return { status: r.status, body: (await r.text()).slice(0, 8 << 20), headers: Object.fromEntries(r.headers) };
  },
  // While the whole computer is covered, only the helper can still see the real network.
  ping: async (l) => (whole && (await helper.call("ping", l).catch(() => null))) || Promise.all(l.slice(0, 500).map(probe)),
  // A chosen port that another program holds would stop every connection, so a free one is used then.
  ports: async (fixed) => [fixed > 1023 && fixed < 65536 ? ((core && ports[0] === fixed) || (await isFree(fixed)) ? fixed : await freePort()) : core && !whole && setTo && setTo === ports[0] ? setTo : await freePort(), await freePort(), await freePort(), ...(await Promise.all([...Array(8)].map(() => freePort())))], trips: (pass, users, host) => (/^[a-z0-9.-]+\.amazonaws\.com$/.test(host) ? race.trips(ports[2], pass, users, host) : []), race: (pass, users) => race(ports[2], pass, users), apps: () => require("./apps.cjs")(),
  /** Deletes the app with everything that it added to this computer. */
  async wipe() {
    if (!app.isPackaged) { globalThis.wiped = true; return; }
    if (process.platform === "win32") { const u = path.join(path.dirname(process.execPath), "Uninstall AcclineVPN.exe"); if (!fs.existsSync(u)) return void shell.openExternal("ms-settings:appsfeatures"); await halt(); spawn(u, ["/S"], { detached: true, stdio: "ignore" }).unref(); quitting = true; return app.quit(); }
    if (process.platform === "linux") {
      await halt(); autostart(false);
      // One password for both: the helper goes, then the package.
      await helper.remove(process.execPath.startsWith("/opt/") ? "apt-get remove -y acclinevpn || dpkg -r acclinevpn" : "");
      spawn("/bin/sh", ["-c", 'sleep 2; rm -rf "$1"', "sh", app.getPath("userData")], { detached: true, stdio: "ignore" }).unref(); quitting = true; return app.exit(0);
    }
    const at = process.execPath.replace(/\/Contents\/MacOS\/[^/]+$/, ""); if (process.platform !== "darwin" || !at.endsWith(".app")) return;
    await halt(); const left = await native.clean().catch(() => false); if (helper.installed()) await helper.remove(); app.setLoginItemSettings({ openAtLogin: false }); await shell.trashItem(at); // refused: nothing else is deleted
    if (left) spawn("/usr/bin/open", ["x-apple.systempreferences:com.apple.Profiles-Settings.extension"], { detached: true, stdio: "ignore" }).unref(); // the profile is removed there, with its minus button
    spawn("/bin/sh", ["-c", 'sleep 2; rm -rf "$1" "$HOME/Library/Caches/ac.accountor.traverse" "$HOME/Library/Saved Application State/ac.accountor.traverse.savedState"; defaults delete ac.accountor.traverse', "sh", app.getPath("userData")], { detached: true, stdio: "ignore" }).unref(); quitting = true; app.exit(0);
  },
  login(on) { if (process.platform === "linux") return autostart(on); if (on === undefined) return app.getLoginItemSettings().openAtLogin; app.setLoginItemSettings({ openAtLogin: !!on, args: ["--hidden"] }); return !!on; },
  helperInstalled: () => helper.installed(), helperRemove: async () => { await halt(); await helper.remove(); },
  start: (cfg, title, o = {}) => inTurn((old) => start(cfg, title, o, old)), stop: () => { scoutEnd(); return stop(); }, status: async () => ({ running: !!core, since, native: core ? null : await native.ikev2Found().catch(() => null) }), metrics: () => (native.active() ? native.traffic() : vars()), clipboard: () => clipboard.readText(), clipImage: () => { const i = clipboard.readImage(); return i.isEmpty() ? "" : i.toDataURL(); },
  // Any connection to a network at all, VPNs left out. Whether the internet works behind it is another question.
  online: () => Object.entries(require("node:os").networkInterfaces()).some(([n, l]) => !/^(utun|tun|tap|ipsec|ppp|wintun|xray|AcclineVPN|Traverse|vEthernet|docker|br-|veth|virbr|awdl|llw|bridge)/i.test(n) && l.some((a) => !a.internal && a.family === "IPv4" && !a.address.startsWith("169.254."))),
  camera: async () => (process.platform === "darwin" ? require("electron").systemPreferences.askForMediaAccess("camera") : true),
  async testRoute(on) { await session.defaultSession.setProxy(on && core ? { proxyRules: "http://127.0.0.1:" + ports[0] } : { mode: "direct" }); await session.defaultSession.closeAllConnections(); },
  theme(dark, mode, page) { const m = { auto: "system", light: "light", dark: "dark" }[mode]; if (!m || !/^#[\da-f]{6}$/i.test(page)) return; nativeTheme.themeSource = m; fs.writeFileSync(file("theme.json"), JSON.stringify({ m, page })); win?.setBackgroundColor(page); },
  openUrl(u) { if (/^https:\/\//.test(u)) shell.openExternal(u); },
};
/** Requests outside the window's own session: straight out, or through the VPN while it is on. */
const side = async (url, vpn, ms, o, pin = "", lane = "") => {
  const s = session.fromPartition((vpn ? "side-vpn" : "side") + pin + lane); // the answer about a certificate is remembered per session, so each pin has its own
  if (pin) s.setCertificateVerifyProc((q, done) => { let h = ""; try { h = require("node:crypto").createHash("sha256").update(Buffer.from(q.certificate.data.replace(/-----[^-]+-----|\s/g, ""), "base64")).digest("hex"); } catch {} done(h === pin || q.errorCode === 0 ? 0 : -2); });
  await s.setProxy(vpn && ports[0] ? { proxyRules: "http://127.0.0.1:" + ports[0] } : { mode: "direct" });
  return s.fetch(url, { cache: "no-store", credentials: "omit", ...o, ...(ms ? { signal: AbortSignal.timeout(ms) } : {}) });
};
let told = "", fa = null; // whether the app is shown in Persian
const update = require("./update.cjs")({ dir: app.getPath("userData"), version: app.getVersion(), exe: process.execPath, get: (u, vpn, ms, o, lane) => side(u, vpn, ms, o, "", lane === undefined ? "" : "-" + lane), vpnOn: () => !!core, key: process.env.TRAVERSE_UPDATE_KEY && !app.isPackaged ? process.env.TRAVERSE_UPDATE_KEY : undefined, persian: () => fa ?? app.getLocale().startsWith("fa"), say: (s) => {
  win?.webContents.send("t:update", s);
  if ((s.state === "ready" || (s.state === "found" && !s.auto)) && told !== s.version && !win?.isFocused() && Notification.isSupported()) { told = s.version; const n = new Notification({ title: "AcclineVPN " + s.version, body: update_text[s.state][app.getLocale().startsWith("fa") ? 1 : 0] }); n.on("click", () => (win ? show() : open())); n.show(); }
} });
const update_text = { ready: ["The update is ready. Click to install.", "به‌روزرسانی آماده است. برای نصب کلیک کنید."], found: ["A new version is available. Click to update.", "نسخهٔ جدید آماده است. برای به‌روزرسانی کلیک کنید."] };
const geo = require("./geo.cjs")(app.getPath("userData")); let updating = false;
Object.assign(api, {
  updateCheck: (src, auto) => update.check(src, auto), updateInstall: async () => { if (await update.install(true)) { updating = true; app.quit(); } },
  geoOpen: (p) => { if (![p.lat, p.lon].every(Number.isFinite) || Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180) throw new Error("place"); geo.open({ lat: p.lat, lon: p.lon }, core && !whole ? "http://127.0.0.1:" + ports[0] : "", "https://www.openstreetmap.org/#map=11/" + p.lat + "/" + p.lon); }, geoFound: () => geo.found(),
  // Sessions of its own, emptied first: a connection from before the VPN would tell the old address.
  myIp: async (vpn) => {
    await session.fromPartition((vpn ? "side-vpn" : "side") + "-ip").closeAllConnections().catch(() => {});
    for (const u of ["https://www.cloudflare.com/cdn-cgi/trace", "https://1.1.1.1/cdn-cgi/trace", "https://checkip.amazonaws.com/"]) try { const r = await side(u, !!vpn, 7000, undefined, "", "-ip"), x = r.status === 200 ? (await r.text()).slice(0, 4000) : ""; if (/^ip=/m.test(x)) return x; if (/^[\d.]{7,15}\s*$/.test(x)) return "ip=" + x.trim(); } catch {} throw new Error("no answer");
  },
});
const card = require("./tray.cjs")({ BrowserWindow, screen, path, act: (a) => {
  if (a === "quit") return app.quit(); if (!win) open(a === "toggle"); if (a !== "toggle") show();
  const go = () => win?.webContents.send("t:act", a); win.webContents.isLoading() ? win.webContents.once("did-finish-load", () => setTimeout(go, 600)) : go();
} });
// One note about an interrupted connection at a time; without words it goes away again.
let note = null; api.alert = (a) => { note?.close(); note = null; if (!app.isPackaged && a) globalThis.traverseAlert = a; if (!a?.title || !Notification.isSupported()) return; const n = (note = new Notification({ title: String(a.title).slice(0, 120), body: String(a.body || "").slice(0, 300) })); n.on("click", () => (win ? show() : open())); n.show(); };
Object.assign(api, { icon: (x) => look.set(x), trayMetrics: () => (card.shown() ? api.metrics() : null), card: (c) => { if (c) fa = /[\u0600-\u06ff]/.test(JSON.stringify(c)); return card.set(c); }, trayReady: () => card.ready(), trayDo: (a) => card.act(a) });
const helper = require("./helper.cjs")(app.getPath("userData"), bin), race = require("./race.cjs");
const native = require("./native.cjs")(app.getPath("userData"), bin, (m) => win?.webContents.send("t:native", m));
Object.assign(api, { ikev2Start: async (s, all) => { await stop(); return native.ikev2Start(s, all); }, ikev2Stop: () => native.ikev2Stop(), ikev2Install: (s, all) => native.ikev2Install(s, all), ikev2Status: () => native.ikev2Status(), openProfile: (n, t) => native.openProfile(n, t) });
for (const k in api) ipcMain.handle("t:" + k, async (e, ...a) => { if (!e.senderFrame?.url.startsWith("file:")) throw new Error("refused"); try { return await api[k](...a); } catch (x) { throw /^[A-Z]{4,12}$/.test(x.code || "") && !/^E[A-Z]+$/.test(x.code) ? new Error("[[" + x.code + "]]" + x.message) : x; } }); // only the text of an error crosses over, so its code goes in front

app.on("will-quit", scoutEnd);
app.whenReady().then(async () => {
  if (cleaning) {
    await Promise.race([(async () => { await proxy.restore(saved()).catch(() => {}); await native.clean().catch(() => {}); try { app.setLoginItemSettings({ openAtLogin: false }); } catch {} })(), sleep(200000)]); quitting = true; return app.exit(0);
  }
  if (process.platform === "win32") app.setAppUserModelId("ac.accountor.traverse"); rename.tidy();
  look = require("./icon.cjs")({ app, nativeImage, shell, fs, path, file, win: () => win, tray: () => tray });
  await proxy.restore(saved()).catch(() => {}); // after a crash the computer must not stay on a dead proxy
  fs.rmSync(file("run.json"), { force: true });
  if (helper.installed() && (await helper.ready(true))) await helper.call("stop").catch(() => {}); // nothing may stay blocked after a crash
  await session.defaultSession.setProxy({ mode: "direct" });
  open(process.argv.includes("--hidden") || app.getLoginItemSettings().wasOpenedAtLogin); app.on("activate", () => (win ? show() : open()));
  setInterval(() => update.sources().length && update.check().catch(() => {}), 6 * 3600e3);
  tray = new Tray(look.tray()); tray.setToolTip("AcclineVPN"); look.apply(); setTimeout(look.apply, 30000); // an installer may still be writing the shortcuts at first
  // The dot follows what the app shows. Without its window, or when the connection is gone, what really runs decides.
  const dot = () => { const c = card.state(), real = !!(core || native.active()), st = win && c ? (c.st === "connecting" ? "wait" : c.st === "on" && real ? "on" : "off") : real ? "on" : "off"; if (st === look.dot()) return; look.state(st); tray.setToolTip("AcclineVPN: " + { on: fa ? "وصل" : "Connected", wait: fa ? "در حال اتصال" : "Connecting", off: fa ? "قطع" : "Not connected" }[st]); };
  setInterval(dot, 500);
  const app_ = () => (win ? show() : open()), small = () => { if (!win) open(true); card.toggle(tray.getBounds()); };
  if (!app.isPackaged) globalThis.traverseTray = small, (globalThis.traverseLook = look);
  if (process.platform === "darwin") native.warm(); // lets the test open it
  if (process.platform === "darwin") { tray.on("click", small); tray.on("right-click", small); } // on a Mac a click opens it
  else if (process.platform === "win32") { tray.on("click", app_); tray.on("right-click", small); }
  else {
    // Linux trays show a menu and nothing else, so it carries what the small window has on the other computers.
    const act = (a) => () => { if (!win) open(true); const go = () => win?.webContents.send("t:act", a); win.webContents.isLoading() ? win.webContents.once("did-finish-load", () => setTimeout(go, 600)) : go(); };
    const menu = (on) => tray.setContextMenu(Menu.buildFromTemplate([{ label: on ? (fa ? "قطع اتصال" : "Disconnect") : fa ? "اتصال" : "Connect", click: act("toggle") }, { label: fa ? "باز کردن AcclineVPN" : "Open AcclineVPN", click: app_ }, { label: fa ? "تنظیمات" : "Settings", click: () => { app_(); act("settings")(); } }, { type: "separator" }, { label: fa ? "خروج" : "Quit", click: () => app.quit() }]));
    let shown = ""; menu(false); setInterval(() => { const on = !!(core || native.active()), k = on + " " + fa; if (k !== shown) { shown = k; menu(on); } }, 1000); tray.on("click", app_);
  }
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
app.on("before-quit", (e) => {
  if (quitting) return; quitting = true; ++turn; geo.close();
  const late = !updating && process.platform !== "linux" && update.ready(); // on Linux that would ask for a password while the app closes // a downloaded update is put in place when the app closes
  if (core || whole || late || native.active() || fs.existsSync(saved())) { e.preventDefault(); Promise.race([native.ikev2Stop(true), sleep(6000)]).catch(() => {}).then(halt).then(() => late && update.install(false)).catch(() => {}).finally(() => app.quit()); }
});
