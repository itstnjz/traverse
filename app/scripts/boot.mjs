// node scripts/boot.mjs   Puts the loading screen and the small icons, drawn from src/mark.js and src/boot.js, into the pages of the panel.
import fs from "node:fs"; import { boot } from "../src/boot.js"; import { SMALL } from "../src/mark.js";
const put = (f, re, x) => { const s = fs.readFileSync(f, "utf8"), n = s.replace(re, () => x); if (!re.test(s)) throw new Error(f); if (n !== s) fs.writeFileSync(f, n); }, W = new URL("../../web/", import.meta.url).pathname;
const icon = (bg, r) => `rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 48 48'%3E%3Crect width='48' height='48' rx='${r}' fill='%23${bg}'/%3E%3Cg fill='%23fff' transform='translate(5.600 5.300) scale(1.15)'%3E${SMALL.map((d) => `%3Cpath d='${d}'/%3E`).join("")}%3C/g%3E%3C/svg%3E">`;
put(W + "home.html", /<div id="boot".*(?=\n)/, boot); put(W + "user.html", /rel="icon" href="[^"]*">/, icon("1a76f0", 12)); put(W + "src/index.html", /rel="icon" href="[^"]*">/, icon("0a1220", 11));
