// CHROME=... node scripts/banner.mjs   The picture that stands for the app on the home screen of a TV: 320 x 180, at twice the size.
import fs from "node:fs"; import { chromium } from "playwright-core"; import { MARK, WORD } from "../src/mark.js";
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] }), p = await b.newPage({ viewport: { width: 320, height: 180 }, deviceScaleFactor: 2 }), d = (l) => l.map((x) => `<path d="${x}"/>`).join("");
await p.setContent(`<body style="margin:0;width:320px;height:180px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:15px;background:linear-gradient(150deg,#2f7bff,#1450c8);color:#fff"><svg width="74" viewBox="0 0 32 32" fill="#fff">${d(MARK)}</svg><svg width="214" viewBox="0 -1 429 41" fill="#fff">${d(WORD)}</svg>`);
const f = "android/app/src/main/res/drawable-xhdpi/"; fs.mkdirSync(f, { recursive: true }); await p.screenshot({ path: f + "tv_banner.png" }); await b.close();
