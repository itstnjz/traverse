import { load, save } from "./i18n.js";
import { LIGHT, DARK, colors } from "./palettes.js";
const night = matchMedia("(prefers-color-scheme: dark)"); let tell = () => {}, names = [];
export let mode = load("theme", "auto"), pick = { light: "sky", dark: "midnight", icon: "sky", ...load("palette", {}) }, now;
export const isDark = () => (mode === "auto" ? night.matches : mode === "dark");
// The systems the app was drawn on have near relatives of one typeface; each Linux has its own. There the app brings one along.
if (/Linux/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent)) document.documentElement.dataset.os = "linux";
const find = (d) => (d ? DARK : LIGHT).find((p) => p.k === pick[d ? "dark" : "light"]) || (d ? DARK : LIGHT)[0];

const apply = () => {
  const d = isDark(), e = document.documentElement; now = colors(find(d), d);
  for (const n of names) e.style.removeProperty(n); names = Object.keys(now.css || {}).map((k) => "--" + k); for (const k in now.css || {}) e.style.setProperty("--" + k, now.css[k]);
  e.dataset.theme = d ? "dark" : "light"; document.querySelector('meta[name="theme-color"]')?.setAttribute("content", now.page); tell(d, mode, now.page);
};
/** Chooses a palette and shows it at once. One of the other kind ends following the device; both choices are remembered. */
export const setPalette = (k, d) => { pick = { ...pick, [d ? "dark" : "light"]: k, icon: k }; save("palette", pick); if (d !== isDark() || mode !== "auto") { mode = d ? "dark" : "light"; save("theme", mode); } apply(); };
export const setAuto = (on) => { mode = on ? "auto" : isDark() ? "dark" : "light"; save("theme", mode); apply(); };
export const onTheme = (f) => { tell = f; apply(); };
night.addEventListener("change", apply); apply();
