// Text and buttons stay readable in every palette.
import test from "node:test"; import assert from "node:assert"; import { LIGHT, DARK, colors } from "../src/palettes.js";
const lum = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }, ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
for (const [name, list, dark] of [["light", LIGHT, false], ["dark", DARK, true]]) test(name + " palettes", () => {
  assert.equal(new Set(list.map((p) => p.k)).size, list.length);
  for (const p of list) { const { css: c } = colors(p, dark); if (!c) continue; for (const k in c) assert.ok(!/NaN|undefined/.test(c[k]), p.k + " " + k);
    for (const [a, b, min] of [["ink", "page", 10], ["ink", "well", 9], ["mute", "well", 4.5], ["mute", "card", 4.5], ["on", "deep", 4.5], ["on", "blue", 3], ["blue", "card", 3], ["ghost", "sheet", 3]]) assert.ok(ratio(c[a], c[b]) >= min, `${p.k}: ${a} on ${b} is ${ratio(c[a], c[b]).toFixed(2)}`); }
});
