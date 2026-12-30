// Lists programs for split tunneling: { id: what Xray matches, name }.
const { execFile } = require("node:child_process"), fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const out = (cmd, args) => new Promise((ok) => execFile(cmd, args, { windowsHide: true, timeout: 30000, maxBuffer: 8 << 20 }, (e, o) => ok(String(o || ""))));
// Linux: the programs of the menu. A program is known to Xray by its path, or by its folder where it starts several.
function linuxApps(dirs, look = (p) => fs.realpathSync(p), script = (p) => { const b = Buffer.alloc(2), f = fs.openSync(p, "r"); fs.readSync(f, b, 0, 2, 0); fs.closeSync(f); return String(b) === "#!"; }) {
  const m = new Map(), PATH = (process.env.PATH || "/usr/bin:/bin").split(":");
  const which = (c) => (c.startsWith("/") ? c : PATH.map((d) => path.join(d, c)).find((p) => fs.existsSync(p)));
  for (const d of dirs) {
    let l = []; try { l = fs.readdirSync(d); } catch {}
    for (const f of l) {
      if (!f.endsWith(".desktop")) continue;
      let t = ""; try { t = fs.readFileSync(path.join(d, f), "utf8"); } catch { continue; }
      const body = (t.split(/^\[Desktop Entry\]$/m)[1] || "").split(/^\[/m)[0], v = (k) => (body.match(new RegExp("^" + k + "=(.*)$", "m")) || [])[1]?.trim();
      const name = v("Name"), exec = v("Exec"); if (v("Type") !== "Application" || !name || !exec || v("NoDisplay") === "true" || v("Hidden") === "true" || v("Terminal") === "true") continue;
      const words = (exec.match(/"[^"]*"|\S+/g) || []).map((w) => w.replace(/^"|"$/g, "")); if (words[0]?.endsWith("env")) words.shift(); while (words[0]?.includes("=") && !words[0].startsWith("/")) words.shift();
      let cmd = words[0]; if (!cmd || /acclinevpn/i.test(cmd)) continue;
      let id = "";
      const snap = /^\/snap\/bin\/([\w-]+)/.exec(cmd), flat = /(^|\/)flatpak$/.test(cmd) && words.find((w) => w.startsWith("--command="));
      if (snap) id = "/snap/" + snap[1].split(".")[0] + "/";
      else if (flat) id = path.basename(flat.slice(10));
      else {
        const found = which(cmd); if (!found) continue; let real; try { real = look(found); } catch { continue; }
        const own = real.startsWith("/opt/") ? [0, path.dirname(real).replace(/\/bin$/, "")] : /^(\/usr\/(?:lib|lib64|share)\/[^/]+)\//.exec(real);
        if (own) id = own[1] + "/";
        else { let s = false; try { s = script(real); } catch {} const lib = ["/usr/lib/", "/usr/lib64/"].map((x) => x + path.basename(real)).find((x) => fs.existsSync(x)); id = s ? (lib ? lib + "/" : path.basename(real).replace(/\.sh$/, "")) : real; }
      }
      if (/^(flatpak|bash|sh|env|python[\d.]*)$/.test(path.basename(id))) continue;
      if (!m.has(id)) m.set(id, name);
    }
  }
  return m;
}
module.exports = async () => {
  const m = new Map();
  if (process.platform === "darwin") {
    for (const d of ["/Applications", "/Applications/Utilities", "/System/Applications", path.join(os.homedir(), "Applications")]) {
      let l = []; try { l = fs.readdirSync(d); } catch {}
      for (const f of l) if (f.endsWith(".app") && !/^(AcclineVPN|Traverse)\.app$/.test(f)) m.set(path.join(d, f) + "/", f.slice(0, -4));
    }
    if (fs.existsSync("/Applications/Safari.app")) { m.delete("/Applications/Safari.app/"); m.set("com.apple.WebKit.Networking", "Safari"); } // Safari's traffic comes from this process
  } else if (process.platform === "win32") {
    const t = await out("powershell", ["-NoProfile", "-Command", `[Console]::OutputEncoding=[Text.Encoding]::UTF8;$w=New-Object -ComObject WScript.Shell;Get-ChildItem "$env:ProgramData\\Microsoft\\Windows\\Start Menu\\Programs","$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs" -Recurse -Filter *.lnk -ErrorAction SilentlyContinue|ForEach-Object{$x=$w.CreateShortcut($_.FullName).TargetPath;if($x -like '*.exe'){$_.BaseName+[char]9+$x}};Get-Process|Where-Object{$_.MainWindowTitle -and $_.Path}|ForEach-Object{$_.ProcessName+[char]9+$_.Path}`]);
    for (const l of t.split(/\r?\n/)) { const [name, p] = l.split("\t"); if (!p) continue; const id = path.win32.basename(p); if (!/^(unins|traverse|acclinevpn|xray|powershell|cmd\.exe)/i.test(id) && !m.has(id)) m.set(id, name); }
  } else if (process.platform === "linux") {
    for (const [id, name] of linuxApps(["/usr/share/applications", "/usr/local/share/applications", path.join(os.homedir(), ".local/share/applications"), "/var/lib/snapd/desktop/applications", "/var/lib/flatpak/exports/share/applications", path.join(os.homedir(), ".local/share/flatpak/exports/share/applications")])) m.set(id, name);
  }
  return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
};
module.exports.linuxApps = linuxApps;
