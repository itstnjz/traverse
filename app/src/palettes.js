// Every color of the app comes from a palette: one or two hues, turned into all shades with OKLCH, where equal lightness
// looks equally light in every hue. So text stays readable in each of them.
const gam = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const rgb = (L, C, H) => { const a = C * Math.cos((H * Math.PI) / 180), b = C * Math.sin((H * Math.PI) / 180), l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3; return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s]; };
/** The color, with as much of its strength as a screen can show. */
export const ok = (L, C, H) => { let c = rgb(L, C, H); for (let i = 0; i < 40 && c.some((x) => x < -0.0005 || x > 1.0005); i++) c = rgb(L, (C *= 0.94), H); return "#" + c.map((x) => Math.round(255 * gam(Math.min(1, Math.max(0, x)))).toString(16).padStart(2, "0")).join(""); };

//          name        accent, second hue, strength, softness of the background
export const LIGHT = [
  { k: "sky", n: "Sky" }, { k: "lagoon", n: "Lagoon", h: 200, h2: 160, c: 0.12 }, { k: "mint", n: "Mint", h: 165, h2: 125, c: 0.13 }, { k: "meadow", n: "Meadow", h: 138, h2: 100, c: 0.15 }, { k: "honey", n: "Honey", h: 72, h2: 100, c: 0.14 }, { k: "peach", n: "Peach", h: 42, h2: 70, c: 0.16 },
  { k: "coral", n: "Coral", h: 22, h2: 350, c: 0.18 }, { k: "rose", n: "Rose", h: 358, h2: 320, c: 0.18 }, { k: "orchid", n: "Orchid", h: 325, h2: 290, c: 0.18 }, { k: "lavender", n: "Lavender", h: 295, h2: 260, c: 0.17 }, { k: "iris", n: "Iris", h: 272, h2: 230, c: 0.18 }, { k: "paper", n: "Paper", h: 260, h2: 260, c: 0.012 },
];
export const DARK = [
  { k: "midnight", n: "Midnight" }, { k: "emerald", n: "Emerald", h: 172, h2: 185, c: 0.17, L: 0.9, tone: 0.55 }, { k: "ocean", n: "Ocean", h: 222, h2: 195, c: 0.14 }, { k: "forest", n: "Forest", h: 145, h2: 115, c: 0.17 }, { k: "ember", n: "Ember", h: 52, h2: 30, c: 0.16 }, { k: "gold", n: "Gold", h: 88, h2: 65, c: 0.15, L: 0.84 },
  { k: "crimson", n: "Crimson", h: 18, h2: 350, c: 0.18, L: 0.72 }, { k: "sakura", n: "Sakura", h: 355, h2: 320, c: 0.15 }, { k: "nebula", n: "Nebula", h: 315, h2: 280, c: 0.18 }, { k: "violet", n: "Violet", h: 292, h2: 255, c: 0.17, L: 0.75 }, { k: "black", n: "Pure black", h: 240, h2: 210, c: 0.13, black: 1 }, { k: "graphite", n: "Graphite", h: 260, h2: 260, c: 0.008, tone: 0.3 },
];
const two = (a, b, c) => `radial-gradient(120% 110% at 0 0,${a},transparent 72%),radial-gradient(90% 90% at 100% 65%,${b},transparent 76%),${c}`;
const SKY = { light: ["#f7fafd", "#1f8ffb", "#0b6fd6", "#8fc6ff", "#d2fbff", "#7dbcfb", "#0b1524"], dark: ["#080d18", "#4aa8ff", "#7cc4ff", "#0c2a63", "#7fe6ff", "#1458c4", "#eef4ff"] };

