// The small card of the tray window and the Android notification: where, which address, how fast.
import { t, country, city, lang } from "./i18n.js";
import { iconOf } from "./palettes.js";
export function cardOf({ st, at, ip, proto, ms, since, note, platform }) {
  const [c, n] = (at || "").split("/");
  return { st, c: /^[A-Z]{2}$/.test(c) ? c : "", title: !c || c === "??" ? t("Fastest location") : n ? city(n) + (lang === "fa" ? "، " : ", ") + country(c) : country(c), proto: proto || "IP", ip: ip?.ip || "", ms: ms > 0 ? ms : 0, since: st === "on" ? since : 0, note, lang,
    words: { down: t("Download"), up: t("Upload"), ping: t("Ping"), state: t({ on: "Connected", connecting: "Connecting", error: "Could not connect", off: "Not connected" }[st]), act: t(st === "on" ? "Disconnect" : st === "connecting" ? "Cancel" : "Connect"), settings: t("Settings"), bye: t("Traverse is still running"), stay: t(platform === "darwin" ? "The VPN stays connected. To quit, click the Traverse icon in the menu bar and choose Quit." : "The VPN stays connected. To quit, right-click the Traverse icon next to the clock and choose Quit."), okay: t("Got it"), open: t("Open Traverse"), quit: t("Quit") } };
}
const seen = {};
/** A round flag as a picture, for places that cannot draw SVG. */
export const flagImage = (c) => (!c ? Promise.resolve("") : (seen[c] ||= new Promise((ok) => { const i = new Image(); i.onload = () => { const k = document.createElement("canvas"), x = k.getContext("2d"); k.width = k.height = 132; x.beginPath(); x.arc(66, 66, 66, 0, 7); x.clip(); x.drawImage(i, 0, 0, 132, 132); ok(k.toDataURL("image/png").split(",")[1]); }; i.onerror = () => ok(""); i.width = i.height = 132; i.src = `flags/${c}.svg`; })));

const MARK = "M1.5 5h9.4l-2.07 6.8H1.5zM14.2 5h7.2l-7 23H7.2zM24.7 5H31l-2.07 6.8h-6.3z";
/** Draws the app icon in the colors of a palette. "margin" is the empty edge that a Mac icon has. */
export function paintIcon(k, n, margin = 0, round = 0.225) {
  const [a, b, c, glow, ink] = iconOf(k), e = document.createElement("canvas"), x = e.getContext("2d"); e.width = e.height = n;
  const s = n * (1 - 2 * margin); x.translate(n * margin, n * margin); x.scale(s / 1024, s / 1024);
  x.beginPath(); x.roundRect(0, 0, 1024, 1024, 1024 * round); x.clip();
  const g = x.createLinearGradient(0, 0, 1024, 1024); g.addColorStop(0, a); g.addColorStop(0.5, b); g.addColorStop(1, c); x.fillStyle = g; x.fillRect(0, 0, 1024, 1024);
  for (const [r, o] of [[870, 0.16], [563, 0.2]]) { x.globalAlpha = o; x.fillStyle = glow; x.beginPath(); x.arc(512, 1075, r, 0, 7); x.fill(); } x.globalAlpha = 1;
  x.translate(217, 210); x.scale(18.2, 18.2); x.fillStyle = ink; x.fill(new Path2D(MARK)); return e;
}
/** What the desktop needs: the icon in the sizes that Windows and the tray use, and the Mac's Dock icon. */
export const drawIcon = async (k) => ({ k, sizes: Object.fromEntries([16, 24, 32, 36, 48, 64, 256].map((n) => [n, paintIcon(k, n).toDataURL("image/png").split(",")[1]])), dock: paintIcon(k, 512, 0.098).toDataURL("image/png").split(",")[1] });
