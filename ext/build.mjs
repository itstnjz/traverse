// node ext/build.mjs: builds the Chrome and Firefox extensions into web/dist/ext, from where the panel serves them.
// Folders to load by hand are left in ext/out. The zips hold no times, so the same source gives the same bytes.
import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib"; import { createRequire } from "node:module";
const root = path.resolve(import.meta.dirname, ".."), here = (...p) => path.join(root, ...p), need = createRequire(here("web/package.json"));
const esbuild = need("esbuild"), version = JSON.parse(fs.readFileSync(here("app/package.json"))).version;
const base = {
  name: "AcclineVPN", version, description: "Browse through your AcclineVPN plan. By Accountor.",
  icons: { 16: "icons/on16.png", 32: "icons/on32.png", 48: "icons/on48.png", 128: "icons/on128.png" },
};
const button = { default_popup: "popup.html", default_title: "AcclineVPN", default_icon: { 16: "icons/off16.png", 32: "icons/off32.png" } };
const manifest = {
  chrome: { manifest_version: 3, ...base, minimum_chrome_version: "110", action: button, background: { service_worker: "bg.js" },
    permissions: ["proxy", "storage", "alarms", "privacy", "clipboardRead", "webRequest", "webRequestAuthProvider"], host_permissions: ["<all_urls>"] },
  firefox: { manifest_version: 2, ...base, browser_action: button, background: { scripts: ["bg.js"] },
    permissions: ["proxy", "storage", "alarms", "privacy", "clipboardRead", "webRequest", "webRequestBlocking", "<all_urls>"],
    browser_specific_settings: { gecko: { id: "vpn@accountor.ac", update_url: "https://raw.githubusercontent.com/itstnjz/traverse/ext-signed/updates.json", strict_min_version: "115.0", data_collection_permissions: { required: ["none"] } } } },
};

const table = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = -1; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function zip(files) {
  const body = [], dir = []; let at = 0;
  for (const [name, data] of files) {
    const packed = zlib.deflateRawSync(data, { level: 9 }), n = Buffer.from(name), head = Buffer.alloc(30), entry = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(8, 8); head.writeUInt16LE(0x21, 12);
    head.writeUInt32LE(crc(data), 14); head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(n.length, 26);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); head.copy(entry, 6, 4, 30); entry.writeUInt32LE(at, 42);
    body.push(head, n, packed); dir.push(entry, n); at += 30 + n.length + packed.length;
  }
  const d = Buffer.concat(dir), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(d.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...body, d, end]);
}

// The window shows the screens of the app (app/src), with ext/src/bridge.js in the place of the app's own bridge.
const web = here("web"), swap = { name: "bridge", setup(b) { b.onResolve({ filter: /\/bridge\.js$/ }, () => ({ path: here("ext/src/bridge.js") })); } };
const code = async (file) => Buffer.from((await esbuild.build({ entryPoints: [here("ext/src", file)], absWorkingDir: web, bundle: true, minify: true, format: "iife", target: ["chrome110", "firefox115"], charset: "utf8", write: false, legalComments: "none",
  jsxFactory: "h", jsxFragment: "Fragment", plugins: [swap], alias: { preact: "preact-app", jsqr: "./src/no-scan.js", "qrcode-generator": "./src/no-scan.js" }, define: { __VERSION__: JSON.stringify(version), __SUPPORT__: "null" } })).outputFiles[0].contents);
// A browser allows a window of 600 pixels at most. So the app is laid out at the size it has on a computer, less the row of
// buttons that a browser has no use for, and shown a little smaller. Rules for small screens are decided here, for the app's own size.
const W = 384, H = 662, K = 600 / H, wide = { width: W, height: 724 };
const settle = (css) => css.replace(/@media\s*([^{]+)\{/g, (all, q) => {
  if (!/(min|max)-(width|height)/.test(q)) return all;
  const yes = q.split(",").some((one) => [...one.matchAll(/\(\s*(min|max)-(width|height)\s*:\s*([\d.]+)px\s*\)/g)].every(([, m, side, n]) => (m === "min" ? wide[side] >= +n : wide[side] <= +n)));
  if (/hover|pointer|orientation|prefers|<|>/.test(q)) throw Error("a rule that has to be looked at: " + q);
  return yes ? "@media all{" : "@media not all{";
});
const style = settle((await esbuild.build({ entryPoints: [here("app/src/app.css")], bundle: true, minify: true, external: ["*.woff2"], target: ["chrome110", "firefox115"], write: false })).outputFiles[0].text) + "@supports (-moz-appearance:none){.page:not(.home){scrollbar-width:none;padding-inline-end:20px}}"; // Firefox cannot draw the app's own scroll bar
const page = (head, body) => Buffer.from(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="color-scheme" content="light dark"><title>AcclineVPN</title>${head}</head><body>${body}</body></html>`);
const flags = need.resolve("country-flag-icons/package.json").replace("package.json", "1x1"), fonts = (n) => fs.readFileSync(need.resolve("@fontsource-variable/" + n));
const shared = [
  ["bg.js", await code("bg.js")], ["popup.js", await code("popup.jsx")],
  ["popup.html", page(`<link rel="stylesheet" href="popup.css">`, `<iframe src="app.html" title="AcclineVPN" allow="clipboard-read; clipboard-write"></iframe>`)],
  ["popup.css", Buffer.from(`html,body{margin:0;width:${Math.round(W * K)}px;height:600px;overflow:hidden}iframe{position:absolute;left:0;top:0;border:0;width:${W}px;height:${H}px;transform:scale(${K.toFixed(5)});transform-origin:0 0}`)],
  ["app.html", page(`<link rel="stylesheet" href="app.css">`, `<div id="app"></div><script src="popup.js"></script>`)], ["app.css", Buffer.from(style)],
  ["vazir.woff2", fonts("vazirmatn/files/vazirmatn-arabic-wght-normal.woff2")], ["inter.woff2", fonts("inter/files/inter-latin-opsz-normal.woff2")],
  ...["countries", "earth", "grain"].map((n) => [`earth/${n}.png`, fs.readFileSync(here(`app/assets/earth/${n}.png`))]),
  ...fs.readdirSync(here("ext/icons")).sort().map((f) => ["icons/" + f, fs.readFileSync(here("ext/icons", f))]),
  ...fs.readdirSync(flags).filter((f) => /^[A-Z]{2}\.svg$/.test(f)).sort().map((f) => ["flags/" + f, fs.readFileSync(path.join(flags, f))]),
];
fs.rmSync(here("ext/out"), { recursive: true, force: true }); fs.mkdirSync(here("web/dist/ext"), { recursive: true });
for (const [name, m] of Object.entries(manifest)) {
  const files = [["manifest.json", Buffer.from(JSON.stringify(m, null, 1))], ...shared];
  for (const [f, data] of files) { const to = here("ext/out", name, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, data); }
  fs.writeFileSync(here(`web/dist/ext/acclinevpn-${name}.zip`), zip(files));
  console.log("extension", name, version, fs.statSync(here(`web/dist/ext/acclinevpn-${name}.zip`)).size);
}
// Firefox installs only what Mozilla has signed. The signed file of ext/signed goes to the panel as it is.
const signed = here("ext/signed/acclinevpn.xpi"); if (fs.existsSync(signed)) fs.copyFileSync(signed, here("web/dist/ext/acclinevpn.xpi"));
