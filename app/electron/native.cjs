// IKEv2 through the computer's own VPN, and OpenVPN through the OpenVPN app.
// Windows asks for administrator permission once, to trust the VPN's certificate and add the connection.
// macOS asks the person to approve a VPN profile in System Settings once.
const { execFile } = require("node:child_process"), fs = require("node:fs"), path = require("node:path"), os = require("node:os"), crypto = require("node:crypto");
const run = (cmd, args, opt = {}) => new Promise((ok) => execFile(cmd, args, { windowsHide: true, timeout: opt.timeout || 60000 }, (err, out, e) => ok({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, out: String(out) + String(e) })));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nameOf = (s) => "Traverse " + String(s.host).replace(/[^A-Za-z0-9.:-]/g, "");
const der = (s) => Buffer.from(String(s.ca).replace(/-/g, "+").replace(/_/g, "/"), "base64");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const fail = (m, code) => Object.assign(new Error(m), { code });

function mobileconfig(s, name) {
  const id = () => crypto.randomUUID().toUpperCase(), sa = "<dict><key>EncryptionAlgorithm</key><string>AES-256</string><key>IntegrityAlgorithm</key><string>SHA2-256</string><key>DiffieHellmanGroup</key><integer>19</integer><key>LifeTimeInMinutes</key><integer>1440</integer></dict>";
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>PayloadDisplayName</key><string>${esc(name)}</string><key>PayloadIdentifier</key><string>ac.accountor.traverse.${id()}</string><key>PayloadType</key><string>Configuration</string><key>PayloadUUID</key><string>${id()}</string><key>PayloadVersion</key><integer>1</integer><key>PayloadContent</key><array>
<dict><key>PayloadType</key><string>com.apple.security.root</string><key>PayloadIdentifier</key><string>ac.accountor.traverse.ca.${id()}</string><key>PayloadUUID</key><string>${id()}</string><key>PayloadVersion</key><integer>1</integer><key>PayloadDisplayName</key><string>${esc(s.cn || "Traverse VPN")}</string><key>PayloadContent</key><data>${der(s).toString("base64")}</data></dict>
<dict><key>PayloadType</key><string>com.apple.vpn.managed</string><key>PayloadIdentifier</key><string>ac.accountor.traverse.vpn.${id()}</string><key>PayloadUUID</key><string>${id()}</string><key>PayloadVersion</key><integer>1</integer><key>PayloadDisplayName</key><string>${esc(name)}</string><key>UserDefinedName</key><string>${esc(name)}</string><key>VPNType</key><string>IKEv2</string>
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
  async start(s, name) { const r = await run("rasdial", [name, s.login, s.pass], { timeout: 45000 }); if (r.code) throw fail("Windows could not connect: " + (r.out.trim().split(/\r?\n/).find((l) => /error|\d{3}/i.test(l)) || r.out.trim()).slice(0, 180)); },
  stop: (name) => run("rasdial", [name, "/disconnect"]),
  async status(name) { return (await run("rasdial", [])).out.includes(name); },
};

const mac = {
  async ready(name) { return (await run("/usr/sbin/scutil", ["--nc", "list"])).out.includes(`"${name}"`); },
  async setup(s, name, dir, onWait) {
    const f = path.join(dir, "Traverse VPN.mobileconfig");
    fs.writeFileSync(f, mobileconfig(s, name), { mode: 0o600 });
    await run("/usr/bin/open", [f]);
    await sleep(800);
    await run("/usr/bin/open", ["x-apple.systempreferences:com.apple.Profiles-Settings.extension"]);
    onWait?.();
    for (let i = 0; i < 180; i++) { if (await mac.ready(name)) { fs.rmSync(f, { force: true }); return; } await sleep(1000); }
    fs.rmSync(f, { force: true });
    throw fail("The VPN profile was not installed. Open System Settings, Device Management, and install Traverse VPN.", "DENIED");
  },
  async start(s, name) {
    await run("/usr/sbin/scutil", ["--nc", "start", name]);
    for (let i = 0; i < 40; i++) { const st = (await run("/usr/sbin/scutil", ["--nc", "status", name])).out.split("\n")[0].trim(); if (st === "Connected") return; if (i > 6 && st === "Disconnected") break; await sleep(500); }
    throw fail("macOS could not connect to the IKEv2 server.");
  },
  stop: (name) => run("/usr/sbin/scutil", ["--nc", "stop", name]),
  async status(name) { return (await run("/usr/sbin/scutil", ["--nc", "status", name])).out.startsWith("Connected"); },
};

module.exports = (dir, notify) => {
  const sys = process.platform === "win32" ? win : process.platform === "darwin" ? mac : null;
  let cur = null;
  return {
    async ikev2Start(s) {
      if (!sys) throw fail("IKEv2 is available in the Windows and Mac apps.");
      const name = nameOf(s);
      if (!(await sys.ready(name))) await sys.setup(s, name, dir, () => notify("approve"));
      await sys.start(s, name); cur = name;
    },
    async ikev2Stop() { if (sys && cur) await sys.stop(cur); cur = null; },
    async ikev2Status() { return !!(sys && cur && (await sys.status(cur))); },
    async openProfile(name, text) {
      const f = path.join(dir, String(name).replace(/[^\w.-]/g, "_"));
      fs.writeFileSync(f, String(text), { mode: 0o600 });
      const { shell } = require("electron"), err = await shell.openPath(f);
      if (err) throw fail("Install OpenVPN Connect first, then try again.", "NOAPP");
    },
  };
};
module.exports.mobileconfig = mobileconfig;
