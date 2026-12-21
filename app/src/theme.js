import { load, save } from "./i18n.js";
const dark = matchMedia("(prefers-color-scheme: dark)"); let tell = () => {};
export let mode = load("theme", "auto");
export const isDark = () => (mode === "auto" ? dark.matches : mode === "dark");
const apply = () => { const d = isDark(); document.documentElement.dataset.theme = d ? "dark" : "light"; document.querySelector('meta[name="theme-color"]')?.setAttribute("content", d ? "#080d18" : "#f7fafd"); tell(d, mode); };
export const setTheme = (m) => { mode = m; save("theme", m); apply(); };
export const onTheme = (f) => { tell = f; apply(); };
dark.addEventListener("change", apply); apply();