/** CSS variables, and the colors of the sky, of one palette. The first of each list is the stylesheet itself. */
export function colors(p, dark) {
  if (p.h === undefined) { const [page, accent, deep, back, rim, mid, ink] = SKY[dark ? "dark" : "light"]; return { css: null, sky: null, page, accent, deep, back, rim, mid, ink, on: dark ? "#03152b" : "#ffffff", card: dark ? "#121b2e" : "#ffffff", mute: dark ? "#93a3bf" : "#66758a" }; }
  const { h, h2, c } = p, g = Math.min(1, c / 0.12), s = (L, C, H = h) => ok(L, C * g * (p.tone ?? 1), H), a = (L, k = 1, H = h) => ok(L, c * k, H), v = {}; let sky;
  if (dark) {
    const b = p.black, L = p.L || 0.78, page = b ? "#000000" : s(0.165, 0.022);
    Object.assign(v, { page, sheet: b ? s(0.13, 0.01) : s(0.2, 0.026), card: b ? s(0.19, 0.016) : s(0.24, 0.032), well: b ? s(0.215, 0.018) : s(0.272, 0.036), well2: s(0.34, 0.044), ink: s(0.965, 0.01), mute: s(0.745, 0.035), ghost: s(0.64, 0.04), blue: a(L), deep: a(Math.max(L, 0.84), 0.85), on: a(0.2, 0.35), knob: s(0.4, 0.05), power: `linear-gradient(${s(0.32, 0.045)},${s(0.215, 0.03)})`, tick: s(0.3, 0.035), "tick-a": a(L - 0.06), "tick-b": a(0.86, 0.8), "tick-c": a(0.75, 0.9, h2), "m-on": a(0.95, 0.35),
      "g-blue": two(a(0.5, 0.85), a(0.48, 0.7, h2), a(0.3, 0.5)), "g-violet": two(a(0.45, 0.8, h2), a(0.42, 0.7, h2 - 25), a(0.28, 0.45, h2)), "g-green": two(a(0.47, 0.75, h - 20), a(0.42, 0.6, h + 20), a(0.29, 0.45, h - 20)), "g-yellow": two(a(0.46, 0.7, h + 28), a(0.4, 0.6, h), a(0.28, 0.42, h + 28)), "g-on": `radial-gradient(130% 90% at 20% 0,${a(0.56, 1)},transparent 78%),linear-gradient(${a(0.42, 0.85)},${a(0.5, 0.8, h2)})` });
    ["violet", "green", "yellow", "blue", "rose"].forEach((n, i) => (v["m-" + n] = a(0.44, 0.55, h + (i - 2) * 16)));
    sky = { off: [s(0.2, 0.026), s(0.235, 0.034), s(0.33, 0.05), page], on: [a(0.3, 0.6), a(0.47, 0.85), a(0.88, 0.75, h2), page], error: ["#3a1524", "#5a1c30", "#f2808c", page] };
    v["--x"] = [a(0.3, 0.6), a(0.88, 0.75, h2), a(0.47, 0.85)];
  } else {
    const page = s(0.982, 0.007);
    Object.assign(v, { page, sheet: "#ffffff", card: "#ffffff", well: s(0.957, 0.016), well2: s(0.918, 0.026), ink: s(0.21, 0.035), mute: s(0.525, 0.035), ghost: s(0.65, 0.035), blue: a(0.64), deep: a(0.52), on: "#ffffff", knob: "#ffffff", power: `linear-gradient(#fff,${s(0.982, 0.008)})`, tick: s(0.905, 0.016), "tick-a": a(0.72), "tick-b": a(0.82, 0.8), "tick-c": a(0.7, 0.9, h2), "m-on": "#ffffff",
      "g-blue": two(a(0.86, 0.6), a(0.95, 0.4, h2), a(0.935, 0.28)), "g-violet": two(a(0.85, 0.55, h2), a(0.93, 0.4, h2 - 25), a(0.93, 0.28, h2)), "g-green": two(a(0.88, 0.6, h - 20), a(0.96, 0.4, h + 20), a(0.945, 0.3, h - 20)), "g-yellow": two(a(0.9, 0.6, h + 28), a(0.94, 0.45, h), a(0.95, 0.3, h + 28)), "g-on": `radial-gradient(130% 90% at 20% 0,${a(0.85, 0.6)},transparent 75%),linear-gradient(${a(0.89, 0.5)},${a(0.96, 0.35, h2)})` });
    ["violet", "green", "yellow", "blue", "rose"].forEach((n, i) => (v["m-" + n] = a(0.865, 0.45, h + (i - 2) * 16)));
    sky = { off: [s(0.925, 0.02), s(0.9, 0.026), s(0.985, 0.006), page], on: [a(0.82, 0.65), a(0.78, 0.75), a(0.965, 0.4, h2), a(0.965, 0.18)], error: ["#ffd3d6", "#ffbcc2", "#fff0ee", page] };
    v["--x"] = [a(0.82, 0.65), a(0.965, 0.4, h2), a(0.78, 0.75)];
  }
  const [back, rim, mid] = v["--x"]; delete v["--x"];
  v.line = v.ink + "17";
  return { css: v, sky, page: v.page, accent: v.blue, deep: v.deep, back, rim, mid, ink: v.ink, on: v.on, card: v.card, mute: v.mute };
}

/** The colors of the app icon in a palette: sky from top to bottom, air, bright edge, ground, and the mark. */
export function iconOf(k) {
  const d = DARK.some((x) => x.k === k), p = (d ? DARK : LIGHT).find((x) => x.k === k) || LIGHT[0], h = p.h ?? (d ? 262 : 255), h2 = p.h2 ?? 225, t = p.c === undefined ? 0.17 : p.c, q = t < 0.05 ? 0.2 : (p.tone ?? 1), a = (L, m = 1, H = h) => ok(L, t * m, H);
  if (d) return { top: p.black ? "#000000" : a(0.3, 0.62 * q), mid: p.black ? "#020203" : a(0.19, 0.4 * q), low: p.black ? "#000000" : a(0.13, 0.25 * q), air: a(p.L ? Math.min(0.74, p.L) : 0.66, 1), rim: a(0.93, 0.5, h2), ground: a(0.1, 0.25 * q), ground2: a(0.3, 0.7), ink: a(0.955, 0.16), ink2: a(0.84, 0.42), foot: a(0.78, 0.85), shade: "#00000090" };
  return { top: a(0.74, 0.95, h2), mid: a(0.62, 1.08), low: a(0.5, 1), air: a(0.9, 0.62, h2), rim: a(0.98, 0.3, h2), ground: a(0.4, 0.85), ground2: a(0.62, 1), ink: "#ffffff", ink2: a(0.95, 0.24), foot: a(0.9, 0.5), shade: a(0.3, 0.7) + "80" };
}
