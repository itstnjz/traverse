// Talks to the background helper that carries the whole computer's traffic (see ../helper). Installing it takes one
// permission prompt; after that nothing asks again until an update of AcclineVPN brings a new helper.
const { execFile } = require("node:child_process"), fs = require("node:fs"), path = require("node:path"), http = require("node:http"), crypto = require("node:crypto");
const run = (cmd, args, timeout = 180000) => new Promise((ok) => execFile(cmd, args, { windowsHide: true, timeout }, (err, out, e) => ok({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, out: String(out) + String(e) })));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), win = process.platform === "win32", mac = process.platform === "darwin", linux = process.platform === "linux", exe = win ? ".exe" : "";
const LINUX_DIR = "/opt/acclinevpn-helper", UNIT = "acclinevpn-helper.service";
/** Linux asks for the password in its own window (polkit). */
const asRoot = (sh) => (process.env.TRAVERSE_SUDO ? run("sudo", ["-n", "/bin/sh", sh]) : run("pkexec", ["/bin/sh", sh]));
const fail = (m, code) => Object.assign(new Error(m), { code });

module.exports = (dir, bin) => {
  const file = path.join(dir, "helper.token");
  const token = () => { try { return fs.readFileSync(file, "utf8").trim(); } catch { return ""; } };
  const sign = (...p) => crypto.createHmac("sha256", token()).update(p.join("\n")).digest("hex");
  const ask = (method, url, body = "", headers = {}, timeout = 15000) => new Promise((ok, no) => {
    const r = http.request({ host: "127.0.0.1", port: 47811, path: url, method, headers, timeout }, (a) => { let s = ""; a.setEncoding("utf8"); a.on("data", (d) => (s += d)); a.on("end", () => ok({ status: a.statusCode, text: s })); });
    r.on("timeout", () => r.destroy(new Error("timeout"))); r.on("error", no); r.end(body);
  });
  let good = 0; const own = () => run(path.join(bin, "acclinevpn-helper" + exe), ["version"], 8000).then((r) => r.out.trim()); let mine;
  /** Whether our own helper answers, in the version that belongs to this app. Checked before anything is sent to it. */
  async function ready(fast) {
    if (Date.now() - good < 20000) return true;
    if (!token()) return false;
    try {
      const n = crypto.randomBytes(16).toString("hex"), a = await ask("GET", "/hello?n=" + n, "", {}, fast ? 500 : 2500), j = JSON.parse(a.text);
      if (j.mac !== sign("hello", n, j.version)) return false;
      if (j.version !== (mine ??= await own())) return false;
      good = Date.now(); return true;
    } catch { return false; }
  }
  let stamp = 0; // never the same twice: the helper takes two identical requests for one that was recorded and sent again
  async function call(cmd, data) {
    if (!(await ready())) throw fail("The AcclineVPN helper does not answer");
    const body = data === undefined ? "" : JSON.stringify(data), ts = String((stamp = Math.max(Date.now(), stamp + 1)));
    let a; try { a = await ask("POST", "/" + cmd, body, { "X-Time": ts, "X-Mac": sign(cmd, ts, body), "Content-Type": "application/json" }); } catch (e) { good = 0; throw e; }
    const j = JSON.parse(a.text || "{}"); if (a.status !== 200) throw fail(j.error || `The AcclineVPN helper refused "${cmd}" (${a.status})`); return j;
  }
  async function install() {
    fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, crypto.randomBytes(32).toString("hex"), { mode: 0o600 }); good = 0;
    if (mac) {
      const q = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'", sh = path.join(dir, "install-helper.sh"), D = "/Library/Application Support/AcclineVPN Helper", P = "/Library/LaunchDaemons/ac.accountor.acclinevpn.helper.plist";
      fs.writeFileSync(sh, `#!/bin/bash
set -e
D=${q(D)}; P=${q(P)}; L=ac.accountor.acclinevpn.helper
launchctl bootout system/$L 2>/dev/null || true
launchctl bootout system/ac.accountor.traverse.helper 2>/dev/null || true
rm -rf '/Library/Application Support/Traverse Helper' /Library/LaunchDaemons/ac.accountor.traverse.helper.plist
rm -rf "$D"; mkdir -p "$D"
cp ${["acclinevpn-helper", "acclinevpn-side", "xray", "geoip.dat", "geosite.dat"].map((f) => q(path.join(bin, f))).join(" ")} "$D/"
cp ${q(file)} "$D/token"
xattr -cr "$D" || true
chown -R root:wheel "$D"; chmod 755 "$D" "$D/acclinevpn-helper" "$D/acclinevpn-side" "$D/xray"; chmod 644 "$D/"*.dat; chmod 600 "$D/token"
cat > "$P" <<'X'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key><string>ac.accountor.acclinevpn.helper</string><key>ProgramArguments</key><array><string>${D}/acclinevpn-helper</string></array><key>RunAtLoad</key><true/><key>KeepAlive</key><true/></dict></plist>
X
chown root:wheel "$P"; chmod 644 "$P"
launchctl bootstrap system "$P"
`, { mode: 0o700 });
      const r = process.env.TRAVERSE_SUDO ? await run("sudo", ["-n", "/bin/bash", sh]) : await run("/usr/bin/osascript", ["-e", `do shell script "/bin/bash " & quoted form of ${JSON.stringify(sh)} with prompt "AcclineVPN needs your permission once, to protect the whole computer." with administrator privileges`]);
      fs.rmSync(sh, { force: true });
      if (r.code) throw fail(/-128|cancel/i.test(r.out) ? "AcclineVPN needs your permission once to protect the whole computer." : "The helper could not be installed: " + r.out.trim().split("\n").pop().slice(0, 160), "DENIED");
    } else if (linux) {
      // Root may not be able to read the app's own folder (an AppImage is a private mount), so the files are put next to the token first.
      const q = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'", at = path.join(dir, "helper-files"), sh = path.join(dir, "install-helper.sh"), D = LINUX_DIR, U = "/etc/systemd/system/" + UNIT;
      fs.rmSync(at, { recursive: true, force: true }); fs.mkdirSync(at, { mode: 0o700 });
      try { for (const f of ["acclinevpn-helper", "acclinevpn-side", "xray", "geoip.dat", "geosite.dat"]) fs.copyFileSync(path.join(bin, f), path.join(at, f)); fs.copyFileSync(file, path.join(at, "token")); }
      catch (e) { throw fail("The helper could not be installed: " + (e.code === "ENOENT" ? "a file of the app is missing. Install AcclineVPN again." : e.message.slice(0, 160)), "DENIED"); }
      fs.writeFileSync(sh, `#!/bin/sh
set -e
command -v systemctl >/dev/null || { echo "This computer has no systemd, which the whole-computer mode needs."; exit 3; }
command -v nft >/dev/null || { echo "Install nftables first (the package is called nftables)."; exit 3; }
D=${q(D)}; S=${q(at)}
systemctl stop ${UNIT} 2>/dev/null || true
rm -rf "$D"; mkdir -p "$D"
cp "$S/acclinevpn-helper" "$S/acclinevpn-side" "$S/xray" "$S/geoip.dat" "$S/geosite.dat" "$S/token" "$D/"
chown -R root:root "$D"; chmod 755 "$D" "$D/acclinevpn-helper" "$D/acclinevpn-side" "$D/xray"; chmod 644 "$D/"*.dat; chmod 600 "$D/token"
cat > ${q(U)} <<'X'
[Unit]
Description=AcclineVPN helper
After=network-pre.target

[Service]
ExecStart=${D}/acclinevpn-helper
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
X
systemctl daemon-reload
systemctl enable ${UNIT}
systemctl restart ${UNIT}
`, { mode: 0o700 });
      const r = await asRoot(sh); fs.rmSync(sh, { force: true }); fs.rmSync(at, { recursive: true, force: true });
      if (r.code) throw fail(r.code === 126 ? "AcclineVPN needs your permission once to protect the whole computer." : "The helper could not be installed: " + (r.out.trim().split("\n").pop() || "no password window opened").slice(0, 160), "DENIED");
    } else {
      const q = (s) => "'" + String(s).replace(/'/g, "''") + "'", ps = path.join(dir, "install-helper.ps1"), log = path.join(dir, "install-helper.log");
      fs.rmSync(log, { force: true });
      fs.writeFileSync(ps, "\ufeff" + [
        `try{$ErrorActionPreference='Stop'`, `$D=Join-Path $env:ProgramFiles 'AcclineVPN Helper'; $T='AcclineVPN Helper'`,
        `Unregister-ScheduledTask -TaskName $T -Confirm:$false -ErrorAction SilentlyContinue`, `$O=Join-Path $env:ProgramFiles 'Traverse Helper'; Unregister-ScheduledTask -TaskName 'Traverse Helper' -Confirm:$false -ErrorAction SilentlyContinue`,
        `Get-Process acclinevpn-helper,acclinevpn-side,traverse-helper,xray -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$D\\*" -or $_.Path -like "$O\\*" } | Stop-Process -Force; Start-Sleep -Milliseconds 700; if(Test-Path $O){Remove-Item $O -Recurse -Force}`,
        `if(Test-Path $D){Remove-Item $D -Recurse -Force}; New-Item -ItemType Directory $D | Out-Null`,
        // Only Windows itself and administrators may see or change anything in here.
        `icacls $D /inheritance:r /grant '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null`,
        `foreach($f in 'acclinevpn-helper.exe','acclinevpn-side.exe','xray.exe','wintun.dll','geoip.dat','geosite.dat'){Copy-Item (Join-Path ${q(bin)} $f) $D}`, `Copy-Item ${q(file)} (Join-Path $D 'token')`,
        `$a=New-ScheduledTaskAction -Execute (Join-Path $D 'acclinevpn-helper.exe'); $w=New-ScheduledTaskTrigger -AtStartup; $p=New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount -RunLevel Highest`,
        `$s=New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 99 -RestartInterval (New-TimeSpan -Minutes 1)`,
        `Register-ScheduledTask -TaskName $T -Action $a -Trigger $w -Principal $p -Settings $s -Force | Out-Null; Start-ScheduledTask -TaskName $T`, `}catch{$_.Exception.Message | Out-File ${q(log)}; exit 3}`,
      ].join("\r\n"));
      const r = await run("powershell", ["-NoProfile", "-Command", `try { $p=Start-Process powershell -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File "${ps.replace(/'/g, "''")}"'; exit $p.ExitCode } catch { exit 5 }`]);
      const why = fs.existsSync(log) ? fs.readFileSync(log, "utf16le").replace(/^\ufeff/, "").trim() : ""; fs.rmSync(ps, { force: true });
      if (r.code) throw fail(r.code === 5 ? "AcclineVPN needs your permission once to protect the whole computer. Choose Yes when Windows asks." : "The helper could not be installed: " + why.slice(0, 200), "DENIED");
    }
    for (let i = 0; i < 40; i++) { if (await ready(true)) return; await sleep(400); }
    throw fail("The helper was installed but does not answer. Restart the computer and try again.");
  }
  async function remove(then = "") {
    if (await ready()) await call("stop").catch(() => {});
    if (mac) await run("/usr/bin/osascript", ["-e", `do shell script "launchctl bootout system/ac.accountor.acclinevpn.helper; launchctl bootout system/ac.accountor.traverse.helper; rm -rf '/Library/Application Support/AcclineVPN Helper' '/Library/Application Support/Traverse Helper' /Library/LaunchDaemons/ac.accountor.acclinevpn.helper.plist /Library/LaunchDaemons/ac.accountor.traverse.helper.plist" with administrator privileges`]);
    else if (linux) {
      const sh = path.join(dir, "remove-helper.sh");
      fs.writeFileSync(sh, `#!/bin/sh
systemctl disable --now ${UNIT}
rm -rf '${LINUX_DIR}' '/etc/systemd/system/${UNIT}'
nft delete table inet acclinevpn 2>/dev/null
systemctl daemon-reload
${then}
`, { mode: 0o700 });
      await asRoot(sh); fs.rmSync(sh, { force: true });
    } else await run("powershell", ["-NoProfile", "-Command", `Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile -Command "Stop-ScheduledTask -TaskName ''AcclineVPN Helper''; Unregister-ScheduledTask -TaskName ''AcclineVPN Helper'' -Confirm:$false; Unregister-ScheduledTask -TaskName ''Traverse Helper'' -Confirm:$false; Get-Process acclinevpn-helper,traverse-helper -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 1; Remove-Item (Join-Path $env:ProgramFiles ''AcclineVPN Helper''),(Join-Path $env:ProgramFiles ''Traverse Helper'') -Recurse -Force"'`]);
    good = 0; fs.rmSync(file, { force: true });
  }
  return { ready, call, install, remove, installed: () => !!token() };
};
