// node scripts/build.mjs        -> www (Android, Windows, Mac)
// node scripts/build.mjs test   -> www-test (iPhone and web speed test, no VPN code)
import { build } from "esbuild"; import fs from "node:fs"; import "./maps.mjs"; import { boot } from "../src/boot.js";
const test = process.argv[2] === "test", out = test ? "www-test" : "www", fonts = "node_modules/@fontsource-variable/";
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out + "/flags", { recursive: true });
await build({ entryPoints: [test ? "src/test.jsx" : "src/app.jsx"], bundle: true, minify: true, target: ["chrome74", "safari15"], jsxFactory: "h", jsxFragment: "Fragment", outfile: out + "/app.js", define: { __SUPPORT__: (() => { try { const x = JSON.parse(fs.readFileSync("support.json")); return x.links?.length ? JSON.stringify(x) : "null"; } catch { return "null"; } })(), __VERSION__: JSON.stringify(JSON.parse(fs.readFileSync("package.json")).version) }, logLevel: "warning" });
await build({ entryPoints: ["src/app.css"], minify: true, bundle: true, external: ["*.woff2"], target: ["chrome74", "safari15"], outfile: out + "/app.css", logLevel: "warning" });
fs.copyFileSync(fonts + "vazirmatn/files/vazirmatn-arabic-wght-normal.woff2", out + "/vazir.woff2"); fs.copyFileSync(fonts + "inter/files/inter-latin-opsz-normal.woff2", out + "/inter.woff2");
// Kalameh is a licensed font, so it is not in this repository. Put its files (any weights, or the variable one) into app/fonts
// and Persian is set in it; without them Vazirmatn is used.
const W = { thin: 100, extralight: 200, ultralight: 200, light: 300, regular: 400, medium: 500, semibold: 600, demibold: 600, extrabold: 800, ultrabold: 800, bold: 700, extrablack: 950, black: 900, heavy: 900 }, own = !test && fs.existsSync("fonts") ? fs.readdirSync("fonts").filter((f) => /kalame/i.test(f) && /\.(woff2|woff|ttf|otf)$/i.test(f)) : [];
const faces = own.map((f) => { const n = f.toLowerCase().replace(/[^a-z]/g, ""), w = /(vf|variable|wght)/.test(n) ? "100 900" : Object.entries(W).find(([k]) => n.includes(k))?.[1] || 400, e = f.split(".").pop().toLowerCase(), to = "kalameh-" + String(w).replace(" ", "-") + "." + e; fs.copyFileSync("fonts/" + f, out + "/" + to); return `@font-face{font-family:Kalameh;src:url(./${to}) format("${{ ttf: "truetype", otf: "opentype" }[e] || e}");font-weight:${w};font-display:block;unicode-range:U+0600-06FF,U+0750-077F,U+200C-200E,U+2010-2011,U+FB50-FDFF,U+FE80-FEFC}`; }).join("");
if (faces) console.log("Kalameh:", own.join(", "));
for (const f of fs.readdirSync("assets")) if (/\.(png|svg)$/.test(f)) fs.copyFileSync("assets/" + f, out + "/" + f);
if (!test) {
  fs.cpSync("assets/earth", out + "/earth", { recursive: true });
  await build({ entryPoints: ["src/tray.jsx"], bundle: true, minify: true, target: ["chrome120"], jsxFactory: "h", jsxFragment: "Fragment", outfile: out + "/tray.js", logLevel: "warning" }); await build({ entryPoints: ["src/tray.css"], minify: true, bundle: true, external: ["*.woff2"], target: ["chrome120"], outfile: out + "/tray.css", logLevel: "warning" });
  fs.writeFileSync(out + "/tray.html", `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline'"><title>AcclineVPN</title><link rel="stylesheet" href="tray.css"></head><body><div id="app"></div><script src="tray.js"></script></body></html>`);
}
if (!test) for (const f of fs.readdirSync("node_modules/country-flag-icons/1x1")) if (/^[A-Z]{2}\.svg$/.test(f)) fs.copyFileSync("node_modules/country-flag-icons/1x1/" + f, out + "/flags/" + f);
if (faces) for (const f of ["app.css", "tray.css"]) fs.appendFileSync(out + "/" + f, faces);
const name = test ? "AcclineVPN Speed" : "AcclineVPN";
fs.writeFileSync(out + "/index.html", `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,user-scalable=no"><meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://speed.cloudflare.com"><meta name="theme-color" content="#f3f5f8"><meta name="color-scheme" content="light dark"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="default"><meta name="apple-mobile-web-app-title" content="${name}"><title>${name}</title><link rel="icon" href="icon.png"><link rel="apple-touch-icon" href="icon.png">${test ? '<link rel="manifest" href="manifest.webmanifest">' : ""}<link rel="stylesheet" href="app.css"></head><body><div id="app"></div>${test ? "" : boot}<script src="app.js"></script></body></html>`);
if (test) fs.writeFileSync(out + "/manifest.webmanifest", JSON.stringify({ name, short_name: "Speed", start_url: "./", display: "standalone", background_color: "#f3f5f8", theme_color: "#f3f5f8", icons: [{ src: "icon.png", sizes: "1024x1024", type: "image/png" }] }));
if (!test && !process.env.NO_OBFUSCATE) {
  const { obfuscate } = await import("./obf.mjs");
  for (const f of ["app.js", "tray.js"]) { const r = obfuscate(out + "/" + f); console.log("obf", f, Math.round(r.from / 1024) + "\u2192" + Math.round(r.to / 1024) + " KB"); }
}
console.log(out, Math.round(fs.statSync(out + "/app.js").size / 1024) + " KB");
