// node scripts/icons.mjs   Writes the Android launcher icon of every palette, and their entries in the manifest.
// Run it again after a change in palettes.js. Needs playwright-core and Chromium (CHROME) for the pictures of Android 7.
import fs from "node:fs"; import { buildSync } from "esbuild"; import { chromium } from "playwright-core"; import { MARK, SMALL } from "../src/mark.js"; import { LIGHT, DARK } from "../src/palettes.js";
const res = "android/app/src/main/res/", M = "android/app/src/main/AndroidManifest.xml", list = [...LIGHT, ...DARK].map((p) => p.k).filter((k) => k !== "sky"), X = '<?xml version="1.0" encoding="utf-8"?>\n';
const mark = (c, x, y, k, n = 108, M = MARK) => `${X}<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="${n}dp" android:height="${n}dp" android:viewportWidth="${n}" android:viewportHeight="${n}">\n    <group android:translateX="${x}" android:translateY="${y}" android:scaleX="${k}" android:scaleY="${k}">\n${M.map((d) => `        <path android:fillColor="${c}" android:pathData="${d}" />\n`).join("")}    </group>\n</vector>\n`;
const code = buildSync({ entryPoints: ["src/card.js"], bundle: true, format: "iife", globalName: "C", write: false }).outputFiles[0].text;
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] }), p = await b.newPage(); await p.addScriptTag({ content: code });
const pic = (f, k, n, o, type = "png") => p.evaluate(([k, n, o, t]) => C.paintIcon(k, n, o).toDataURL("image/" + t, 0.92).split(",")[1], [k, n, o, type]).then((x) => { fs.mkdirSync(f.replace(/[^/]+$/, ""), { recursive: true }); fs.writeFileSync(f, Buffer.from(x, "base64")); });
fs.writeFileSync(res + "drawable/ic_mark.xml", mark("#FFFFFF", 30.2, 30.2, 1.47)); fs.writeFileSync(res + "drawable/ic_stat.xml", mark("#FFFFFF", 0.5, 0.4, 0.71, 24, SMALL));
// Android shows this for a moment before the app draws anything. It is empty, so the logo's own animation begins on a clear page.
fs.writeFileSync(res + "drawable/ic_splash.xml", mark("#00000000", 30.2, 30.2, 1.47, 108, ["M0 0h1v1H0z"]));
for (const k of ["sky", ...list]) {
  const n = k === "sky" ? "launcher" : "p_" + k;
  for (const [l, layer] of [["b", "back"], ["f", "mark"]]) await pic(res + `mipmap-xxxhdpi/ic_${l}_${k}.webp`, k, 432, { layer, inset: 1 / 6 }, "webp");
  const xml = `${X}<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@mipmap/ic_b_${k}" />\n    <foreground android:drawable="@mipmap/ic_f_${k}" />\n    <monochrome android:drawable="@drawable/ic_mark" />\n</adaptive-icon>\n`;
  fs.writeFileSync(res + `mipmap-anydpi-v26/ic_${n}.xml`, xml); await pic(res + `mipmap-xxhdpi/ic_${n}.png`, k, 144, {});
}
fs.writeFileSync(res + "mipmap-anydpi-v26/ic_launcher_round.xml", fs.readFileSync(res + "mipmap-anydpi-v26/ic_launcher.xml"));
for (const [d, n] of [["m", 48], ["h", 72], ["xh", 96], ["xxh", 144], ["xxxh", 192]]) { await pic(res + `mipmap-${d}dpi/ic_launcher.png`, "sky", n, {}); await pic(res + `mipmap-${d}dpi/ic_launcher_round.png`, "sky", n, { round: 0.5 }); }
// The installers: Windows shows the shape as it is, a Mac expects an empty edge around it.
await pic("assets/icon.png", "sky", 1024, {}); await pic("assets/icon-mac.png", "sky", 1024, { margin: 0.098 });
// The iPhone's Home Screen icon in every palette, square, because iOS rounds it itself.
const H = "../web/home-icons/"; fs.rmSync(H, { recursive: true, force: true }); for (const k of ["sky", ...list]) await pic(H + k + ".png", k, 180, { round: 0 });
// The website shows the very same picture: in the browser's tab, beside the name and at the download. It is part of the page,
// so nobody keeps seeing an older one that the browser has put aside.
const data = (n) => p.evaluate((n) => C.paintIcon("sky", n, {}).toDataURL("image/png"), n);
fs.writeFileSync("../web/src/icon.js", `// Written by app/scripts/icons.mjs: the app's icon.\nexport const ICON = "${await data(128)}";\n// Smaller, for the tab. scripts/boot.mjs puts it into the pages.\nexport const TAB = "${await data(64)}";\n`);
await b.close();
const entry = (n, icon, on) => `        <activity-alias android:name=".${n}" android:targetActivity=".AppActivity" android:enabled="${on}" android:exported="true" android:label="@string/title_activity_main" android:icon="@mipmap/${icon}">\n            <intent-filter>\n                <action android:name="android.intent.action.MAIN" />\n                <category android:name="android.intent.category.LAUNCHER" />\n            </intent-filter>\n        </activity-alias>\n`;
const s = fs.readFileSync(M, "utf8"), i = s.indexOf("scripts/icons.mjs -->\n") + 22, j = s.indexOf("        <!-- /icons -->");
fs.writeFileSync(M, s.slice(0, i) + entry("MainActivity", "ic_launcher", true) + list.map((k) => entry("Icon_" + k, "ic_p_" + k, false)).join("") + s.slice(j)); console.log(list.length + " icons");
