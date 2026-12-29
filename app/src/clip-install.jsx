// What the Home Screen page shows in Safari: how to put the app on the iPhone.
import { h, Fragment } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { t, N, lang, setLang } from "./i18n.js";
import { I, Logo, LangSeg } from "./ui.jsx";
import { startGlobe } from "./globe.js";
import { pick, setPalette } from "./theme.js";
import { LIGHT, DARK, iconOf } from "./palettes.js";
const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1), safari = /Version\/[\d.]+.*Safari/.test(navigator.userAgent) && (!isSecureContext || "serviceWorker" in navigator);
const toSafari = +(/OS (\d+)_/.exec(navigator.userAgent)?.[1] || 17) >= 17 ? () => { location.href = location.href.replace(/^https:/, "x-safari-https:"); } : null;
export const Steps = ({ list }) => <ol class="how">{list.map(([a, b, x], i) => <li key={i}><span class="n">{N(i + 1)}</span><b>{a}</b><p class="mute">{b}</p>{x}</li>)}</ol>;
export const Mock = ({ a, on }) => <div class="ioscell" aria-hidden="true"><span>{a}</span><I n={on ? "check" : "next"} /></div>;
export function Install({ d, base }) {
  const sky = useRef(), [, again] = useState(0), can = d.ready && d.now.can; document.documentElement.lang = lang; document.documentElement.dir = lang === "fa" ? "rtl" : "ltr";
  useEffect(() => { const g = startGlobe(sky.current), put = () => g.place(sky.current.clientWidth / 2, sky.current.clientHeight - 46, 60), ro = new ResizeObserver(put); ro.observe(sky.current); put(); return () => { ro.disconnect(); g.stop(); }; }, []);
  const why = !d.now.can ? { limited: "Your data is used up", expired: "Your plan has ended", paused: "Paused for a few minutes: too many devices", disabled: "This plan is turned off" }[d.now.status] : !d.ready ? "This plan has no location that works with the iPhone's own VPN." : !iphone ? "Open this page on an iPhone to add it." : !safari ? "Open this page in Safari to add it." : "";
  return <main class="install"><div class="skybox"><div class="globe" ref={sky} aria-hidden="true" /><div class="bar"><Logo /></div></div><div class="base"><img class="appicon" src={"icon.png?c=" + pick.icon} alt="" /><div class="info"><h1>{t("Put AcclineVPN on your Home Screen")}</h1><p>{t("The same app as on Android and Mac, with its own icon.")}</p></div>
    {can && <div class="dots" role="group" aria-label={t("Color of the app and its icon")}>{[[LIGHT, false], [DARK, true]].map(([l, d]) => l.map((p) => { const c = iconOf(p.k); return <button key={p.k} aria-label={t(p.n)} aria-pressed={pick.icon === p.k} style={{ background: `radial-gradient(circle,${c.mark} 0 8px,transparent 9px),linear-gradient(${c.back.join()})` }} onClick={() => { setPalette(p.k, d); again(Math.random()); }} />; }))}</div>}
    {can && <div class="card"><Steps list={[[t("Add AcclineVPN"), t("Tap the button, then Allow.")], [t("Install it in Settings"), t("Open Settings and tap Profile Downloaded near the top, then Install. If you added the VPN before, this replaces it."), <Mock a="Profile Downloaded" />], [t("Open it from the Home Screen"), t("Tap the AcclineVPN icon and press the power button.")]]} /></div>}
    {why ? <><p class="nope mid b">{t(why)}</p>{can && iphone && !safari && toSafari && <button class="btn" onClick={toSafari}>{t("Open in Safari")}</button>}</> : <a class="btn" href={`${base}/acclinevpn.mobileconfig?c=${pick.icon}&l=${lang}`}>{t("Add AcclineVPN")}</a>}
    <a class="btn soft" href={base}>{t("Your plan and other devices")}</a><LangSeg set={(l) => { setLang(l); again(Math.random()); }} /></div></main>;
}
