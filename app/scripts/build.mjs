// node scripts/build.mjs        -> www (Android, Windows, Mac)
// node scripts/build.mjs test   -> www-test (iPhone and web speed test, no VPN code)
import { build } from "esbuild"; import fs from "node:fs"; import "./maps.mjs";
const test = process.argv[2] === "test", out = test ? "www-test" : "www", fonts = "node_modules/@fontsource-variable/";
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out + "/flags", { recursive: true });
await build({ entryPoints: [test ? "src/test.jsx" : "src/app.jsx"], bundle: true, minify: true, target: ["es2020", "safari15"], jsxFactory: "h", jsxFragment: "Fragment", outfile: out + "/app.js", define: { __VERSION__: JSON.stringify(JSON.parse(fs.readFileSync("package.json")).version) }, logLevel: "warning" });
await build({ entryPoints: ["src/app.css"], minify: true, bundle: true, external: ["*.woff2"], target: ["chrome90", "safari15"], outfile: out + "/app.css", logLevel: "warning" });
fs.copyFileSync(fonts + "onest/files/onest-latin-wght-normal.woff2", out + "/onest.woff2"); fs.copyFileSync(fonts + "vazirmatn/files/vazirmatn-arabic-wght-normal.woff2", out + "/vazir.woff2");
for (const f of fs.readdirSync("assets")) if (/\.(png|svg)$/.test(f)) fs.copyFileSync("assets/" + f, out + "/" + f);
if (!test) {
  await build({ entryPoints: ["src/tray.jsx"], bundle: true, minify: true, target: ["chrome120"], jsxFactory: "h", jsxFragment: "Fragment", outfile: out + "/tray.js", logLevel: "warning" }); await build({ entryPoints: ["src/tray.css"], minify: true, bundle: true, external: ["*.woff2"], target: ["chrome120"], outfile: out + "/tray.css", logLevel: "warning" });
  fs.writeFileSync(out + "/tray.html", `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline'"><title>Traverse</title><link rel="stylesheet" href="tray.css"></head><body><div id="app"></div><script src="tray.js"></script></body></html>`);
}
if (!test) for (const f of fs.readdirSync("node_modules/country-flag-icons/1x1")) if (/^[A-Z]{2}\.svg$/.test(f)) fs.copyFileSync("node_modules/country-flag-icons/1x1/" + f, out + "/flags/" + f);
const name = test ? "Traverse Speed" : "Traverse";
fs.writeFileSync(out + "/index.html", `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,user-scalable=no"><meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://speed.cloudflare.com"><meta name="theme-color" content="#f7fafd"><meta name="color-scheme" content="light dark"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="default"><meta name="apple-mobile-web-app-title" content="${name}"><title>${name}</title><link rel="icon" href="icon.png"><link rel="apple-touch-icon" href="icon.png">${test ? '<link rel="manifest" href="manifest.webmanifest">' : ""}<link rel="stylesheet" href="app.css"></head><body><div id="app"></div><script src="app.js"></script></body></html>`);
if (test) fs.writeFileSync(out + "/manifest.webmanifest", JSON.stringify({ name, short_name: "Speed", start_url: "./", display: "standalone", background_color: "#f7fafd", theme_color: "#f7fafd", icons: [{ src: "icon.png", sizes: "1024x1024", type: "image/png" }] }));
console.log(out, Math.round(fs.statSync(out + "/app.js").size / 1024) + " KB");
