// The small card of the tray window and the Android notification: where, which address, how fast.
import { t, country, city, lang } from "./i18n.js";
import { iconOf } from "./palettes.js";
import { MARK, SMALL } from "./mark.js";
/** What is said when the connection is interrupted: title and text for each case. */
export const alerts = () => ({ drop: t("Connection interrupted"), drop2: t("Your VPN connection dropped. AcclineVPN is looking for another route."), net: t("No internet"), net2: t("Your device has no internet. The VPN goes on by itself when it is back."), end: t("VPN disconnected"), end2: t("The VPN has stopped, so you are not protected now. Open AcclineVPN to connect again.") });
export function cardOf({ st, at, ip, proto, ms, since, note, alert = true, platform }) {
  const [c, n] = (at || "").split("/");
  return { st, c: /^[A-Z]{2}$/.test(c) ? c : "", title: !c || c === "??" ? t("Fastest location") : n ? city(n) + (lang === "fa" ? "، " : ", ") + country(c) : country(c), proto: proto || "IP", ip: ip?.ip || "", ms: ms > 0 ? ms : 0, since: st === "on" ? since : 0, note, alert, lang,
    words: { down: t("Download"), up: t("Upload"), ping: t("Ping"), state: t({ on: "Connected", connecting: "Connecting", error: "Could not connect", off: "Not connected" }[st]), act: t(st === "on" ? "Disconnect" : st === "connecting" ? "Cancel" : "Connect"), settings: t("Settings"), safe: t(st === "on" ? "You are protected" : "You are not protected"), bye: t("AcclineVPN is still running"), stay: t(platform === "darwin" ? "The VPN stays connected. To quit, click the AcclineVPN icon in the menu bar and choose Quit." : "The VPN stays connected. To quit, right-click the AcclineVPN icon next to the clock and choose Quit."), okay: t("Got it"), open: t("Open AcclineVPN"), quit: t("Quit"), ...alerts() } };
}
const seen = {};
/** A round flag as a picture, for places that cannot draw SVG. */
export const flagImage = (c) => (!c ? Promise.resolve("") : (seen[c] ||= new Promise((ok) => { const i = new Image(); i.onload = () => { const k = document.createElement("canvas"), x = k.getContext("2d"); k.width = k.height = 132; x.beginPath(); x.arc(66, 66, 66, 0, 7); x.clip(); x.drawImage(i, 0, 0, 132, 132); ok(k.toDataURL("image/png").split(",")[1]); }; i.onerror = () => ok(""); i.width = i.height = 132; i.src = `flags/${c}.svg`; })));


/**
 * The app icon in the colors of a palette: the mark over the glowing edge of the planet, as on the home screen.
 * "layer" gives only the back or only the mark, for Android, which moves the two against each other.
 */
