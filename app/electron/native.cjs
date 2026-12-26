// IKEv2 through the computer's own VPN, and OpenVPN through the OpenVPN app.
// Windows asks for administrator permission once, to trust the VPN's certificate and add the connection.
// macOS asks the person to approve a VPN profile once.
const { execFile } = require("node:child_process"), fs = require("node:fs"), path = require("node:path"), os = require("node:os"), crypto = require("node:crypto");
const run = (cmd, args, opt = {}) => new Promise((ok) => execFile(cmd, args, { windowsHide: true, timeout: opt.timeout || 60000, ...(opt.env ? { env: opt.env } : {}) }, (err, out, e) => ok({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, out: String(out) + String(e) })));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The connection's name on this computer. Those from before the app was called AcclineVPN keep theirs, so nobody is asked again. */
const nameOf = (s, app = "AcclineVPN") => app + " " + String(s.host).replace(/[^A-Za-z0-9.:-]/g, "");
const der = (s) => Buffer.from(String(s.ca).replace(/-/g, "+").replace(/_/g, "/"), "base64");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const fail = (m, code) => Object.assign(new Error(m), { code });

const profileId = (s) => "ac.accountor.traverse.vpn." + crypto.createHash("sha256").update([s.host, s.login, s.pass, s.ca].join("|")).digest("hex").slice(0, 16);
/** The name that macOS shows in its list of VPNs. */
const macName = (s, app = "AcclineVPN") => app + (app === "Traverse" ? " VPN " : " ") + String(s.host).replace(/[^A-Za-z0-9.:-]/g, "");
/** One profile with every IKEv2 server of the subscription, so macOS asks the person once and not for each location. */
function mobileconfig(list) {
  const ids = (base) => { let n = 0; return () => { const x = crypto.createHash("sha256").update(base + n++).digest("hex").toUpperCase(); return `${x.slice(0, 8)}-${x.slice(8, 12)}-4${x.slice(13, 16)}-A${x.slice(17, 20)}-${x.slice(20, 32)}`; }; };
  const sa = "<dict><key>EncryptionAlgorithm</key><string>AES-256</string><key>IntegrityAlgorithm</key><string>SHA2-256</string><key>DiffieHellmanGroup</key><integer>19</integer><key>LifeTimeInMinutes</key><integer>1440</integer></dict>", seen = new Set();
  const parts = list.map((s) => { const base = profileId(s), id = ids(base), name = macName(s), ca = der(s).toString("base64"), again = seen.has(ca); seen.add(ca);
    return `${again ? "" : `<dict><key>PayloadType</key><string>com.apple.security.root</string><key>PayloadIdentifier</key><string>${base}.ca</string><key>PayloadUUID</key><string>${id()}</string><key>PayloadVersion</key><integer>1</integer><key>PayloadDisplayName</key><string>${esc(s.cn || "AcclineVPN")}</string><key>PayloadContent</key><data>${ca}</data></dict>
`}<dict><key>PayloadType</key><string>com.apple.vpn.managed</string><key>PayloadIdentifier</key><string>${base}.vpn</string><key>PayloadUUID</key><string>${ids(base + "vpn")()}</string><key>PayloadVersion</key><integer>1</integer><key>PayloadDisplayName</key><string>${esc(name)}</string><key>UserDefinedName</key><string>${esc(name)}</string><key>VPNType</key><string>IKEv2</string>
<key>IKEv2</key><dict><key>RemoteAddress</key><string>${esc(s.host)}</string><key>RemoteIdentifier</key><string>${esc(s.host)}</string><key>LocalIdentifier</key><string>${esc(s.login)}</string><key>AuthenticationMethod</key><string>None</string><key>ExtendedAuthEnabled</key><integer>1</integer><key>AuthName</key><string>${esc(s.login)}</string><key>AuthPassword</key><string>${esc(s.pass)}</string><key>ServerCertificateIssuerCommonName</key><string>${esc(s.cn)}</string><key>EnablePFS</key><integer>1</integer><key>DeadPeerDetectionRate</key><string>Medium</string><key>IKESecurityAssociationParameters</key>${sa}<key>ChildSecurityAssociationParameters</key>${sa}</dict></dict>`; });
  // The same identifier every time, so installing it again replaces it instead of adding another.
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>PayloadDisplayName</key><string>AcclineVPN</string><key>PayloadIdentifier</key><string>ac.accountor.traverse.vpn</string><key>PayloadType</key><string>Configuration</string><key>PayloadUUID</key><string>${ids("ac.accountor.traverse.vpn")()}</string><key>PayloadVersion</key><integer>1</integer><key>PayloadContent</key><array>
${parts.join("\n")}</array></dict></plist>`;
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

// macOS keeps IKEv2 out of its command-line tools, but not out of the interface that its own VPN menu uses. The small
// acclinevpn-ctl (see ../vpnctl) speaks to that. The person approves the profile once; after that AcclineVPN switches the VPN
// on and off. Should a macOS refuse, the old way is still there: System Settings opens, and the app waits for the switch.
const mac = {
  tool: "",
  up() { for (const [n, l] of Object.entries(os.networkInterfaces())) if (/^(ipsec|utun|ppp)/.test(n)) for (const a of l) { const p = a.address.split(".").map(Number); if (p.length === 4 && p[0] === 10 && p[1] === 66 && p[2] >= 128 && p[2] < 192) return n; } return ""; },
  note: (dir) => path.join(dir, "ikev2-installed.json"),
  installed(s, dir) { try { return JSON.parse(fs.readFileSync(mac.note(dir), "utf8")).includes(profileId(s)); } catch { return false; } },
  async ask(...a) { const r = await run(mac.tool, a, { timeout: 15000 }); return r.code ? null : r.out.trim(); },
  /** The VPNs that AcclineVPN installed, or null when this macOS does not let us see them. */
  async ours() { try { return JSON.parse(await mac.ask("list")).filter((x) => /^(AcclineVPN|Traverse) /.test(x.name)); } catch { return null; } },
  /** The entry of a server. Profiles of versions before 2.10 were named without "VPN"; they still work. */
  entry: (l, s) => (l || []).find((x) => x.name === macName(s)) || (l || []).find((x) => x.name === macName(s, "Traverse")) || (l || []).find((x) => x.name === nameOf(s, "Traverse")),
  async listed(s) { const l = await mac.ours(); return l ? !!mac.entry(l, s) : (await run("/usr/bin/profiles", ["list"], { timeout: 8000 })).out.includes("ac.accountor.traverse.vpn"); },
  async setup(all, s, dir, onWait, live) {
    const f = path.join(dir, "AcclineVPN.mobileconfig"); fs.writeFileSync(f, mobileconfig(all), { mode: 0o600 });
    const before = await mac.ours(), old = mac.entry(before, s)?.id;
    await run("/usr/bin/open", [f]); await sleep(800);
    await run("/usr/bin/open", ["x-apple.systempreferences:com.apple.Profiles-Settings.extension"]); onWait?.();
    let ok = false;
    for (let i = 0; i < 180 && live() && !ok; i++) { await sleep(1000); if (mac.up()) break; const l = await mac.ours(), e = mac.entry(l, s); ok = l ? !!e && e.name === macName(s) && (e.id !== old || i > 25) : await mac.listed(s); }
    fs.rmSync(f, { force: true });
    if (ok || mac.up() || !before) fs.writeFileSync(mac.note(dir), JSON.stringify(all.map(profileId)));
    return ok;
  },
  settings: () => run("/usr/bin/open", ["x-apple.systempreferences:com.apple.NetworkExtensionSettingsUI.NESettingsUIExtension"]),
  /** Switches off whatever VPN of ours is on. True once none is. */
  async off(but) {
    const l = await mac.ours(); if (!l) return !mac.up();
    const on = l.filter((x) => x.id !== but && x.state > 0); for (const x of on) await mac.ask("stop", x.id);
    for (let i = 0; i < 24 && on.length && mac.up(); i++) await sleep(250); return !mac.up();
  },
  /** "on", "failed" when the server did not answer, or "refused" when macOS did not even try. */
  async on(e, live) {
    if (e.state === 2 && mac.up()) return "on";
    const first = await mac.ask("start", e.id); if (first === null) return "refused";
    let tried = +first > 0;
    for (let i = 0; i < 70 && live(); i++) {
      await sleep(400); if (mac.up()) return "on";
      if (i % 3 === 2) { const st = ((await mac.ours()) || []).find((x) => x.id === e.id)?.state; if (st === 1 || st === 2 || st === 3) tried = true; else if (st === 0 && (tried ? i > 6 : i > 14)) return tried ? "failed" : "refused"; }
    }
    return tried ? "failed" : "refused";
  },
};

/** The line of the interface itself ends in: packets, errors and bytes in, packets, errors and bytes out, collisions. */
const macBytes = (out) => { for (const l of out.split("\n")) if (/<Link#\d+>/.test(l)) { const n = l.trim().split(/\s+/).slice(-7); if (n.length === 7 && n.every((x) => /^\d+$/.test(x))) return { down: +n[2], up: +n[5] }; } return null; };
const pingTime = (out) => { const m = out.match(/[=<]\s*(\d+(?:\.\d+)?)\s*ms/i) || out.match(/(\d+(?:\.\d+)?)\s*ms/i); return m ? Math.max(1, Math.round(+m[1])) : 0; };
// One PowerShell stays open and prints the counters every second; it ends with the VPN, or when AcclineVPN ends.
const winFeed = (name) => `$p=${process.pid}; while (Get-Process -Id $p -ErrorAction SilentlyContinue) { $i=[Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | Where-Object { $_.Name -eq '${name}' } | Select-Object -First 1; if ($i) { $s=$i.GetIPStatistics(); [Console]::Out.WriteLine("$($s.BytesReceived) $($s.BytesSent)") }; Start-Sleep -Seconds 1 }`;

module.exports = (dir, bin, notify, platform = process.platform) => {
  mac.tool = path.join(bin, "acclinevpn-ctl");
  const sys = platform === "win32" ? win : platform === "darwin" ? mac : null;
  let cur = null, host = "", turn = 0, ms = 0, asked = 0, feed = null, seen = null;
  const ping = async () => { if (Date.now() - asked < 8000) return; asked = Date.now(); const h = host; if (!/^[\w.:-]+$/.test(h) || h[0] === "-") return; const r = await run(sys === mac ? "/sbin/ping" : "ping", sys === mac ? ["-c", "1", "-t", "3", h] : ["-n", "1", "-w", "3000", h], { timeout: 6000 }), v = r.code ? 0 : pingTime(r.out); if (h === host) ms = v; };
  return {
    /** The first look at the VPN list is slow, so it happens before anyone waits for it. */
    warm() { if (sys === mac) run("/usr/bin/xattr", ["-dr", "com.apple.quarantine", bin]).then(() => mac.ours()).catch(() => {}); },
    async ikev2Start(s, all) {
      if (!sys) throw fail("IKEv2 is available in the Windows and Mac apps.");
      let name = nameOf(s); const id = ++turn, live = () => turn === id, same = (x) => profileId(x) === profileId(s);
      if (sys === mac) {
        const servers = [...new Map([s, ...(Array.isArray(all) ? all : [])].filter((x) => x && x.host && x.ca).map((x) => [macName(x), same(x) ? s : x])).values()];
        let l = await mac.ours(), e = mac.entry(l, s);
        if (!mac.installed(s, dir) || (l && !e)) { if (mac.up()) await mac.off(); await mac.setup(servers, s, dir, () => notify("approve"), live); if (!live()) throw fail("stopped"); l = await mac.ours(); e = mac.entry(l, s); if (l && !e) throw fail("Install the AcclineVPN profile in System Settings, then connect again.", "DENIED"); }
        if (mac.up() && e?.state !== 2) await mac.off(e?.id); // another location is still on
        const r = e ? await mac.on(e, live) : "refused"; if (!live()) { if (e) mac.ask("stop", e.id); throw fail("stopped"); }
        if (r === "failed") throw fail("The IKEv2 server did not answer. IKEv2 is often blocked in Iran and Russia: choose Automatic there.", "NOANSWER");
        if (r === "refused") {
          await mac.settings(); notify("switch");
          for (let i = 0; i < 240 && !mac.up(); i++) { if (!live()) throw fail("stopped"); await sleep(500); }
          if (!mac.up()) throw fail("The VPN was not switched on, or its server did not answer. IKEv2 is often blocked in Iran and Russia: choose Automatic there.", "NOANSWER");
        }
        cur = name; host = s.host; ms = asked = 0; return;
      }
      if (!(await sys.ready(name))) { const old = nameOf(s, "Traverse"); if (await sys.ready(old)) name = old; else await sys.setup(s, name, dir, () => notify("approve")); }
      await sys.start(s, name, dir); if (!live()) { await sys.stop(name); throw fail("stopped"); } cur = name; host = s.host; ms = asked = 0;
    },
    /** Opens the profile again, for someone who removed it. */
    async ikev2Install(s, all) { if (sys === mac) { const id = ++turn; await mac.setup([s, ...(Array.isArray(all) ? all : []).filter((x) => macName(x) !== macName(s))], s, dir, () => notify("approve"), () => turn === id); } },
    async ikev2Stop(quitting) {
      turn++; feed?.kill(); feed = seen = null; const was = cur; cur = null;
      if (sys === mac) {
        if (!was || !mac.up()) return;
        if (quitting) return mac.off();
        if (!(await mac.off())) { await mac.settings(); notify("switchoff"); }
      } else if (sys && was) await sys.stop(was);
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
    async ikev2Status() { return !!(sys && cur && (sys === mac ? !!mac.up() : await sys.status(cur))); },
    async openProfile(name, text) {
      const f = path.join(dir, String(name).replace(/[^\w.-]/g, "_"));
      fs.writeFileSync(f, String(text), { mode: 0o600 });
      const { shell } = require("electron"), err = await shell.openPath(f);
      if (err) throw fail("Install OpenVPN Connect first, then try again.", "NOAPP");
    },
  };
};
Object.assign(module.exports, { mobileconfig, profileId, macName, mac, macBytes, pingTime, winFeed });
