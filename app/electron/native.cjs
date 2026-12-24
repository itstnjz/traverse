// IKEv2 through the computer's own VPN, and OpenVPN through the OpenVPN app.
// Windows asks for administrator permission once, to trust the VPN's certificate and add the connection.
// macOS asks the person to approve a VPN profile once, and to switch the VPN on in System Settings.
const { execFile } = require("node:child_process"), fs = require("node:fs"), path = require("node:path"), os = require("node:os"), crypto = require("node:crypto");
const run = (cmd, args, opt = {}) => new Promise((ok) => execFile(cmd, args, { windowsHide: true, timeout: opt.timeout || 60000, ...(opt.env ? { env: opt.env } : {}) }, (err, out, e) => ok({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, out: String(out) + String(e) })));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nameOf = (s) => "Traverse " + String(s.host).replace(/[^A-Za-z0-9.:-]/g, "");
const der = (s) => Buffer.from(String(s.ca).replace(/-/g, "+").replace(/_/g, "/"), "base64");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const fail = (m, code) => Object.assign(new Error(m), { code });

const profileId = (s) => "ac.accountor.traverse.vpn." + crypto.createHash("sha256").update([s.host, s.login, s.pass, s.ca].join("|")).digest("hex").slice(0, 16);
function mobileconfig(s, name) {
  // The same VPN always gets the same identifiers, so installing it again replaces it instead of adding another.
  let n = 0; const base = profileId(s), id = () => { const x = crypto.createHash("sha256").update(base + n++).digest("hex").toUpperCase(); return `${x.slice(0, 8)}-${x.slice(8, 12)}-4${x.slice(13, 16)}-A${x.slice(17, 20)}-${x.slice(20, 32)}`; }, sa = "<dict><key>EncryptionAlgorithm</key><string>AES-256</string><key>IntegrityAlgorithm</key><string>SHA2-256</string><key>DiffieHellmanGroup</key><integer>19</integer><key>LifeTimeInMinutes</key><integer>1440</integer></dict>";
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>PayloadDisplayName</key><string>${esc(name)}</string><key>PayloadIdentifier</key><string>${base}</string><key>PayloadType</key><string>Configuration</string><key>PayloadUUID</key><string>${id()}</string><key>PayloadVersion</key><integer>1</integer><key>PayloadContent</key><array>
<dict><key>PayloadType</key><string>com.apple.security.root</string><key>PayloadIdentifier</key><string>${base}.ca</string><key>PayloadUUID</key><string>${id()}</string><key>PayloadVersion</key><integer>1</integer><key>PayloadDisplayName</key><string>${esc(s.cn || "Traverse VPN")}</string><key>PayloadContent</key><data>${der(s).toString("base64")}</data></dict>
<dict><key>PayloadType</key><string>com.apple.vpn.managed</string><key>PayloadIdentifier</key><string>${base}.vpn</string><key>PayloadUUID</key><string>${id()}</string><key>PayloadVersion</key><integer>1</integer><key>PayloadDisplayName</key><string>${esc(name)}</string><key>UserDefinedName</key><string>${esc(name)}</string><key>VPNType</key><string>IKEv2</string>
<key>IKEv2</key><dict><key>RemoteAddress</key><string>${esc(s.host)}</string><key>RemoteIdentifier</key><string>${esc(s.host)}</string><key>LocalIdentifier</key><string>${esc(s.login)}</string><key>AuthenticationMethod</key><string>None</string><key>ExtendedAuthEnabled</key><integer>1</integer><key>AuthName</key><string>${esc(s.login)}</string><key>AuthPassword</key><string>${esc(s.pass)}</string><key>ServerCertificateIssuerCommonName</key><string>${esc(s.cn)}</string><key>EnablePFS</key><integer>1</integer><key>DeadPeerDetectionRate</key><string>Medium</string><key>IKESecurityAssociationParameters</key>${sa}<key>ChildSecurityAssociationParameters</key>${sa}</dict></dict></array></dict></plist>`;
}

const win = {
  async ready(name) { return (await run("powershell", ["-NoProfile", "-Command", `if (Get-VpnConnection -AllUserConnection -Name '${name}' -ErrorAction SilentlyContinue) { 'yes' }`])).out.includes("yes"); },
  async setup(s, name, dir) {
    const ps = path.join(dir, "ikev2-setup.ps1"), cer = path.join(dir, "traverse-ca.cer");
    fs.writeFileSync(cer, der(s));
    fs.writeFileSync(ps, [
      `Import-Certificate -FilePath '${cer}' -CertStoreLocation Cert:\\LocalMachine\\Root | Out-Null`,
      `Remove-VpnConnection -AllUserConnection -Name '${name}' -Force -ErrorAction SilentlyContinue`,
      `Add-VpnConnection -AllUserConnection -Name '${name}' -ServerAddress '${s.host}' -TunnelType Ikev2 -AuthenticationMethod Eap -EncryptionLevel Required -RememberCredential`,
      `Set-VpnConnectionIPsecConfiguration -AllUserConnection -ConnectionName '${name}' -AuthenticationTransformConstants GCMAES256 -CipherTransformConstants GCMAES256 -EncryptionMethod AES256 -IntegrityCheckMethod SHA256 -DHGroup ECP256 -PfsGroup ECP256 -Force`,
    ].join("\r\n"));
    // One permission prompt from Windows (User Account Control).
    const r = await run("powershell", ["-NoProfile", "-Command", `try { Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File "${ps}"' } catch { exit 5 }`], { timeout: 180000 });
    if (r.code === 5 || !(await win.ready(name))) throw fail("Windows needs your permission to add the VPN. Choose Yes when Windows asks.", "DENIED");
  },
  async start(s, name, dir) {
    const f = path.join(dir, "ikev2-connect.ps1"); fs.writeFileSync(f, "\ufeff" + require("./ikev2-win.cjs").script);
    const r = await run("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", f], { timeout: 90000, env: { ...process.env, TRAVERSE_NAME: name, TRAVERSE_USER: s.login, TRAVERSE_PASS: s.pass } });
    fs.rmSync(f, { force: true }); if (!r.code) return;
    const why = r.out.trim().split(/\r?\n/).pop().trim(), code = +(why.match(/^\d+/) || [0])[0];
    // 809 and 868: nothing answered. 13801 and 13806: the certificate. 691 and 13843: the sign-in.
    if ([809, 868, 718, 678, 789].includes(code)) throw fail("The IKEv2 server did not answer. IKEv2 is often blocked in Iran and Russia: choose Automatic there.", "NOANSWER");
    if ([691, 812, 645].includes(code)) throw fail("The IKEv2 server refused the user name or password. Refresh the subscription and try again.", "LOGIN");
    throw fail("Windows could not connect: " + why.slice(0, 180), "WINDOWS");
  },
  stop: (name) => run("rasdial", [name, "/disconnect"]),
  async status(name) { return (await run("rasdial", [])).out.includes(name); },
};

