// Updates the Windows and Mac apps from the person's own panel, or from GitHub. The list of files is signed; its public
// key is built into the app (update-key.pem), so neither the panel nor the network can offer anything else.
// Normally only the files that changed are downloaded (patch.cjs), a few MB; the complete installer is the way out.
const raw = (() => { try { return require("original-fs"); } catch { return require("node:fs"); } })(); // Electron's own fs shows app.asar as a folder
const fs = raw, path = require("node:path"), crypto = require("node:crypto"), { spawn, execFile } = require("node:child_process"), fetchFile = require("./fetch.cjs"), patch = require("./patch.cjs"), { hash } = fetchFile;
const compare = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
const run = (f, a) => new Promise((ok, no) => execFile(f, a, { timeout: 300000, windowsHide: true }, (e, o, s) => (e ? no(new Error(String(s || e.message).trim().split("\n").pop())) : ok(String(o)))));
const NAMES = { "win32-x64": "win", "darwin-arm64": "mac-arm64", "darwin-x64": "mac-x64" }, LS = "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";
const valid = (f) => f && /^\d+\.\d+\.\d+$/.test(f.version) && /^[\w.-]+$/.test(f.name) && /^[0-9a-f]{64}$/.test(f.sha256) && f.size > 0 && Array.isArray(f.parts) && f.parts.every((p) => /^[\w.-]+$/.test(p));

