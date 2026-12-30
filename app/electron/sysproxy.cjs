// Points Windows or macOS at the local proxy, and puts the person's own settings back afterwards.
const { execFile } = require("node:child_process"), fs = require("node:fs");
const run = (f, a) => new Promise((r) => execFile(f, a, { windowsHide: true, timeout: 15000 }, (e, o) => r(e ? "" : String(o))));
const KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings";
/** Tells running programs about the change. The small update program does it at once; a script needs a second or two. */
const quick = () => { const f = require("node:path").join(process.resourcesPath || "", "bin/acclinevpn-apply.exe"); return fs.existsSync(f) ? new Promise((r) => execFile(f, ["-refresh"], { windowsHide: true, timeout: 5000 }, (e) => r(!e))) : false; };
const poke = async () => (await quick()) || run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `$s='[DllImport("wininet.dll")]public static extern bool InternetSetOption(IntPtr h,int o,IntPtr b,int l);';$t=Add-Type -MemberDefinition $s -Name W -Namespace N -PassThru;[void]$t::InternetSetOption(0,39,0,0);[void]$t::InternetSetOption(0,37,0,0)`]);
const query = async (n) => ((await run("reg.exe", ["query", KEY, "/v", n])).match(/REG_\w+\s+(.*)/) || [])[1]?.trim();
const add = (n, t, d) => run("reg.exe", ["add", KEY, "/v", n, "/t", t, "/d", d, "/f"]);
const services = async () => (await run("networksetup", ["-listallnetworkservices"])).split("\n").slice(1).map((x) => x.trim()).filter((x) => x && !x.startsWith("*"));
const TYPES = ["webproxy", "securewebproxy", "socksfirewallproxy"];

/* Linux: GNOME and the desktops built on it keep the setting in gsettings, KDE in its own file. Values are kept as text
   in the form that each tool prints, so they go back exactly as they were. */
const G = "org.gnome.system.proxy", GKEYS = [["", "mode"], ["", "ignore-hosts"], ...["http", "https", "socks"].flatMap((t) => [["." + t, "host"], ["." + t, "port"]])];
const kde = () => /kde/i.test(process.env.XDG_CURRENT_DESKTOP || ""), KKEYS = ["ProxyType", "httpProxy", "httpsProxy", "socksProxy", "NoProxyFor"];
const kfile = ["--file", "kioslaverc", "--group", "Proxy Settings", "--key"];
const ktool = async (n) => ((await run("kwriteconfig6", ["--help"])) ? n + "6" : n + "5");
const ktell = () => run("dbus-send", ["--type=signal", "/KIO/Scheduler", "org.kde.KIO.Scheduler.reparseSlaveConfiguration", "string:"]);
const linux = {
  async read() {
    const g = []; for (const [s, k] of GKEYS) g.push((await run("gsettings", ["get", G + s, k])).trim());
    let k = null; if (kde()) { const r = await ktool("kreadconfig"); k = []; for (const n of KKEYS) k.push((await run(r, [...kfile, n])).replace(/\n$/, "")); }
    return { g, k };
  },
  async set(port) {
    for (const t of ["http", "https", "socks"]) { await run("gsettings", ["set", G + "." + t, "host", "127.0.0.1"]); await run("gsettings", ["set", G + "." + t, "port", String(port)]); }
    await run("gsettings", ["set", G, "ignore-hosts", "['localhost', '127.0.0.0/8', '::1', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '*.local']"]); await run("gsettings", ["set", G, "mode", "'manual'"]);
    if (kde()) { const w = await ktool("kwriteconfig"), v = ["1", "http://127.0.0.1 " + port, "http://127.0.0.1 " + port, "socks://127.0.0.1 " + port, "localhost,127.0.0.0/8,::1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,.local"]; for (let i = 0; i < KKEYS.length; i++) await run(w, [...kfile, KKEYS[i], v[i]]); await ktell(); }
  },
  async restore(o) {
    // Without what was there before, or when it pointed at a program on this computer that is gone, the proxy is switched off.
    const g = o?.g, mine = g && g[0] === "'manual'" && /127\.|localhost/.test(g[2]) && !(await open("127.0.0.1:" + g[3]));
    if (g?.[0] && !mine) { for (let i = GKEYS.length - 1; i >= 0; i--) if (g[i]) await run("gsettings", ["set", G + GKEYS[i][0], GKEYS[i][1], g[i]]); }
    else await run("gsettings", ["set", G, "mode", "'none'"]);
    if (kde()) { const w = await ktool("kwriteconfig"); for (let i = 0; i < KKEYS.length; i++) await run(w, [...kfile, KKEYS[i], o?.k?.[i] ?? (i ? "" : "0")]); await ktell(); }
  },
};

