// Turns Natural Earth outlines (public domain) into one small path per country: src/maps.json
import fs from "node:fs"; import { createRequire } from "node:module"; import { feature } from "topojson-client";
const req = createRequire(import.meta.url), T = req("world-atlas/countries-50m.json"), iso = req("i18n-iso-countries/codes.json"), id = Object.fromEntries(iso.map((c) => [c[2], c[0]]));
const area = (r) => { let a = 0; for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return Math.abs(a / 2); };
const box = (r) => r.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [999, 999, -999, -999]);
// Douglas-Peucker
const simple = (p, e) => { if (p.length < 3) return p; let m = 0, k = 0; const [a, b] = [p[0], p[p.length - 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let i = 1; i < p.length - 1; i++) { const d = L ? Math.abs((b[0] - a[0]) * (a[1] - p[i][1]) - (a[0] - p[i][0]) * (b[1] - a[1])) / L : Math.hypot(p[i][0] - a[0], p[i][1] - a[1]); if (d > m) { m = d; k = i; } } return m > e ? [...simple(p.slice(0, k + 1), e).slice(0, -1), ...simple(p.slice(k), e)] : [a, b]; };
const F = req("world-atlas/countries-10m.json"), fine = new Map(feature(F, F.objects.countries).features.map((f) => [f.id, f])), out = {};
for (let f of feature(T, T.objects.countries).features) {
  if (JSON.stringify(f.geometry || "").length < 500 && fine.get(f.id)?.geometry) f = fine.get(f.id); // city states need the finer outline
  const cc = id[String(f.id).padStart(3, "0")]; if (!cc || !f.geometry) continue;
  let rings = (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates).map((p) => p[0]);
  if (cc === "RU" || cc === "FJ") rings = rings.map((r) => r.map(([x, y]) => [x < 0 ? x + 360 : x, y]));
  if (cc === "US") rings = rings.filter((r) => box(r)[3] < 50 && box(r)[2] > -130);
  rings.sort((a, b) => area(b) - area(a)); const main = box(rings[0]), reach = Math.hypot(main[2] - main[0], main[3] - main[1]) * 0.45;
  // Far-away territories would shrink the shape people recognise.
  rings = rings.filter((r) => { const b = box(r); return area(r) > area(rings[0]) * 0.004 && Math.max(b[0] - main[2], main[0] - b[2], 0) < reach && Math.max(b[1] - main[3], main[1] - b[3], 0) < reach; });
  const all = box(rings.flat()), k = Math.cos((((all[1] + all[3]) / 2) * Math.PI) / 180), w = (all[2] - all[0]) * k, h = all[3] - all[1], s = 100 / Math.max(w, h), ox = (100 - w * s) / 2, oy = (100 - h * s) / 2;
  out[cc] = rings.map((r) => { const half = r.length >> 1, q = r.map(([x, y]) => [(x - all[0]) * k * s + ox, (all[3] - y) * s + oy]), z = [...simple(q.slice(0, half + 1), 0.55).slice(0, -1), ...simple(q.slice(half), 0.55)]; return z.length < 4 ? "" : "M" + z.map(([x, y]) => +x.toFixed(1) + " " + +y.toFixed(1)).join("L") + "z"; }).join("");
}
fs.writeFileSync("src/maps.json", JSON.stringify(out)); console.log(Object.keys(out).length, "countries", Math.round(fs.statSync("src/maps.json").size / 1024) + " KB");