/** get(url, vpn, ms, options, lane) fetches directly, or through the VPN; say(state) tells the window. */
module.exports = ({ dir, version, exe, get, vpnOn, say, key, target = NAMES[process.platform + "-" + process.arch], fetching = {} }) => {
  const conf = path.join(dir, "update.json"), box = path.join(dir, "update"), mac = process.platform === "darwin", root = mac ? path.resolve(exe, "../../..") : path.dirname(exe);
  let pem = key; if (!pem) try { pem = require("node:fs").readFileSync(path.join(__dirname, "update-key.pem"), "utf8"); } catch {}
  let c = {}; try { c = JSON.parse(fs.readFileSync(conf, "utf8")); } catch {}
  let s = { state: "none", version: "", notes: "", p: 0, error: "", paused: false }, pick = null, small = null, work = null, gone = 0;
  const view = () => ({ ...s, auto: c.auto !== false, support: c.support || null }), set = (n) => { s = { ...s, error: "", paused: false, ...n }; say(view()); };
  const file = (f) => path.join(box, f.sha256.slice(0, 16) + "-" + f.name), here = (f) => !!f && fs.existsSync(file(f)) && fs.statSync(file(f)).size === f.size;
  const clean = (...keep) => { const names = keep.filter(Boolean).map((f) => path.basename(file(f))); try { for (const f of fs.readdirSync(box)) if (!names.some((k) => f === k || f === k + ".part" || f === k + ".map")) fs.rmSync(path.join(box, f), { recursive: true, force: true }); } catch {} };
  async function check(sources, auto) {
    if (sources) c.sources = sources.filter((u) => /^https?:\/\//.test(u)); if (auto !== undefined) c.auto = !!auto;
    fs.writeFileSync(conf, JSON.stringify(c));
    if ((work && !s.paused) || s.state === "installing") return view();
    if (!pem || !target) return view();
    let best = version, got = null, less = null, notes = "", answered = false, home = "";
    for (const vpn of vpnOn() ? [false, true] : [false]) { if (answered) break; for (const u of c.sources || []) try {
      const r = await get(u + "latest.json", vpn, 15000); if (r.status !== 200) continue;
      const m = JSON.parse(await r.text()); if (!crypto.verify("sha256", Buffer.from(m.data, "utf8"), pem, Buffer.from(m.sig, "base64"))) continue;
      answered = true; const d = JSON.parse(m.data); if (Array.isArray(d.support?.links) && (d.support.at || 0) > (c.support?.at || 0)) { c.support = d.support; fs.writeFileSync(conf, JSON.stringify(c)); } const f = d.files[target], p = d.files[target + "-patch"];
      if (valid(f) && compare(f.version, best) > 0) { best = f.version; got = f; home = u; less = valid(p) && p.version === best && p.size < f.size * 0.6 ? p : null; notes = d.notes || ""; }
    } catch {} }
    if (work && (!answered || got?.sha256 === pick?.sha256)) return view();
    if (!answered) { if (["none", "error"].includes(s.state)) set({ state: "error", error: "The update server did not answer. Try again later." }); return view(); }
    if (!got) { pick = small = null; clean(); set({ state: "none", version: "" }); return view(); }
    if (pick?.sha256 !== got.sha256) { pick = got; small = less; } if (home) c.sources = [home, ...c.sources.filter((u) => u !== home)]; // the first is asked again when the pieces do not fit together
    clean(pick, small); const have = here(pick) || (here(small) && fits());
    set({ state: have ? "ready" : "found", version: best, notes }); if (!have && c.auto !== false) download(); // carries on by itself
    return view();
  }
  /** Whether the installed app has everything that the small download leaves out. */
  const fits = () => { try { return !patch.missing(patch.read(file(small)), root); } catch { return false; } };
  const download = () => (work ||= load().finally(() => (work = null)));
  async function load() {
    if (s.state === "ready") return true; if (!pick) return false; const want = pick;
    fs.mkdirSync(box, { recursive: true }); set({ state: "loading", p: 0 });
    const one = (f) => fetchFile({ f, to: file(f), get, sources: () => (vpnOn() ? [false, true] : [false]).flatMap((vpn) => (c.sources || []).map((u) => ({ u, vpn }))), say: (x) => s.state === "loading" && (x.p !== s.p || x.paused !== s.paused) && set(x), stop: () => pick !== want, ...fetching });
    try {
      if (small) try { await one(small); if (fits()) { gone = 0; set({ state: "ready", p: 100 }); return true; } small = null; set({ state: "loading", p: 0 }); } catch (e) { if (e.message === "stopped") throw e; small = null; }
      await one(want); gone = 0; set({ state: "ready", p: 100 }); return true;
    } catch (e) {
      if (e.message === "stopped") { setTimeout(download, 0); return false; }
      set({ state: "error", error: "The update could not be downloaded. Try again." }); if (e.code === "GONE" && !gone++) setTimeout(() => check().catch(() => {}), 1500); return false; // a newer release has taken its place
    }
  }
  /** Starts the installation. It waits until this app has closed, and with "again" it opens the new version. */
  async function install(again) {
    if (!(await download()) || s.state !== "ready") return false;
    const f = here(small) ? small : pick; if ((await hash(file(f))) !== f.sha256) { fs.rmSync(file(f), { force: true }); set({ state: "found" }); throw new Error("The update could not be downloaded. Try again."); }
    set({ state: "installing" });
    try {
      const x = f === small ? patch.read(file(f)) : null;
      if (mac) await onMac(x, file(f), again); else if (x) await onWindows(x, again); else spawn(file(f), ["--updated", "/S", ...(again ? ["--force-run"] : [])], { detached: true, stdio: "ignore" }).unref();
      return true;
    } catch (e) { console.error("update:", e.message); if (f === small) { small = null; fs.rmSync(file(f), { force: true }); set({ state: "found" }); return install(again); } set({ state: "ready" }); throw e; } // then the complete one
  }
  /** Puts the changed files over the installed ones. If one of them stays locked, all go back to what they were. */
  async function onWindows(x, again) {
    const at = path.join(box, "new"), back = path.join(box, "back"), bat = path.join(box, "apply.cmd"); for (const d of [at, back]) fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(at, { recursive: true }); fs.mkdirSync(back);
    patch.stage(x, root, at); const walk = (d) => { for (const e of fs.readdirSync(path.join(at, d), { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (fs.existsSync(path.join(root, p))) { fs.mkdirSync(path.dirname(path.join(back, p)), { recursive: true }); fs.copyFileSync(path.join(root, p), path.join(back, p)); } } }; walk("");
    const reg = await run("reg", ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall", "/s", "/d", "/f", root]).catch(() => ""), k = (reg.match(/^HKEY_CURRENT_USER\\.*Uninstall\\[^\r\n]+/m) || [""])[0].trim();
    fs.writeFileSync(bat, ["@echo off", ":wait", 'tasklist /NH /FI "PID eq %~1" 2>nul | find " %~1 " >nul && (ping -n 1 -w 250 192.0.2.1 >nul & goto wait)', 'robocopy "%~2" "%~4" /E /IS /IT /R:20 /W:1 >nul', 'if errorlevel 8 (robocopy "%~3" "%~4" /E /IS /IT /R:20 /W:1 >nul) else if not "%~5"=="" (reg add "%~5" /v DisplayVersion /d "%~6" /f >nul & reg add "%~5" /v DisplayName /d "AcclineVPN %~6" /f >nul)', 'rmdir /s /q "%~2" "%~3"', 'if "%~7"=="1" start "" "%~8"', ""].join("\r\n"));
    const q = (v) => `"${v}"`; spawn("cmd.exe", ["/d", "/s", "/c", `"${[bat, process.pid, at, back, root, k, x.version, again ? 1 : 0, exe].map(q).join(" ")}"`], { detached: true, stdio: "ignore", windowsHide: true, windowsVerbatimArguments: true, cwd: dir }).unref();
  }
  /** Puts the new app next to the old one, and lets a small script swap them once this one has closed. */
  async function onMac(x, dmg, again) {
    const app = root, home = path.dirname(app), fresh = path.join(home, ".AcclineVPN-new.app"), at = path.join(box, "disk");
    if (!app.endsWith(".app") || app.includes("/AppTranslocation/") || app.startsWith("/Volumes/")) throw new Error("Move AcclineVPN to the Applications folder first, then open it from there.");
    try { fs.accessSync(home, fs.constants.W_OK); } catch { throw new Error("AcclineVPN may not change its folder. Download the new version from your subscription page."); }
    fs.rmSync(fresh, { recursive: true, force: true });
    if (x) patch.build(x, app, fresh);
    else {
      fs.mkdirSync(at, { recursive: true }); await run("/usr/bin/hdiutil", ["attach", dmg, "-nobrowse", "-readonly", "-noautoopen", "-mountpoint", at]);
      try { await run("/usr/bin/ditto", [["AcclineVPN.app", "Traverse.app"].map((n) => path.join(at, n)).find((p) => fs.existsSync(p)) || at, fresh]); } finally { await run("/usr/bin/hdiutil", ["detach", at, "-force"]).catch(() => {}); }
    }
    await run("/usr/bin/codesign", ["--verify", "--deep", fresh]);
    // The Dock and the Finder remember an app's picture until they are told to look again.
    const sh = `while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; rm -rf "$2.old"; mv "$2" "$2.old" && if mv "$3" "$2"; then rm -rf "$2.old"; else mv "$2.old" "$2"; fi; touch "$2"; "${LS}" -f "$2"; [ "$4" = 1 ] && /usr/bin/open "$2"`;
    spawn("/bin/sh", ["-c", sh, "sh", String(process.pid), app, fresh, again ? "1" : "0"], { detached: true, stdio: "ignore" }).unref();
  }
  return { check, install, view, download, ready: () => s.state === "ready" && c.auto !== false, sources: () => c.sources || [], compare };
};
