// The small card of the tray window and the Android notification: where, which address, how fast.
import { t, country, city, lang } from "./i18n.js";
export function cardOf({ st, at, ip, proto, ms, since, note }) {
  const [c, n] = (at || "").split("/");
  return { st, c: /^[A-Z]{2}$/.test(c) ? c : "", title: !c || c === "??" ? t("Fastest location") : n ? city(n) + (lang === "fa" ? "، " : ", ") + country(c) : country(c), proto: proto || "IP", ip: ip?.ip || "", ms: ms > 0 ? ms : 0, since: st === "on" ? since : 0, note, lang,
    words: { down: t("Download"), up: t("Upload"), ping: t("Ping"), state: t({ on: "Connected", connecting: "Connecting", error: "Could not connect", off: "Not connected" }[st]), act: t(st === "on" ? "Disconnect" : st === "connecting" ? "Cancel" : "Connect"), settings: t("Settings"), open: t("Open Traverse"), quit: t("Quit") } };
}
const seen = {};
/** A round flag as a picture, for places that cannot draw SVG. */
export const flagImage = (c) => (!c ? Promise.resolve("") : (seen[c] ||= new Promise((ok) => { const i = new Image(); i.onload = () => { const k = document.createElement("canvas"), x = k.getContext("2d"); k.width = k.height = 132; x.beginPath(); x.arc(66, 66, 66, 0, 7); x.clip(); x.drawImage(i, 0, 0, 132, 132); ok(k.toDataURL("image/png").split(",")[1]); }; i.onerror = () => ok(""); i.width = i.height = 132; i.src = `flags/${c}.svg`; })));
