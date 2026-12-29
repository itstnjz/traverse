// Every palette is a set of colors chosen by hand to go together: the page, the space around the planet, its water, its
// land, the color of buttons, and one that stands out. All other shades (cards, text, soft tiles) are mixed from these in
// OKLCH, where equal lightness looks equally light in every hue, so text stays readable in each of them.
const gam = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055), lin = (x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
const rgb = (L, C, H) => { const a = C * Math.cos((H * Math.PI) / 180), b = C * Math.sin((H * Math.PI) / 180), l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3; return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s]; };
const three = (h) => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255));
/** The color, with as much of its strength as a screen can show. */
export const ok = (L, C, H) => { let c = rgb(L, C, H); for (let i = 0; i < 40 && c.some((x) => x < -0.0005 || x > 1.0005); i++) c = rgb(L, (C *= 0.94), H); return "#" + c.map((x) => Math.round(255 * gam(Math.min(1, Math.max(0, x)))).toString(16).padStart(2, "0")).join(""); };
/** Lightness, strength and hue of a color. */
export const lch = (hex) => { const [r, g, b] = three(hex), l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b), A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s; return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360]; };
const lum = (h) => { const [r, g, b] = three(h); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }, ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/** The same color, only as much darker or lighter as it needs to be read on another one. */
const until = (hex, on, min, step) => { let [L, C, H] = lch(hex), c = hex; for (let i = 0; i < 90 && ratio(c, on) < min; i++) c = ok((L += step), C, H); return c; };

// The colors come from the most liked palettes on coolors.co. Pages and cards are almost neutral and stay calm, so that the
// color of the buttons, the planet and the flags are what one sees.
//                               page       space      water      land       buttons    stands out
export const LIGHT = [
  { k: "sky", n: "Clear sky", x: ["#f3f5f8", "#d6e8fb", "#4ea8de", "#8fe3c4", "#3a86ff", "#fb5607"] },
  { k: "lagoon", n: "Tropical sunrise", x: ["#f3f6f5", "#cbf3f0", "#2ec4b6", "#ffbf69", "#0d9d90", "#ff9f1c"] },
  { k: "mint", n: "Fresh mint", x: ["#f3f6f4", "#d8f3dc", "#74c69d", "#2d6a4f", "#2f8f63", "#f28482"] },
  { k: "meadow", n: "Olive garden", x: ["#f6f6f1", "#e9edc9", "#a3b18a", "#dda15e", "#606c38", "#bc6c25"] },
  { k: "honey", n: "Summer sea", x: ["#f4f6f8", "#cfe8f4", "#219ebc", "#ffb703", "#0b5d7a", "#fb8500"] },
  { k: "peach", n: "Terracotta", x: ["#f7f5f1", "#f7e3cd", "#81b29a", "#e07a5f", "#d9674a", "#3d405b"] },
  { k: "coral", n: "Summer dream", x: ["#f5f6f6", "#d3f1ef", "#00afb9", "#fed9b7", "#ee5f55", "#0081a7"] },
  { k: "rose", n: "Watermelon", x: ["#f7f5f6", "#ffe3ea", "#f4acb7", "#84a59d", "#ef476f", "#118ab2"] },
  { k: "orchid", n: "Festival", x: ["#f4f6f7", "#d5ecf3", "#118ab2", "#ffd166", "#118ab2", "#ef476f"] },
  { k: "lavender", n: "Violet hour", x: ["#f6f5f9", "#e4dffa", "#5e60ce", "#72efdd", "#6930c3", "#48bfe3"] },
  { k: "iris", n: "Bold blue", x: ["#f4f5f9", "#dbe2fd", "#4361ee", "#b9d3ff", "#3f4fe8", "#f72585"] },
  { k: "paper", n: "Steel", x: ["#f5f5f6", "#e4e7ea", "#ced4da", "#495057", "#212529", "#e63946"] },
];
export const DARK = [
  { k: "midnight", n: "Midnight", x: ["#0c0d10", "#101b30", "#2563c9", "#bde0fe", "#3a72ff", "#ffbe0b"] },
  { k: "emerald", n: "Evergreen", x: ["#0b0e0d", "#0f261c", "#2d6a4f", "#b7e4c7", "#52b788", "#ffd166"] },
  { k: "ocean", n: "Ocean breeze", x: ["#0b0e11", "#06243a", "#0077b6", "#ade8f4", "#00b4d8", "#ffb703"] },
  { k: "forest", n: "Olive night", x: ["#0f0f0c", "#23291a", "#606c38", "#fefae0", "#dda15e", "#a7c957"] },
  { k: "ember", n: "Sunny dunes", x: ["#0d0f10", "#17303a", "#2a9d8f", "#e9c46a", "#f4a261", "#e76f51"] },
  { k: "gold", n: "Black and gold", x: ["#0c0c0e", "#14213d", "#2f4a80", "#fca311", "#fca311", "#e5e5e5"] },
  { k: "crimson", n: "Crimson", x: ["#0e0e11", "#23253a", "#8d99ae", "#ef233c", "#e5304a", "#8d99ae"] },
  { k: "sakura", n: "Cotton candy", x: ["#100f12", "#2a2236", "#a2d2ff", "#ffafcc", "#ffafcc", "#cdb4db"] },
  { k: "nebula", n: "Neon night", x: ["#0d0c10", "#1f1147", "#4a1fb8", "#4cc9f0", "#f72585", "#4cc9f0"] },
  { k: "violet", n: "Candy pop", x: ["#0e0c11", "#24173d", "#7b45c9", "#f15bb5", "#9b5de5", "#fee440"] },
  { k: "black", n: "Pure black", x: ["#000000", "#0a1420", "#457b9d", "#f1faee", "#a8dadc", "#e63946"], black: 1 },
  { k: "graphite", n: "Moonlight", x: ["#0f1012", "#1b263b", "#415a77", "#e0e1dd", "#e0e1dd", "#ffb703"] },
];