const here = (s) => /(^|[=/;])(127\.|localhost|\[?::1)/i.test(s || "");
const open = (s) => new Promise((ok) => { const m = /(?:^|[=/;])(127[\d.]*|localhost|\[::1\]):(\d+)/i.exec(s || ""); if (!m) return ok(true); const c = require("node:net").connect({ host: m[1].replace(/[[\]]/g, ""), port: +m[2] }), end = (v) => { c.destroy(); ok(v); }; c.setTimeout(700, () => end(false)); c.once("connect", () => end(true)); c.once("error", () => end(false)); });
const keep = async (file) => { if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify({ ...Object.fromEntries(await Promise.all([["on", "ProxyEnable"], ["server", "ProxyServer"], ["skip", "ProxyOverride"], ["pac", "AutoConfigURL"]].map(async ([k, n]) => [k, await query(n)]))) })); };
const drop = (n) => run("reg.exe", ["delete", KEY, "/v", n, "/f"]);

/** Before the whole computer is covered: another VPN program's own proxy on this computer, often long gone, would still catch every browser. */
exports.clear = async (file) => {
  if (process.platform === "win32") {
    const on = /1$/.test((await query("ProxyEnable")) || "") && here(await query("ProxyServer")), pac = here(await query("AutoConfigURL")); if (!on && !pac) return;
    await keep(file); if (on) await add("ProxyEnable", "REG_DWORD", "0"); if (pac) await drop("AutoConfigURL"); await poke();
  } else if (process.platform === "linux") {
    const now = await linux.read(); if (now.g[0] !== "'manual'" || !/127\.|localhost/.test(now.g[2] || "")) return;
    if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify(now));
    await run("gsettings", ["set", G, "mode", "'none'"]);
  }
};
exports.set = async (port, file) => {
  const first = !fs.existsSync(file);
  if (process.platform === "win32") {
    await keep(file); if (await query("AutoConfigURL")) await drop("AutoConfigURL"); // a proxy script would win over what is set here
    await Promise.all([add("ProxyServer", "REG_SZ", "127.0.0.1:" + port), add("ProxyOverride", "REG_SZ", "localhost;127.*;10.*;172.16.*;192.168.*;<local>")]); await add("ProxyEnable", "REG_DWORD", "1"); await poke();
  } else if (process.platform === "darwin") {
    const l = await services(), old = [];
    if (first) { const got = await Promise.all(l.flatMap((s) => TYPES.map((t) => run("networksetup", ["-get" + t, s])))); let i = 0; for (const s of l) for (const t of TYPES) { const o = got[i++], g = (k) => (o.match(new RegExp("^" + k + ": (.*)$", "m")) || [])[1] || ""; old.push([s, t, g("Enabled") === "Yes", g("Server"), g("Port")]); } fs.writeFileSync(file, JSON.stringify(old)); }
    for (const s of l) for (const t of TYPES) await run("networksetup", ["-set" + t, s, "127.0.0.1", String(port)]);
  } else if (process.platform === "linux") {
    if (first) fs.writeFileSync(file, JSON.stringify(await linux.read()));
    await linux.set(port);
  }
};
exports.restore = async (file) => {
  if (!fs.existsSync(file)) return;
  let o; try { o = JSON.parse(fs.readFileSync(file, "utf8")); } catch { o = null; }
  if (process.platform === "win32") {
    const on = o && /1$/.test(o.on || "") && o.server && (await open(o.server)); // a program that is gone must not get the browsers back
    if (o?.pac && (await open(o.pac))) await add("AutoConfigURL", "REG_SZ", o.pac);
    if (on) await add("ProxyServer", "REG_SZ", o.server); else await run("reg.exe", ["delete", KEY, "/v", "ProxyServer", "/f"]);
    if (o?.skip) await add("ProxyOverride", "REG_SZ", o.skip); else await run("reg.exe", ["delete", KEY, "/v", "ProxyOverride", "/f"]);
    await add("ProxyEnable", "REG_DWORD", on ? "1" : "0"); await poke();
  } else if (process.platform === "darwin") {
    for (const s of await services()) for (const t of TYPES) { const p = (o || []).find((x) => x[0] === s && x[1] === t); if (p?.[2] && p[3]) await run("networksetup", ["-set" + t, s, p[3], p[4]]); else await run("networksetup", ["-set" + t + "state", s, "off"]); }
  } else if (process.platform === "linux") await linux.restore(o);
  fs.rmSync(file, { force: true });
};
