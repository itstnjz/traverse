// Takes the icons that the app uses out of the Solar set (480 Design, CC BY 4.0) into src/glyphs.json.
// node scripts/glyphs.mjs path/to/@iconify-json/solar/icons.json
import fs from "node:fs";
const all = JSON.parse(fs.readFileSync(process.argv[2])).icons, two = (n) => n + "-bold-duotone", line = (n) => n + "-linear";
const list = {
  // in two tones
  home: two("home-smile"), globe: two("earth"), gear: two("settings"), speed: two("speedometer-max"), bolt: two("bolt"), dns: two("server-2"), web: two("window-frame"), grid: two("widget-5"), pin: two("map-point-wave"), get: two("refresh-circle"), brush: two("pallete-2"), bell: two("bell-bing"), alert: two("shield-warning"), lang: two("global"), lock: two("shield-keyhole"), safe: two("shield-check"), unsafe: two("shield-x"), clock: two("history"), copy: two("copy"), down2: two("round-arrow-down"), up2: two("round-arrow-up"), ping: two("station"), jitter: two("graph-up"), ip: two("global"), cloud: two("cloud"), bridge: two("routing-2"), wave: two("station-minimalistic"), fast: two("rocket-2"), game: two("gamepad"), moon: two("moon-stars"), proto: two("layers"), double: two("server-path"), onion: two("incognito"), obf: two("eye-closed"),
  qr: two("qr-code"), camera: two("camera"), image: two("gallery"), nonet: two("wi-fi-off"), link: two("link-round-angle"), help: two("question-circle"), help2: two("headphones-round-sound"), power2: two("power"), trash: two("trash-bin-minimalistic"),
  // solid, for the tab that is open
  safe1: "shield-check-bold", unsafe1: "shield-x-bold", home1: "home-smile-bold", globe1: "earth-bold", gear1: "settings-bold", speed1: "speedometer-max-bold",
  // as lines, for small signs inside buttons
  next: line("alt-arrow-right"), back: line("arrow-left"), refresh: line("refresh"), check: line("check"), x: line("close"), find: line("minimalistic-magnifier"), down: line("arrow-down"), up: line("arrow-up"), swap: line("transfer-vertical"),
};
const out = {}; for (const k in list) { if (!all[list[k]]) throw new Error(list[k]); out[k] = all[list[k]].body.replace(/ fill="currentColor"/g, "").replace(/(\d+\.\d{2})\d+/g, "$1").replace(/ stroke-width="1.5"/g, ""); }
fs.writeFileSync("src/glyphs.json", JSON.stringify(out, null, 1) + "\n"); console.log(Object.keys(out).length, fs.statSync("src/glyphs.json").size);