const over = (a, b, k) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, "0")).join("");

/** CSS variables, and the colors of the planet, of one palette. */
export function colors(p, dark) {
  const [page, space, water, land, main, pop] = p.x, [L0, C0, H0] = lch(page), [, Cs, Hs] = lch(space), [aL, aC, aH] = lch(main), v = {}, soft = Math.min(1, aC / 0.09);
  const tint = (hex, L, k, top) => { const [, C, H] = lch(hex); return ok(L, Math.min(C * k, top), H); };
  if (dark) {
    const g = Math.min(C0 || 0.004, 0.012), up = (d, k = 1) => ok(L0 + d, g * k, C0 > 0.002 ? H0 : Hs), n = 0.008, b = p.black ? 0.1 : 0;
    const card = up(0.072 + b), well = up(0.1 + b), accent = until(main, well, 4.6, 0.01), white = aL < 0.7, t = (hex) => over(card, hex, 0.19), m = (hex) => over(well, hex, 0.4);
    Object.assign(v, { page, sheet: up(0.045 + b * 0.9), card, well, well2: up(0.155 + b), ink: ok(0.972, Math.min(0.012, g), Hs), mute: until(ok(0.76, n, Hs), well, 4.8, 0.01), ghost: ok(0.665, n, Hs), blue: accent, deep: accent, fill: white ? until(main, "#ffffff", 4.5, -0.005) : main, on: white ? "#ffffff" : ok(0.2, Math.min(aC, 0.05), aH), knob: up(0.21 + b), power: up(0.1 + b), tick: up(0.15 + b), "tick-a": accent, "tick-b": ok(Math.min(0.92, aL + 0.08), aC * 0.7, aH), "tick-c": pop, "m-on": tint(main, 0.93, 0.4, 0.06),
      "g-blue": t(main), "g-violet": t(pop), "g-green": t(land), "g-yellow": t(water), "g-on": over(card, main, 0.36), "m-violet": m(pop), "m-green": m(land), "m-yellow": m(water), "m-blue": m(main), "m-rose": over(well, water, 0.22) });
  } else {
    const n = Math.max(0.004 * soft, Math.min(0.01, Cs * 0.3)), s = (L, C) => ok(L, C * n / 0.03, Hs), t = (hex) => tint(hex, 0.925, 0.42, 0.06), m = (hex) => tint(hex, 0.845, 0.62, 0.1), accent = until(main, "#ffffff", 3.4, -0.01);
    Object.assign(v, { page, sheet: "#ffffff", card: "#ffffff", well: s(0.96, 0.016), well2: s(0.915, 0.028), ink: s(0.225, 0.04), mute: until(s(0.53, 0.036), s(0.96, 0.016), 4.8, -0.01), ghost: s(0.63, 0.036), blue: accent, deep: until(main, "#ffffff", 4.7, -0.01), fill: until(main, "#ffffff", 4.5, -0.005), on: "#ffffff", knob: "#ffffff", power: "#ffffff", tick: s(0.905, 0.026), "tick-a": accent, "tick-b": ok(Math.min(0.86, aL + 0.12), aC * 0.8, aH), "tick-c": pop, "m-on": "#ffffff",
      "g-blue": t(main), "g-violet": t(pop), "g-green": t(land), "g-yellow": t(water), "g-on": tint(main, 0.86, 0.55, 0.09), "m-violet": m(pop), "m-green": m(land), "m-yellow": m(water), "m-blue": m(main), "m-rose": tint(space, 0.85, 1.4, 0.09) });
  }
  v.line = v.ink + (dark ? "14" : "12"); v.space = space; v.pop = pop;
  // Glass needs something to show. Behind every page the color of the palette glows softly from two corners; under the power
  // button the planet itself goes on, out of focus, and fades into the page.
  const glow = (at, hex, a) => `radial-gradient(${at},${hex}${a},${hex}00)`, k = dark ? (p.black ? ["2e", "1f"] : ["4d", "33"]) : ["52", "42"];
  v.scene = [glow("120% 46% at 0% 0%", water, k[0]), glow("110% 50% at 100% 74%", v.blue, k[1]), glow("90% 34% at 0% 100%", land, dark ? "1c" : "3d"), `linear-gradient(${page},${page})`].join(",");
  v.frost = [`linear-gradient(${page}${dark ? "59" : "66"},${page}${dark ? "d9" : "b3"} 46%,${page}${dark ? "b3" : "99"})`, glow("34% 20% at 16% 4%", land, "c0"), glow("30% 18% at 86% 8%", land, "b0"), glow("100% 52% at 50% -4%", water, "f2"), glow("90% 40% at 60% 104%", v.blue, dark ? "73" : "59"), `linear-gradient(${page},${page})`].join(",");
  return { css: v, earth: { space, water, land, pop, main: v.blue }, page, accent: v.blue, deep: v.fill, back: space, rim: tint(main, dark ? 0.9 : 0.96, 0.5, 0.08), mid: dark ? space : water, ink: v.ink, on: v.on, card: v.card, mute: v.mute, set: [space, water, land, main, pop] };
}

/** The colors of the app icon in a palette: a pane of frosted glass, from its top to its bottom, and the mark in the main color. */
export function iconOf(k) {
  const d = DARK.find((x) => x.k === k), p = d || LIGHT.find((x) => x.k === k) || LIGHT[0], [, C, H] = lch(p.x[1]), pane = (L, c) => ok(L, Math.min(C, c), H);
  if (!d) return { back: ["#ffffff", over("#ffffff", p.x[1], 0.62)], mark: until(p.x[4], "#ffffff", 3.4, -0.01), dark: false };
  const back = p.black ? [pane(0.2, 0.012), "#000000"] : [pane(0.345, 0.03), pane(0.215, 0.034)]; return { back, mark: until(p.x[4], back[0], 3.8, 0.01), dark: true };
}
