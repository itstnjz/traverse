// The home screen and the line about its maker: shared by the apps and the browser extension (ext/src/popup.jsx).
import { h, Fragment } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { bridge } from "./bridge.js";
import { startGlobe } from "./globe.js";
import { stretch } from "./drag.js";
import { t, N, lang, city } from "./i18n.js";
import { MAKER } from "./mark.js";
import { I, Logo, Mark } from "./ui.jsx";
import { Protected } from "./check.jsx";
const clock = (s) => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((x) => N(x).padStart(2, N(0))).join(":");
export function Home({ net, check, busy, cls, to, from, st, seek, stat, since, err, toggle, shown, link, top, children }) {
  const cv = useRef(), pw = useRef(), globe = useRef(), tag = useRef(), base = useRef(), [, tick] = useState(0);
  useEffect(() => {
    // The name rides on the planet, so it is moved with every picture and without rendering the page again.
    const g = (globe.current = startGlobe(cv.current, (x, y, v) => { const e = tag.current; if (!e) return; e.style.setProperty("--v", v); e.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) scale(${0.7 + 0.3 * v})`; }));
    const put = () => { if (!cv.current || !pw.current) return; const c = cv.current.getBoundingClientRect(), p = pw.current.getBoundingClientRect(); if (p.width) g.place(p.left - c.left + p.width / 2, p.top - c.top + p.height / 2, pw.current.offsetWidth / 2); }, ro = new ResizeObserver(put); ro.observe(cv.current); ro.observe(pw.current.parentElement); put(); if (globalThis.__fast) globalThis.__globe = g; return () => { ro.disconnect(); g.stop(); };
  }, []);
  useEffect(() => stretch(base.current), []);
  const spotKey = to ? to.c + to.n + "/" + (from?.c || "") : "";
  useEffect(() => globe.current.aim(to, from), [spotKey]);
  useEffect(() => globe.current.set(st, Math.min(1, Math.log10(1 + stat.down) / 2.4)), [st, stat.down]);
  useEffect(() => globe.current.show(shown && !busy), [shown, busy]); // under a sheet it is only a blur
  useEffect(() => { if (st !== "on" || !shown) return; const i = setInterval(() => tick(Date.now()), 1000); return () => clearInterval(i); }, [st, shown]);
  const word = { on: "Connected", connecting: "Connecting", error: "Could not connect", off: "Not connected" }[st], line = !net && st !== "on" ? t(st === "connecting" ? "Waiting for the internet. It connects by itself." : "Turn on Wi-Fi or mobile data.") : !net ? t("It goes on by itself when the internet is back.") : st === "on" ? <span class="ltr">{clock(Math.max(0, Math.round((Date.now() - since) / 1000)))}</span> : st === "connecting" ? t(seek === -2 ? "Waiting for the internet. It connects by itself." : seek === -3 ? "No answer yet. Trying again in a moment." : seek === -6 ? "Building a path through the Tor network. This can take a minute." : seek === -5 ? "Going on to the second server" : seek === -4 ? "Measuring the ping of every route" : seek < 0 ? "Measuring the speed of each route" : seek > 1 ? "Looking for another open route" : "Finding the fastest route") : st === "error" ? err || t("Try another location, or check your internet.") : t(bridge.tv ? "Press OK to connect" : "Tap to connect");
  return <div class={cls + " home"}><div class="globe" ref={cv} aria-hidden="true" /><div class="spot" ref={tag} aria-hidden="true">{to && <span><img src={`flags/${to.c}.svg`} alt="" />{city(to.n)}</span>}</div><div class="hud">{top || <div class="bar"><Logo /></div>}{link}</div><div class="sky" />
    <div class="base" ref={base}><button ref={pw} class={"power " + st} onClick={toggle} aria-pressed={st === "on"} aria-label={t(st === "on" || st === "connecting" ? "Disconnect" : "Connect")}><span class="orbit" /><I n="power" /></button>
      <div class="info" role="status"><h1 key={st + lang + net}>{t(net || st === "connecting" ? word : "No internet connection")}</h1><p>{line}</p></div><Protected on={st === "on"} net={net} tap={check} />{children}</div></div>;
}
/** Whose app this is. */
export const Maker = () => <footer class="maker"><div class="mk"><Mark /></div><b dir="ltr">AcclineVPN {__VERSION__}</b><span class="by" dir="ltr" role="img" aria-label="by Accountor"><i>by</i><svg viewBox="0 -1 427 41" aria-hidden="true">{MAKER.map((d) => <path key={d} d={d} />)}</svg></span><p>{t("AcclineVPN is a product of the Accountor company.")}</p><p class="ltr">© {new Date().getFullYear()} Accountor</p><button onClick={() => bridge.openUrl("https://accountor.ac")}>accountor.ac</button><small>{t("Icons")}: <span class="ltr">Solar, 480 Design (CC BY 4.0)</span></small></footer>;
