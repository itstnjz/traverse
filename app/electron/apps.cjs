// Lists programs for split tunneling: { id: what Xray matches, name }.
const { execFile } = require("node:child_process"), fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const out = (cmd, args) => new Promise((ok) => execFile(cmd, args, { windowsHide: true, timeout: 30000, maxBuffer: 8 << 20 }, (e, o) => ok(String(o || ""))));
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
  }
  return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
};
