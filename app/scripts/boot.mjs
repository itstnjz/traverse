// node scripts/boot.mjs   Puts the loading screen from src/boot.js, and the app's icon for the browser's tab into the pages of the panel.
import fs from "node:fs"; import { fileURLToPath } from "node:url"; import { boot } from "../src/boot.js"; import { TAB } from "../../web/src/icon.js";
const put = (f, re, x) => { const s = fs.readFileSync(f, "utf8"), n = s.replace(re, () => x); if (!re.test(s)) throw new Error(f); if (n !== s) fs.writeFileSync(f, n); }, W = fileURLToPath(new URL("../../web/", import.meta.url));
const tab = `rel="icon" type="image/png" href="${TAB}">`, re = /rel="icon"[^>]*>/;
put(W + "home.html", /<div id="boot".*(?=\r?\n)/, boot); put(W + "user.html", re, `rel="icon" type="image/png" href="icon.png">`); put(W + "src/index.html", re, tab);
