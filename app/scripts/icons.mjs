// node scripts/icons.mjs   Writes the Android launcher icon of every palette, and their entries in the manifest.
// Run it again after a change in palettes.js. Needs playwright-core and Chromium (CHROME) for the pictures of Android 7.
import fs from "node:fs"; import { buildSync } from "esbuild"; import { chromium } from "playwright-core"; import { LIGHT, DARK, iconOf } from "../src/palettes.js";
const res = "android/app/src/main/res/", M = "android/app/src/main/AndroidManifest.xml", list = [...LIGHT, ...DARK].map((p) => p.k).filter((k) => k !== "sky"), X = '<?xml version="1.0" encoding="utf-8"?>\n';
const PATH = "M1.5,5h9.4l-2.07,6.8H1.5zM14.2,5h7.2l-7,23H7.2zM24.7,5H31l-2.07,6.8h-6.3z", mark = (c) => `${X}<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">\n    <group android:translateX="31.6" android:translateY="30.6" android:scaleX="1.4" android:scaleY="1.4">\n        <path android:fillColor="${c}" android:pathData="${PATH}" />\n    </group>\n</vector>\n`;
const circle = (r, a, c) => `    <path android:fillColor="${c}" android:fillAlpha="${a}" android:pathData="M54,${92 - r}a${r},${r} 0,1 0,0.01 0z" />\n`;
const code = buildSync({ entryPoints: ["src/card.js"], bundle: true, format: "iife", globalName: "C", write: false }).outputFiles[0].text;
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] }), p = await b.newPage(); await p.addScriptTag({ content: code });
fs.mkdirSync(res + "mipmap-xxhdpi", { recursive: true });
for (const k of list) {
  const [a, m, c, glow, ink] = iconOf(k);
  fs.writeFileSync(res + `drawable/ic_bg_${k}.xml`, `${X}<vector xmlns:android="http://schemas.android.com/apk/res/android" xmlns:aapt="http://schemas.android.com/aapt" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">\n    <path android:pathData="M0,0h108v108H0z">\n        <aapt:attr name="android:fillColor"><gradient android:type="linear" android:startX="18" android:startY="18" android:endX="90" android:endY="90" android:startColor="${a}" android:centerColor="${m}" android:endColor="${c}" /></aapt:attr>\n    </path>\n${circle(61, 0.16, glow)}${circle(40, 0.2, glow)}</vector>\n`);
  if (ink !== "#ffffff") fs.writeFileSync(res + `drawable/ic_mark_${k}.xml`, mark(ink));
  fs.writeFileSync(res + `mipmap-anydpi-v26/ic_p_${k}.xml`, `${X}<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@drawable/ic_bg_${k}" />\n    <foreground android:drawable="@drawable/ic_mark${ink === "#ffffff" ? "" : "_" + k}" />\n    <monochrome android:drawable="@drawable/ic_mark" />\n</adaptive-icon>\n`);
  fs.writeFileSync(res + `mipmap-xxhdpi/ic_p_${k}.png`, Buffer.from(await p.evaluate((k) => C.paintIcon(k, 144).toDataURL("image/png").split(",")[1], k), "base64"));
}
await b.close();
const entry = (n, icon, on) => `        <activity-alias android:name=".${n}" android:targetActivity=".AppActivity" android:enabled="${on}" android:exported="true" android:label="@string/title_activity_main" android:icon="@mipmap/${icon}">\n            <intent-filter>\n                <action android:name="android.intent.action.MAIN" />\n                <category android:name="android.intent.category.LAUNCHER" />\n            </intent-filter>\n        </activity-alias>\n`;
const s = fs.readFileSync(M, "utf8"), i = s.indexOf("scripts/icons.mjs -->\n") + 22, j = s.indexOf("        <!-- /icons -->");
fs.writeFileSync(M, s.slice(0, i) + entry("MainActivity", "ic_launcher", true) + list.map((k) => entry("Icon_" + k, "ic_p_" + k, false)).join("") + s.slice(j)); console.log(list.length + " icons");
