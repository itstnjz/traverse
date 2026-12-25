// The loading screen: a line crosses, opens into the mark, its facets fold open, and the name rises under it. Everything
// moves by transform and opacity only, so it stays smooth while the app behind it is still starting. The motion is in app.css.
import { MARK, GAPS, WORD, MAKER } from "./mark.js";
const svg = (c, d, box = "0 0 32 32", x = "") => `<svg class="${c}" viewBox="${box}"${x}>${d.map((p) => `<path d="${p}"/>`).join("")}</svg>`;
/** Where a facet folds away to: its square corner, in percent of the field. */
const at = (d) => { const [x, y] = d.match(/M([\d.]+) ([\d.]+)/).slice(1).map((v) => +(v / 0.32).toFixed(2)); return `${x}% ${y}%`; };
const gap = (d, i) => `<svg class="g" viewBox="0 0 32 32" style="transform-origin:${at(d)};--i:${[2, 1, 0, 5, 4, 3][i]}"><path d="${d}"/></svg>`;
export const boot = `<div id="boot" aria-hidden="true" dir="ltr"><div class="bm"><i class="bl"></i><div class="bu">${svg("", [MARK[0], ...MARK.slice(2)])}${GAPS.slice(0, 3).map(gap).join("")}</div><div class="bd">${svg("", [MARK[1]])}${GAPS.slice(3).map((d, i) => gap(d, i + 3)).join("")}</div><div class="bs"><i></i></div></div><div class="bw">${WORD.map((d, i) => svg("", [d], "0 -1 429 41", ` style="--i:${i}"`)).join("")}</div><div class="bb"><span>by</span>${svg("", MAKER, "0 -1 427 41")}</div></div>`;
/** The shape that the light passes over, as a mask for the style sheet. */
export const mask = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${MARK.map((p) => `<path d="${p}"/>`).join("")}</svg>`)}")`;