// macOS keeps IKEv2 out of its command-line tools: nothing but System Settings can switch it on. So Traverse installs
// the profile once, opens the right page, and watches for the address that the panel's IKEv2 server gives out.
const mac = {
  manual: true,
  up() { for (const [n, l] of Object.entries(os.networkInterfaces())) if (/^(ipsec|utun|ppp)/.test(n)) for (const a of l) { const p = a.address.split(".").map(Number); if (p.length === 4 && p[0] === 10 && p[1] === 66 && p[2] >= 128 && p[2] < 192) return n; } return ""; },
  note: (dir) => path.join(dir, "ikev2-installed.json"),
  installed(s, dir) { try { return JSON.parse(fs.readFileSync(mac.note(dir), "utf8")).includes(profileId(s)); } catch { return false; } },
  async listed(s) { return (await run("/usr/bin/profiles", ["list"], { timeout: 8000 })).out.includes(profileId(s)); },
  async setup(s, name, dir, onWait) {
    const f = path.join(dir, "Traverse VPN.mobileconfig"); fs.writeFileSync(f, mobileconfig(s, name), { mode: 0o600 });
    await run("/usr/bin/open", [f]); await sleep(800);
    await run("/usr/bin/open", ["x-apple.systempreferences:com.apple.Profiles-Settings.extension"]); onWait?.();
    // Noted at once: from here on the profile is only opened again when the person asks for it.
    let l = []; try { l = JSON.parse(fs.readFileSync(mac.note(dir), "utf8")); } catch {} fs.writeFileSync(mac.note(dir), JSON.stringify([...new Set([...l, profileId(s)])]));
    for (let i = 0; i < 90 && !(await mac.listed(s)) && !mac.up(); i++) await sleep(1000);
    fs.rmSync(f, { force: true });
  },
  settings: () => run("/usr/bin/open", ["x-apple.systempreferences:com.apple.NetworkExtensionSettingsUI.NESettingsUIExtension"]),
};

