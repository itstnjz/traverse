// The small card of the tray window and the Android notification: where, which address, how fast.
import { t, country, city, lang } from "./i18n.js";
import { iconOf } from "./palettes.js";
import { MARK, SMALL } from "./mark.js";
/** What is said when the connection is interrupted: title and text for each case. */
export const alerts = () => ({ drop: t("Connection interrupted"), drop2: t("Your VPN connection dropped. AcclineVPN is looking for another route."), net: t("No internet"), net2: t("Your device has no internet. The VPN goes on by itself when it is back."), end: t("VPN disconnected"), end2: t("The VPN has stopped, so you are not protected now. Open AcclineVPN to connect again.") });
export function cardOf({ st, at, name, ip, proto, ms, since, note, alert = true, platform }) {
  const [c, n] = (at || "").split("/");
  return { st, c: /^[A-Z]{2}$/.test(c) ? c : "", title: name ? name : !c || c === "??" ? t("Fastest location") : n ? city(n) + (lang === "fa" ? "، " : ", ") + country(c) : country(c), proto: proto || "IP", ip: ip?.ip || "", ms: ms > 0 ? ms : 0, since: st === "on" ? since : 0, note, alert, lang,
    words: { down: t("Download"), up: t("Upload"), ping: t("Ping"), state: t({ on: "Connected", connecting: "Connecting", error: "Could not connect", off: "Not connected" }[st]), act: t(st === "on" ? "Disconnect" : st === "connecting" ? "Cancel" : "Connect"), settings: t("Settings"), safe: t(st === "on" ? "You are protected" : "You are not protected"), bye: t("AcclineVPN is still running"), stay: t(platform === "darwin" ? "The VPN stays connected. To quit, click the AcclineVPN icon in the menu bar and choose Quit." : "The VPN stays connected. To quit, right-click the AcclineVPN icon next to the clock and choose Quit."), okay: t("Got it"), open: t("Open AcclineVPN"), quit: t("Quit"), ...alerts() } };
}
const seen = {};
/** A round flag as a picture, for places that cannot draw SVG. */
export const flagImage = (c) => (!c ? Promise.resolve("") : (seen[c] ||= new Promise((ok) => { const i = new Image(); i.onload = () => { const k = document.createElement("canvas"), x = k.getContext("2d"); k.width = k.height = 132; x.beginPath(); x.arc(66, 66, 66, 0, 7); x.clip(); x.drawImage(i, 0, 0, 132, 132); ok(k.toDataURL("image/png").split(",")[1]); }; i.onerror = () => ok(""); i.width = i.height = 132; i.src = `flags/${c}.svg`; })));


/**
 * The app icon in the colors of a palette: the mark on one plain color, nothing else.
 * "layer" gives only the back or only the mark, for Android, which moves the two against each other.
 */
export function paintIcon(k, n, { margin = 0, round = 0.225, layer = "", inset = 0 } = {}) {
  const c = iconOf(k), e = document.createElement("canvas"), x = e.getContext("2d"); e.width = e.height = n;
  const s = n * (1 - 2 * margin); x.translate(n * margin, n * margin); x.scale(s / 1024, s / 1024);
  if (!layer) { x.beginPath(); x.roundRect(0, 0, 1024, 1024, 1024 * round); x.clip(); }
  if (layer !== "mark") { x.fillStyle = c.back; x.fillRect(0, 0, 1024, 1024); }
  // On Android a third of each layer lies outside the visible shape.
  if (layer !== "back") { const small = n < 72, w = (small ? 25.5 : 21) * (1 - 2 * inset); x.translate(512 - 15.950 * w, 512 - 16.150 * w); x.scale(w, w); x.fillStyle = c.mark; for (const d of small ? SMALL : MARK) x.fill(new Path2D(d)); }
  return e;
}
/** What the desktop needs: the icon in the sizes that Windows and the tray use, and the Mac's Dock icon. */
export const drawIcon = async (k) => ({ k, sizes: Object.fromEntries([16, 24, 32, 36, 48, 64, 256].map((n) => [n, paintIcon(k, n).toDataURL("image/png").split(",")[1]])), dock: paintIcon(k, 512, { margin: 0.098 }).toDataURL("image/png").split(",")[1] });
