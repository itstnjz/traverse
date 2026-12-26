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

//                               page       space      water      land       buttons    stands out
export const LIGHT = [
  { k: "sky", n: "Clear sky", x: ["#f5f9fe", "#cfe6fb", "#5cc3f2", "#22b887", "#1a76f0", "#ff8a3d"] },
  { k: "lagoon", n: "Tangerine bay", x: ["#f4fbfa", "#cbf0ec", "#2ec4b6", "#ff9f1c", "#0e9488", "#ff7a00"] },
  { k: "mint", n: "Mint tea", x: ["#f4faf5", "#d3f0da", "#7fd1a5", "#2d6a4f", "#24875c", "#ff7f6b"] },
  { k: "meadow", n: "Olive grove", x: ["#fbfaf0", "#e9edc9", "#a3b18a", "#d4a373", "#65763a", "#bc6c25"] },
  { k: "honey", n: "Harbor sun", x: ["#fffaf0", "#ffe9b8", "#219ebc", "#ffb703", "#12779a", "#fb8500"] },
  { k: "peach", n: "Terracotta", x: ["#fcf8f2", "#f7e2cb", "#81b29a", "#e07a5f", "#c95b3f", "#3d405b"] },
  { k: "coral", n: "Coral reef", x: ["#f6fcfb", "#d2f3ef", "#4ecdc4", "#ff6b6b", "#ea4f55", "#ffc93c"] },
  { k: "rose", n: "Rosewater", x: ["#fff7f9", "#ffe0e9", "#ffb3c6", "#f7567c", "#e23d6d", "#5b8def"] },
  { k: "orchid", n: "Carnival", x: ["#f8fafc", "#d6ecf5", "#118ab2", "#ffd166", "#e6396a", "#06b48a"] },
  { k: "lavender", n: "Lavender field", x: ["#faf8ff", "#e6defb", "#7b6fe0", "#7ce3cf", "#6741d9", "#ff8fab"] },
  { k: "iris", n: "Blueprint", x: ["#f7f9ff", "#dce6ff", "#4361ee", "#a7bdff", "#3a4fe0", "#f72585"] },
  { k: "paper", n: "Newspaper", x: ["#fafafa", "#e9ecef", "#ced4da", "#3d444b", "#343a40", "#e5383b"] },
];
export const DARK = [
  { k: "midnight", n: "Midnight", x: ["#061833", "#0b2a57", "#5fd3e6", "#16c391", "#4cc9f0", "#ffc857"] },
  { k: "emerald", n: "Rainforest", x: ["#08190f", "#12321f", "#40916c", "#b7e4c7", "#74d3a0", "#ffd166"] },
  { k: "ocean", n: "Deep sea", x: ["#03122e", "#04265a", "#0077b6", "#90e0ef", "#48cae4", "#ffb703"] },
  { k: "forest", n: "Olive night", x: ["#151b0d", "#2a371a", "#6c7d43", "#dda15e", "#d9b26a", "#fefae0"] },
  { k: "ember", n: "Desert dusk", x: ["#10232b", "#1c3d4a", "#2a9d8f", "#e9c46a", "#f4a261", "#e76f51"] },
  { k: "gold", n: "Navy and gold", x: ["#000d1f", "#00264d", "#0c5596", "#ffc300", "#ffd02e", "#7cc6fe"] },
  { k: "crimson", n: "Red planet", x: ["#16172a", "#2b2d49", "#7583a8", "#ef3f57", "#ff6b7d", "#edf2f4"] },
  { k: "sakura", n: "Cherry night", x: ["#1b1630", "#352a57", "#96bdf5", "#ffafcc", "#ffafcc", "#bde0fe"] },
  { k: "nebula", n: "Nebula", x: ["#14062b", "#2e0f5c", "#6a2fc0", "#e0a3ff", "#cf9bff", "#ff9ecf"] },
  { k: "violet", n: "Neon city", x: ["#0d0a30", "#1f1766", "#4361ee", "#f72585", "#5ccbf5", "#f72585"] },
  { k: "black", n: "Pure black", x: ["#000000", "#0a1524", "#457b9d", "#d7eef0", "#a8dadc", "#ff5a66"], black: 1 },
  { k: "graphite", n: "Graphite", x: ["#131518", "#24282d", "#5c6670", "#dee2e6", "#e3e7eb", "#ffb454"] },
];

const over = (a, b, k) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, "0")).join("");