/** The line of the interface itself ends in: packets, errors and bytes in, packets, errors and bytes out, collisions. */
const macBytes = (out) => { for (const l of out.split("\n")) if (/<Link#\d+>/.test(l)) { const n = l.trim().split(/\s+/).slice(-7); if (n.length === 7 && n.every((x) => /^\d+$/.test(x))) return { down: +n[2], up: +n[5] }; } return null; };
const pingTime = (out) => { const m = out.match(/[=<]\s*(\d+(?:\.\d+)?)\s*ms/i) || out.match(/(\d+(?:\.\d+)?)\s*ms/i); return m ? Math.max(1, Math.round(+m[1])) : 0; };
// One PowerShell stays open and prints the counters every second; it ends with the VPN, or when Traverse ends.
const winFeed = (name) => `$p=${process.pid}; while (Get-Process -Id $p -ErrorAction SilentlyContinue) { $i=[Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | Where-Object { $_.Name -eq '${name}' } | Select-Object -First 1; if ($i) { $s=$i.GetIPStatistics(); [Console]::Out.WriteLine("$($s.BytesReceived) $($s.BytesSent)") }; Start-Sleep -Seconds 1 }`;

module.exports = (dir, notify) => {
  const sys = process.platform === "win32" ? win : process.platform === "darwin" ? mac : null;
  let cur = null, host = "", turn = 0, ms = 0, asked = 0, feed = null, seen = null;
  const ping = async () => { if (Date.now() - asked < 8000) return; asked = Date.now(); const h = host; if (!/^[\w.:-]+$/.test(h) || h[0] === "-") return; const r = await run(sys === mac ? "/sbin/ping" : "ping", sys === mac ? ["-c", "1", "-t", "3", h] : ["-n", "1", "-w", "3000", h], { timeout: 6000 }), v = r.code ? 0 : pingTime(r.out); if (h === host) ms = v; };
  return {
    async ikev2Start(s) {
      if (!sys) throw fail("IKEv2 is available in the Windows and Mac apps.");
      const name = nameOf(s);
      if (sys.manual) {
        if (!mac.up()) {
          if (!mac.installed(s, dir)) await mac.setup(s, name, dir, () => notify("approve"));
          const id = ++turn; await mac.settings(); notify("switch");
          for (let i = 0; i < 240 && !mac.up(); i++) { if (turn !== id) throw fail("stopped"); await sleep(500); }
          if (!mac.up()) throw fail("The VPN was not switched on, or its server did not answer. IKEv2 is often blocked in Iran and Russia: choose Automatic there.");
        }
        cur = name; host = s.host; ms = asked = 0; return;
      }
      if (!(await sys.ready(name))) await sys.setup(s, name, dir, () => notify("approve"));
      await sys.start(s, name, dir); cur = name; host = s.host; ms = asked = 0;
    },
    /** Opens the profile again, for someone who removed it. */
    async ikev2Install(s) { if (sys?.manual) await mac.setup(s, nameOf(s), dir, () => notify("approve")); },
    async ikev2Stop(quitting) {
      turn++; feed?.kill(); feed = seen = null;
      if (sys?.manual) { if (cur && mac.up() && !quitting) { await mac.settings(); notify("switchoff"); } } else if (sys && cur) await sys.stop(cur);
      cur = null;
    },
    active: () => !!cur,
    /** Bytes through the system's own VPN, in the form that Xray reports its own. */
    async traffic() {
      if (!cur) throw new Error("off"); ping().catch(() => {}); let b = null;
      if (sys === mac) b = macBytes((await run("/usr/sbin/netstat", ["-ibn", "-I", mac.up() || "none"], { timeout: 4000 })).out);
      else { if (!feed) { const f = (feed = require("node:child_process").spawn("powershell", ["-NoProfile", "-Command", winFeed(cur)], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] })); f.stdout.on("data", (d) => { const m = String(d).trim().split(/\r?\n/).pop().match(/^(\d+) (\d+)$/); if (m) seen = { down: +m[1], up: +m[2] }; }); f.on("error", () => {}); f.on("exit", () => { if (feed === f) feed = null; }); } b = seen; }
      if (!b) throw new Error("no numbers yet");
      return { stats: { outbound: { "px-0": { uplink: b.up, downlink: b.down } } }, observatory: { "px-0": { alive: true, delay: ms } } };
    },
    async ikev2Status() { return !!(sys && cur && (sys.manual ? mac.up() : await sys.status(cur))); },
    async openProfile(name, text) {
      const f = path.join(dir, String(name).replace(/[^\w.-]/g, "_"));
      fs.writeFileSync(f, String(text), { mode: 0o600 });
      const { shell } = require("electron"), err = await shell.openPath(f);
      if (err) throw fail("Install OpenVPN Connect first, then try again.", "NOAPP");
    },
  };
};
module.exports.mobileconfig = mobileconfig;
Object.assign(module.exports, { mobileconfig, profileId, macBytes, pingTime, winFeed });
