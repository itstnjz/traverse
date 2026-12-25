// Updates the Windows and Mac apps from the person's own panel, or from GitHub. The list of files is signed; its public
// key is built into the app (update-key.pem), so neither the panel nor the network can offer anything else.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto"), { spawn, execFile } = require("node:child_process");
const compare = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
const run = (f, a) => new Promise((ok, no) => execFile(f, a, { timeout: 300000 }, (e, o, s) => (e ? no(new Error(String(s || e.message).trim().split("\n").pop())) : ok(String(o)))));
const GITHUB = "https://raw.githubusercontent.com/", NAMES = { "win32-x64": "win", "darwin-arm64": "mac-arm64", "darwin-x64": "mac-x64" };

/** get(url, vpn) fetches directly, or through the VPN; say(state) tells the window. */
module.exports = ({ dir, version, exe, get, vpnOn, say, key, target = NAMES[process.platform + "-" + process.arch] }) => {
  const conf = path.join(dir, "update.json"), box = path.join(dir, "update");
  let pem = key; if (!pem) try { pem = fs.readFileSync(path.join(__dirname, "update-key.pem"), "utf8"); } catch {}
  let c = {}; try { c = JSON.parse(fs.readFileSync(conf, "utf8")); } catch {}
  let s = { state: "none", version: "", notes: "", p: 0, error: "" }, pick = null, from = "", work = null;
  const view = () => ({ ...s, auto: c.auto !== false }), set = (n) => { s = { ...s, error: "", ...n }; say(view()); };
  const file = () => path.join(box, pick.sha256.slice(0, 16) + "-" + pick.name);
  const clean = (keep) => { try { for (const f of fs.readdirSync(box)) if (f !== keep) fs.rmSync(path.join(box, f), { recursive: true, force: true }); } catch {} };
  const hash = (f) => new Promise((ok, no) => { const h = crypto.createHash("sha256"); fs.createReadStream(f).on("data", (d) => h.update(d)).on("end", () => ok(h.digest("hex"))).on("error", no); });
  async function check(sources, auto) {
    if (sources) c.sources = sources.filter((u) => /^https?:\/\//.test(u)); if (auto !== undefined) c.auto = !!auto;
    fs.writeFileSync(conf, JSON.stringify(c));
    if (work || s.state === "installing") return view();
    if (!pem || !target) return view();
    let best = version, got = null, at = "", notes = "", answered = false;
    for (const vpn of vpnOn() ? [false, true] : [false]) { if (answered) break; for (const u of c.sources || []) try {
      const r = await get(u + "latest.json", vpn, 15000); if (r.status !== 200) continue;
      const m = JSON.parse(await r.text()); if (!crypto.verify("sha256", Buffer.from(m.data, "utf8"), pem, Buffer.from(m.sig, "base64"))) continue;
      answered = true; const d = JSON.parse(m.data), f = d.files[target];
      if (f && /^\d+\.\d+\.\d+$/.test(f.version) && /^[\w.-]+$/.test(f.name) && /^[0-9a-f]{64}$/.test(f.sha256) && compare(f.version, best) > 0) { best = f.version; got = f; at = u; notes = d.notes || ""; }
    } catch {} }
    if (!answered) { if (["none", "error"].includes(s.state)) set({ state: "error", error: "The update server did not answer. Try again later." }); return view(); }
    if (!got) { pick = null; clean(); set({ state: "none", version: "" }); return view(); }
    pick = got; from = at; clean(path.basename(file()));
    const have = fs.existsSync(file()) && fs.statSync(file()).size === pick.size;
    set({ state: have ? "ready" : "found", version: best, notes }); if (!have && c.auto !== false) download(); // carries on by itself
    return view();
  }
  const download = () => (work ||= load().finally(() => (work = null)));
  async function load() {
    if (s.state === "ready") return true; if (!pick) return false;
    fs.mkdirSync(box, { recursive: true }); set({ state: "loading", p: 0 }); const part = file() + ".part";
    for (const vpn of vpnOn() ? [false, true] : [false]) for (const u of new Set([from, ...c.sources])) {
      const o = fs.createWriteStream(part), h = crypto.createHash("sha256"); let n = 0;
      try {
        for (const name of u.startsWith(GITHUB) ? pick.parts : [pick.name]) {
          const r = await get(u + name, vpn, 0); if (r.status !== 200) throw new Error("status " + r.status);
          const rd = r.body.getReader();
          for (;;) {
            let t; const x = await Promise.race([rd.read(), new Promise((_, no) => (t = setTimeout(() => no(new Error("stalled")), 30000)))]).finally(() => clearTimeout(t)); if (x.done) break;
            if ((n += x.value.length) > pick.size) throw new Error("too long");
            h.update(x.value); if (!o.write(x.value)) await new Promise((k) => o.once("drain", k));
            const p = Math.floor((n * 100) / pick.size); if (p !== s.p) set({ p });
          }
        }
        await new Promise((k) => o.end(k)); if (n !== pick.size || h.digest("hex") !== pick.sha256) throw new Error("damaged");
        fs.renameSync(part, file()); set({ state: "ready" }); return true;
      } catch { await new Promise((k) => o.end(k)); fs.rmSync(part, { force: true }); }
    }
    set({ state: "error", error: "The update could not be downloaded. Try again." }); return false;
  }
  /** Starts the installer. It waits until this app has closed, and with "again" it opens the new version. */
  async function install(again) {
    if (!(await download()) || s.state !== "ready") return false;
    const f = file(); if ((await hash(f)) !== pick.sha256) { fs.rmSync(f, { force: true }); set({ state: "found" }); throw new Error("The update could not be downloaded. Try again."); }
    set({ state: "installing" });
    try {
      if (process.platform === "win32") spawn(f, ["--updated", "/S", ...(again ? ["--force-run"] : [])], { detached: true, stdio: "ignore" }).unref();
      else await mac(f, again);
      return true;
    } catch (e) { set({ state: "ready" }); throw e; }
  }
  /** Copies the new app next to the old one, and lets a small script swap them once this one has closed. */
  async function mac(dmg, again) {
    const app = path.resolve(exe, "../../.."), home = path.dirname(app), fresh = path.join(home, ".Traverse-new.app"), at = path.join(box, "disk");
    if (!app.endsWith(".app") || app.includes("/AppTranslocation/") || app.startsWith("/Volumes/")) throw new Error("Move AcclineVPN to the Applications folder first, then open it from there.");
    try { fs.accessSync(home, fs.constants.W_OK); } catch { throw new Error("AcclineVPN may not change its folder. Download the new version from your subscription page."); }
    fs.rmSync(fresh, { recursive: true, force: true }); fs.mkdirSync(at, { recursive: true });
    await run("/usr/bin/hdiutil", ["attach", dmg, "-nobrowse", "-readonly", "-noautoopen", "-mountpoint", at]);
    try { await run("/usr/bin/ditto", [path.join(at, "Traverse.app"), fresh]); } finally { await run("/usr/bin/hdiutil", ["detach", at, "-force"]).catch(() => {}); }
    await run("/usr/bin/codesign", ["--verify", "--deep", fresh]);
    const sh = `while kill -0 "$1" 2>/dev/null; do sleep 0.3; done; rm -rf "$2.old"; mv "$2" "$2.old" && if mv "$3" "$2"; then rm -rf "$2.old"; else mv "$2.old" "$2"; fi; [ "$4" = 1 ] && /usr/bin/open "$2"`;
    spawn("/bin/sh", ["-c", sh, "sh", String(process.pid), app, fresh, again ? "1" : "0"], { detached: true, stdio: "ignore" }).unref();
  }
  return { check, install, view, download, ready: () => s.state === "ready" && c.auto !== false, sources: () => c.sources || [], compare };
};