export function paintIcon(k, n, { margin = 0, round = 0.225, layer = "", inset = 0 } = {}) {
  const c = iconOf(k), e = document.createElement("canvas"), x = e.getContext("2d", { willReadFrequently: true }); e.width = e.height = n; const small = n < 40;
  const s = n * (1 - 2 * margin), P = 1024; x.translate(n * margin, n * margin); x.scale(s / P, s / P);
  if (!layer) { x.beginPath(); x.roundRect(0, 0, P, P, P * round); x.clip(); }
  // On Android a third of each layer lies outside the visible shape.
  const z = inset ? 1 - 2 * inset : 1, fit = () => { x.translate(P * inset, P * inset); x.scale(z, z); };
  const rad = (cx, cy, r0, r1, l) => { const g = x.createRadialGradient(cx, cy, r0, cx, cy, r1); l.forEach(([a, v]) => g.addColorStop(a, v)); return g; }, lin = (x0, y0, x1, y1, l) => { const g = x.createLinearGradient(x0, y0, x1, y1); l.forEach(([a, v]) => g.addColorStop(a, v)); return g; };
  if (layer !== "mark") {
    x.save(); fit(); const o = inset * P / z, all = () => x.fillRect(-o, -o, P + 2 * o, P + 2 * o);
    x.fillStyle = lin(150, -60, 700, 1000, [[0, c.top], [0.55, c.mid], [1, c.low]]); all();
    x.fillStyle = rad(820, 120, 0, 760, [[0, c.air + "66"], [1, c.air + "00"]]); all();
    // The planet: its night side below, the air around it, and the bright edge where the sun comes over.
    const X = 470, Y = 1420, R = 700; x.fillStyle = rad(X, Y, R * 0.98, R + 330, [[0, c.air + "e6"], [0.16, c.air + "8c"], [0.45, c.air + "30"], [1, c.air + "00"]]); all();
    x.save(); x.beginPath(); x.arc(X, Y, R, 0, 7); x.clip(); x.fillStyle = lin(120, 800, 900, 1024, [[0, c.ground], [1, c.ground2]]); all(); x.fillStyle = rad(X, Y, R - 190, R, [[0, c.rim + "00"], [0.6, c.air + "38"], [0.9, c.air + "b0"], [1, c.rim + "ff"]]); all(); x.restore();
    x.lineWidth = small ? 26 : 9; x.strokeStyle = lin(60, 0, 960, 0, [[0, c.rim + "10"], [0.35, c.rim + "b0"], [0.72, "#ffffff"], [1, c.rim + "50"]]); x.beginPath(); x.arc(X, Y, R, 0, 7); x.stroke();
    if (!small) { x.globalCompositeOperation = "lighter"; x.fillStyle = rad(700, 762, 0, 210, [[0, "#ffffffb0"], [0.12, c.rim + "80"], [0.5, c.air + "28"], [1, c.air + "00"]]); all(); x.globalCompositeOperation = "source-over"; }
    x.restore();
  }
  if (layer !== "back") {
    x.save(); fit(); const w = small ? 25 : 21, ox = 512 - 16.2 * w, oy = (small ? 474 : 428) - 16.2 * w, m = (n < 72 ? SMALL : MARK).map((d) => new Path2D(d)), draw = (f) => { x.save(); x.translate(ox, oy); x.scale(w, w); f(); x.restore(); };
    if (!small) { x.save(); x.shadowColor = c.shade; x.shadowBlur = 46 * (s / P) * z; x.shadowOffsetY = 22 * (s / P) * z; draw(() => { x.fillStyle = c.ink; m.forEach((d) => x.fill(d)); }); x.restore(); }
    draw(() => {
      // Light falls from the upper right, like on the planet; the hull dips into the glow of the air.
      const loose = lin(1, 17, 12, 8, [[0, c.ink2], [1, c.ink]]), face = [lin(30, 5, 9, 17, [[0, "#ffffff"], [0.6, c.ink], [1, c.ink2]]), lin(27, 15, 10, 29, [[0, "#ffffff"], [0.45, c.ink], [1, c.foot]]), loose, loose, loose];
      m.forEach((d, i) => { x.fillStyle = small ? c.ink : face[i]; x.fill(d); });
      if (n < 128) return; m.forEach((d) => { x.save(); x.clip(d); x.lineWidth = 0.3; x.strokeStyle = lin(0, 4, 0, 28, [[0, "#ffffffee"], [0.3, "#ffffff50"], [1, "#ffffff18"]]); x.stroke(d); x.restore(); });
    }); x.restore();
  }
  return e;
}
/** What the desktop needs: the icon in the sizes that Windows and the tray use, and the Mac's Dock icon. */
export const drawIcon = async (k) => ({ k, sizes: Object.fromEntries([16, 24, 32, 36, 48, 64, 256].map((n) => [n, paintIcon(k, n).toDataURL("image/png").split(",")[1]])), dock: paintIcon(k, 512, { margin: 0.098 }).toDataURL("image/png").split(",")[1] });
