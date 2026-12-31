// How a user connects: the AcclineVPN app of each device, another VPN app, or the device's own settings.
import { h, Fragment } from "preact";
import { useLayoutEffect, useRef, useState, useEffect } from "preact/hooks";
import { t, N, bytes, now, ago } from "./base.js";
import DRAW from "../page/icons.json"; // the same device drawings as on the customer page

const MORE = {
  ext: '<path d="M10 3.500a2 2 0 0 1 4 0V5h3.250A1.750 1.750 0 0 1 19 6.750V10h1.500a2 2 0 0 1 0 4H19v3.750a1.750 1.750 0 0 1-1.750 1.750H6.750A1.750 1.750 0 0 1 5 17.750V14h1.500a2 2 0 0 0 0-4H5V6.750A1.750 1.750 0 0 1 6.750 5H10Z"/>',
  app: '<path d="M3.1 5.6h5.1l-1.4 4.6H3.1zM10.2 5.6h4.3l-4.6 15.2H6zM16.6 5.6h4.3l-1.4 4.6h-4.300z"/>',
  v2ray: '<path d="M4 7.250A3.250 3.250 0 0 1 7.250 4h9.500A3.250 3.250 0 0 1 20 7.250v9.500A3.250 3.250 0 0 1 16.750 20h-9.500A3.250 3.250 0 0 1 4 16.750Z" opacity=".5"/><path d="M8.300 8.200a.85.850 0 0 1 1.100.5L12 15.300l2.600-6.600a.85.850 0 0 1 1.600.6l-3.150 8a1.130 1.130 0 0 1-2.100 0l-3.150-8a.85.850 0 0 1 .5-1.100Z"/>',
  vpn: '<path d="M2.250 8A5.250 5.250 0 0 1 7.500 2.750h9a5.250 5.250 0 0 1 0 10.500h-9A5.250 5.250 0 0 1 2.250 8Z" opacity=".5"/><path d="M16.500 4.750a3.250 3.250 0 1 1 0 6.500 3.250 3.250 0 0 1 0-6.500ZM2.250 17.500a4 4 0 0 1 4-4h11.500a4 4 0 0 1 0 8H6.250a4 4 0 0 1-4-4Zm4 1.900a1.900 1.900 0 1 0 0-3.800 1.900 1.900 0 0 0 0 3.800Z"/>',
};
export const KIND = { ios: "AcclineVPN on iPhone", android: "AcclineVPN on Android", win: "AcclineVPN on Windows", mac: "AcclineVPN on Mac", linux: "AcclineVPN on Linux", ext: "AcclineVPN browser extension", app: "AcclineVPN, older version", v2ray: "Other VPN apps", vpn: "Device's own VPN settings" };
export const ORDER = Object.keys(KIND);
const own = (k) => k !== "v2ray" && k !== "vpn";
export const Kind = ({ k, on, dim }) => <span class={"kd" + (own(k) ? " own" : "") + (dim ? " dim" : "")} data-k={k}><svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: DRAW[k] || MORE[k] }} />{on && <i />}</span>;
const list = (u) => Object.entries(u.apps || {}).filter(([k]) => KIND[k]).map(([k, x]) => ({ k, ...x, on: now() - x.seen < 60, sum: x.up + x.down, names: Object.keys(x.names || {}).sort((a, b) => x.names[b] - x.names[a]) })).sort((a, b) => b.on - a.on || b.seen - a.seen || b.at - a.at);
/** The names of other apps are what they call themselves when they ask for the subscription. */
const title = (x) => (x.k === "v2ray" && x.names.length ? x.names.slice(0, 3).join(", ") : t(KIND[x.k]));

export function UseList({ u }) {
  const l = list(u), all = l.reduce((a, x) => a + x.sum, 0);
  if (!l.length) return <p class="mute">{t("Not seen yet. It appears here after the first connection.")}</p>;
  return <ul class="uses">{l.map((x) => <li><Kind k={x.k} on={x.on} dim={!x.seen} /><div class="grow"><div class="row"><span class="grow one">{x.k === "v2ray" && x.names.length ? <bdi>{title(x)}</bdi> : title(x)}</span><b>{x.seen ? bytes(x.sum) : ""}</b></div>
    {x.seen > 0 && <div class="bar"><i style={{ width: (all ? (x.sum / all) * 100 : 0) + "%" }} /></div>}
    <div class="row small mute"><span class="grow">{x.on ? <span class="good">{t("Connected now")}</span> : x.seen ? ago(x.seen) : t("Has the link, not connected yet")}</span>{x.seen > 0 && all > 0 && <span>{N(Math.round((x.sum / all) * 100))}%</span>}</div></div></li>)}</ul>;
}

/** The icons at the end of a user's row, and the statistics behind them. */
export function Uses({ u }) {
  const l = list(u), [open, set] = useState(false), ref = useRef(), card = useRef();
  useEffect(() => { if (!open) return; const f = (e) => { if (e.type === "scroll" ? !card.current?.contains(e.target) : e.type === "keydown" ? e.key === "Escape" : !ref.current?.contains(e.target)) set(false); }; const ev = ["mousedown", "keydown", "scroll"]; ev.forEach((x) => addEventListener(x, f, true)); return () => ev.forEach((x) => removeEventListener(x, f, true)); }, [open]);
  useLayoutEffect(() => { if (!open) return; const b = ref.current.getBoundingClientRect(), c = card.current, w = c.offsetWidth, hh = c.offsetHeight; c.style.left = Math.max(8, Math.min(innerWidth - w - 8, b.right - w)) + "px"; c.style.top = (b.bottom + 8 + hh > innerHeight ? Math.max(8, b.top - hh - 8) : b.bottom + 8) + "px"; }, [open]);
  if (!l.length) return <span class="mute">{"\u2013"}</span>;
  return <div class="usebox" ref={ref} onClick={(e) => e.stopPropagation()}><button type="button" class="usebtn" aria-expanded={open} aria-label={t("How {0} connects", u.name) + ": " + l.map(title).join(", ")} title={title(l[0])} onClick={() => set(!open)}>{l.slice(0, 3).map((x) => <Kind k={x.k} on={x.on} dim={!x.seen} />)}{l.length > 3 && <small>+{N(l.length - 3)}</small>}</button>
    {open && <div class="usecard" ref={card} role="dialog" aria-label={t("How {0} connects", u.name)}><h3>{t("How {0} connects", u.name)}</h3><UseList u={u} /></div>}</div>;
}

/** For everyone together, in the side column. */
export function UseSum({ apps }) {
  const l = ORDER.filter((k) => apps?.[k]).map((k) => [k, apps[k]]).sort((a, b) => b[1].bytes - a[1].bytes), all = l.reduce((a, [, x]) => a + x.bytes, 0);
  return l.length > 0 && <section class="card"><header><h2>{t("How users connect")}</h2></header><div class="body"><ul class="uses">{l.map(([k, x]) => <li><Kind k={k} /><div class="grow"><div class="row"><span class="grow one">{t(KIND[k])}</span><b>{bytes(x.bytes)}</b></div><div class="bar"><i style={{ width: (all ? (x.bytes / all) * 100 : 0) + "%" }} /></div><div class="small mute">{t("{0} users in 30 days", N(x.users))}</div></div></li>)}</ul></div></section>;
}