/** CSS variables, and the colors of the planet, of one palette. */
export function colors(p, dark) {
  const [page, space, water, land, main, pop] = p.x, [L0, C0, H0] = lch(page), [, Cs, Hs] = lch(space), [aL, aC, aH] = lch(main), v = {}, soft = Math.min(1, aC / 0.09);
  const tint = (hex, L, k, top) => { const [, C, H] = lch(hex); return ok(L, Math.min(C * k, top), H); };
  if (dark) {
    const g = Math.min(C0 || 0.012, 0.055), up = (d, k = 1) => ok(L0 + d, g * k, C0 > 0.004 ? H0 : Hs), n = Math.min(0.035, g), b = p.black ? 0.055 : 0;
    const accent = until(main, up(0.085 + b), 5.2, 0.01), card = up(0.08 + b * 1.9), well = up(0.105 + b * 1.9), t = (hex) => over(card, hex, 0.19), m = (hex) => over(well, hex, 0.4);
    Object.assign(v, { page, sheet: up(0.036 + b * 1.7), card, well, well2: up(0.175 + b * 1.6, 1.15), ink: ok(0.972, Math.min(0.012, g), Hs), mute: until(ok(0.76, n, Hs), well, 4.8, 0.01), ghost: ok(0.665, n, Hs), blue: accent, deep: accent, on: ok(0.2, Math.min(aC, 0.05), aH), knob: up(0.24, 1.2), power: up(0.12 + b, 1.1), tick: up(0.16, 1.1), "tick-a": accent, "tick-b": ok(Math.min(0.92, aL + 0.08), aC * 0.7, aH), "tick-c": pop, "m-on": tint(main, 0.93, 0.4, 0.06),
      "g-blue": t(main), "g-violet": t(pop), "g-green": t(land), "g-yellow": t(water), "g-on": over(card, main, 0.36), "m-violet": m(pop), "m-green": m(land), "m-yellow": m(water), "m-blue": m(main), "m-rose": over(well, water, 0.22) });
  } else {
    const n = Math.max(0.006 * soft, Math.min(0.03, Cs * 0.7)), s = (L, C) => ok(L, C * n / 0.03, Hs), t = (hex) => tint(hex, 0.925, 0.42, 0.06), m = (hex) => tint(hex, 0.845, 0.62, 0.1), accent = until(main, "#ffffff", 3.4, -0.01);
    Object.assign(v, { page, sheet: "#ffffff", card: "#ffffff", well: s(0.96, 0.016), well2: s(0.915, 0.028), ink: s(0.225, 0.04), mute: until(s(0.53, 0.036), s(0.96, 0.016), 4.8, -0.01), ghost: s(0.63, 0.036), blue: accent, deep: until(main, "#ffffff", 4.7, -0.01), on: "#ffffff", knob: "#ffffff", power: "#ffffff", tick: s(0.905, 0.026), "tick-a": accent, "tick-b": ok(Math.min(0.86, aL + 0.12), aC * 0.8, aH), "tick-c": pop, "m-on": "#ffffff",
      "g-blue": t(main), "g-violet": t(pop), "g-green": t(land), "g-yellow": t(water), "g-on": tint(main, 0.86, 0.55, 0.09), "m-violet": m(pop), "m-green": m(land), "m-yellow": m(water), "m-blue": m(main), "m-rose": tint(space, 0.85, 1.4, 0.09) });
  }
  v.line = v.ink + (dark ? "14" : "12"); v.space = space; v.pop = pop;
  // Behind every page lies the planet's own light, out of focus: water, land and the color of the buttons. Glass needs something to show.
  const glow = (at, hex, a) => `radial-gradient(${at},${hex}${a},${hex}00)`, k = p.black ? ["26", "1c", "1c"] : dark ? ["4a", "38", "34"] : ["5c", "46", "2e"];
  v.scene = [glow("78% 46% at 4% 2%", water, k[0]), glow("70% 40% at 104% 26%", v.blue, k[2]), glow("84% 46% at 100% 98%", land, k[1]), glow("80% 44% at -6% 80%", water, k[1]), `linear-gradient(${page},${dark ? page : over(page, space, 0.5)})`].join(",");
  // Under the power button: the lower half of the planet, seen through frosted glass.
  const mist = dark ? page : "#ffffff"; v.frost = [`linear-gradient(${mist}${dark ? "a6" : "b8"},${mist}${dark ? "d0" : "9e"})`, glow("30% 24% at 20% 8%", land, "e6"), glow("26% 22% at 82% 16%", land, "d0"), glow("34% 20% at 56% 40%", land, "8c"), glow("92% 62% at 50% -6%", water, "f2"), glow("90% 40% at 50% 104%", v.blue, dark ? "66" : "4d"), `linear-gradient(${space},${page})`].join(",");
  // The card with the plan: the main color, deep enough for white text in every palette.
  v["plan-a"] = until(ok(0.5, Math.min(Math.max(aC, 0.03), 0.19), aH), "#ffffff", 5.4, -0.01); v["plan-b"] = ok(0.33, Math.min(Math.max(aC, 0.025) * 0.8, 0.14), aH + 14); v["plan-c"] = pop;
  return { css: v, earth: { space, water, land, pop, main: v.blue }, page, accent: v.blue, deep: v.deep, back: space, rim: tint(main, dark ? 0.9 : 0.96, 0.5, 0.08), mid: dark ? space : water, ink: v.ink, on: v.on, card: v.card, mute: v.mute, set: [space, water, land, main, pop] };
}

/** The colors of the app icon in a palette: a plain field and the mark. */
export function iconOf(k) {
  const d = DARK.find((x) => x.k === k), p = d || LIGHT.find((x) => x.k === k) || LIGHT[0];
  return d ? { back: p.x[p.black ? 0 : 1], mark: until(p.x[4], p.x[1], 4.5, 0.01) } : { back: until(p.x[4], "#ffffff", 3.4, -0.01), mark: "#ffffff" };
}
