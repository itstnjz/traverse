// What the iPhone's icon carries in its address, kept before the app reads its settings: the language, and the color chosen
// in Safari, which keeps its own memory to itself.
import { LIGHT, DARK } from "./palettes.js";
const q = new URLSearchParams(location.search), get = (k) => { try { return JSON.parse(localStorage.getItem("tv-" + k)); } catch { return null; } }, set = (k, v) => { try { localStorage.setItem("tv-" + k, JSON.stringify(v)); } catch { /* private window */ } };
const c = q.get("c"), d = DARK.some((p) => p.k === c);
if (q.get("d") && !get("palette") && c !== "sky" && (d || LIGHT.some((p) => p.k === c))) { set("palette", { [d ? "dark" : "light"]: c, icon: c }); if (!get("theme")) set("theme", d ? "dark" : "light"); }
if (!get("lang")) set("lang", /^(fa|en)$/.test(q.get("l")) ? q.get("l") : navigator.language.startsWith("fa") ? "fa" : "en");
document.documentElement.dataset.clip = "1";
