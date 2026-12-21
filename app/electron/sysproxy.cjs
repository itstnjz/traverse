// Points Windows or macOS at the local proxy, and puts the person's own settings back afterwards.
const { execFile } = require("node:child_process"), fs = require("node:fs");
const run = (f, a) => new Promise((r) => execFile(f, a, { windowsHide: true, timeout: 15000 }, (e, o) => r(e ? "" : String(o))));
const KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings";
const poke = () => run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `$s='[DllImport("wininet.dll")]public static extern bool InternetSetOption(IntPtr h,int o,IntPtr b,int l);';$t=Add-Type -MemberDefinition $s -Name W -Namespace N -PassThru;[void]$t::InternetSetOption(0,39,0,0);[void]$t::InternetSetOption(0,37,0,0)`]);
const query = async (n) => ((await run("reg.exe", ["query", KEY, "/v", n])).match(/REG_\w+\s+(.*)/) || [])[1]?.trim();
const add = (n, t, d) => run("reg.exe", ["add", KEY, "/v", n, "/t", t, "/d", d, "/f"]);
const services = async () => (await run("networksetup", ["-listallnetworkservices"])).split("\n").slice(1).map((x) => x.trim()).filter((x) => x && !x.startsWith("*"));
const TYPES = ["webproxy", "securewebproxy", "socksfirewallproxy"];

exports.set = async (port, file) => {
  const first = !fs.existsSync(file);
  if (process.platform === "win32") {
    if (first) fs.writeFileSync(file, JSON.stringify({ on: await query("ProxyEnable"), server: await query("ProxyServer"), skip: await query("ProxyOverride") }));
    await add("ProxyServer", "REG_SZ", "127.0.0.1:" + port); await add("ProxyOverride", "REG_SZ", "localhost;127.*;10.*;172.16.*;192.168.*;<local>"); await add("ProxyEnable", "REG_DWORD", "1"); await poke();
  } else if (process.platform === "darwin") {
    const l = await services(), old = [];
    if (first) { for (const s of l) for (const t of TYPES) { const o = await run("networksetup", ["-get" + t, s]), g = (k) => (o.match(new RegExp("^" + k + ": (.*)$", "m")) || [])[1] || ""; old.push([s, t, g("Enabled") === "Yes", g("Server"), g("Port")]); } fs.writeFileSync(file, JSON.stringify(old)); }
    for (const s of l) for (const t of TYPES) await run("networksetup", ["-set" + t, s, "127.0.0.1", String(port)]);
  }
};
exports.restore = async (file) => {
  if (!fs.existsSync(file)) return;
  let o; try { o = JSON.parse(fs.readFileSync(file, "utf8")); } catch { o = null; }
  if (process.platform === "win32") {
    const on = o && /1$/.test(o.on || "") && o.server;
    if (on) await add("ProxyServer", "REG_SZ", o.server); else await run("reg.exe", ["delete", KEY, "/v", "ProxyServer", "/f"]);
    if (o?.skip) await add("ProxyOverride", "REG_SZ", o.skip); else await run("reg.exe", ["delete", KEY, "/v", "ProxyOverride", "/f"]);
    await add("ProxyEnable", "REG_DWORD", on ? "1" : "0"); await poke();
  } else if (process.platform === "darwin") {
    for (const s of await services()) for (const t of TYPES) { const p = (o || []).find((x) => x[0] === s && x[1] === t); if (p?.[2] && p[3]) await run("networksetup", ["-set" + t, s, p[3], p[4]]); else await run("networksetup", ["-set" + t + "state", s, "off"]); }
  }
  fs.rmSync(file, { force: true });
};
