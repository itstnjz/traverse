// The first page: the same planet, sky and glass as the home screen, with one thing to do.
import { h, Fragment } from "preact";
import { useState, useRef, useEffect } from "preact/hooks";
import { t, N, lang, setLang } from "./i18n.js";
import { I, Logo, Sheet } from "./ui.jsx";
import { parseLink } from "./engine.js";
import { bridge } from "./bridge.js";
import { startGlobe } from "./globe.js";
import { PhoneSign } from "./tv.jsx";
import { Scanner } from "./scan.jsx";
import { DataNote } from "./settings.jsx";
import { hasSupport, openSupport, closeSupport, supportOn } from "./support.js";

/** How to get the code or link, and what to do with it. */
const HOW = [["link", "Open the link you were sent", "After buying a plan you get a link, by message or email. Open it on any phone or computer."],
  ["qr", "Find the code on that page", "The page shows a QR code and a Copy link button. Both hold your plan."],
  ["camera", "Scan the code, or paste the link", "On another screen: tap Scan QR code and point the camera at it. On this device: tap Copy link there, then Paste here."],
  ["power2", "Connect", "Your plan appears at once. Press the round power button, and you are protected."]];

export function Start({ add, clip, learn }) {
  const [step, setStep] = useState(0), [url, setU] = useState(""), [err, setE] = useState(""), [busy, setB] = useState(false), [scan, setScan] = useState(false), [how, setHow] = useState(false), [help, setHelp] = useState(supportOn() ? "on" : ""), [, again] = useState(0), field = useRef(), cv = useRef(), base = useRef(), globe = useRef();
  useEffect(() => { const g = (globe.current = startGlobe(cv.current)), put = () => { if (!cv.current || !base.current) return; const c = cv.current.getBoundingClientRect(), b = base.current.getBoundingClientRect(); if (c.width) g.place(c.width / 2, b.top - c.top + 26, 60); }, ro = new ResizeObserver(put); ro.observe(cv.current); ro.observe(base.current); put(); learn?.().then(() => again(Math.random()), () => {}); return () => { ro.disconnect(); g.stop(); }; }, []);
  useEffect(() => { globe.current.show(!scan && !how); }, [scan, how]);
  useEffect(() => { globe.current.set(busy || help === "go" ? "connecting" : help === "on" ? "on" : "off"); }, [busy, help]);
  const words = () => { setLang(lang === "fa" ? "en" : "fa"); const d = document.documentElement; d.lang = lang; d.dir = lang === "fa" ? "rtl" : "ltr"; again(Math.random()); };
  const support = async () => { setHelp("go"); setE(""); try { const ok = await openSupport(); setHelp(ok ? "on" : "no"); return ok; } catch (e) { setHelp("no"); setE(t(e.message)); return false; } };
  const toggle = () => { if (help === "on" || help === "go") { setHelp(""); closeSupport(); } else support(); };
  const take = async (text) => {
    const u = text.trim(), links = u.split(/\s+/).filter((x) => parseLink(x)); if (!links.length && !/^https?:\/\/\S+$/i.test(u)) return setE(t("That is not a subscription link or config"));
    setB(true); setE("");
    if (links.length) return add("", links).catch((x) => { setE(x.message); setB(false); });
    // A link that is blocked mostly stays silent. So after a few seconds the support connection is looked for as well, and the
    // first answer counts, whichever way it came.
    let over = false, why = null; const had = supportOn(); const still = () => !over && (over = true), direct = add(u, null, still).then(() => true, (x) => { why = x; return false; });
    if (await Promise.race([direct, new Promise((r) => setTimeout(() => r(false), 3500))])) return;
    if (!over && !had && hasSupport() && (await support()) && !over) await add(u, null, still).catch((x) => { why = x; });
    if (await direct || over) return; setE(why?.message || t("The link did not answer. Check your internet, or ask for a new link.")); setB(false);
  };
  const paste = async () => { try { const s = (await clip()).trim(); if (s) { setU(s); setE(""); } } catch {} };
  return <><div class="frame start"><div class="stage"><section class={"page on s" + step}><div class="globe" ref={cv} aria-hidden="true" /><div class="lead"><Logo /><button class="lang" onClick={words} lang={lang === "fa" ? "en" : "fa"}><I n="lang" />{lang === "fa" ? "English" : "فارسی"}</button></div><div class="sky" />
    <div class="base" ref={base}>{!step ? <div class="hello" key="0"><h1>{t("Internet without borders")}</h1><p class="mute">{t("AcclineVPN finds a way through and keeps to the fastest one.")}</p>
        <ul>{[["bolt", "Fastest route", "It tries every way out"], ["safe", "Protected", "Your address stays hidden"], ["globe", "Many countries", "Change with one tap"]].map(([i, a, b]) => <li key={i}><span class="ri"><I n={i} /></span><b>{t(a)}</b><small>{t(b)}</small></li>)}</ul>
        <button class="btn slide" onClick={() => { setStep(1); if (!bridge.tv && matchMedia("(pointer: fine)").matches) setTimeout(() => field.current?.focus({ preventScroll: true }), 420); }}>{t("Get started")}<I n="next" c={lang === "fa" ? "flip" : ""} /></button></div>
      : <div class="hello" key="1"><h1>{t("Add your subscription")}</h1><p class="mute">{t(bridge.ext ? "Paste the link from your provider." : bridge.tv ? "The easiest way is with your phone." : "Scan the QR code from your provider, or paste the link.")}</p>
        {bridge.ext ? null : bridge.tv ? <PhoneSign take={take} busy={busy} /> : <div class="card entry"><button class="qrbtn" onClick={() => { setE(""); setScan(true); }}><span class="ri"><I n="qr" /></span><span class="grow"><b>{t("Scan QR code")}</b><small>{t("With the camera, or from a picture")}</small></span><I n="next" c={"chev" + (lang === "fa" ? " flip" : "")} /></button>
          <button class="howbtn" onClick={() => setHow(true)} aria-haspopup="dialog"><I n="help" />{t("Instructions")}</button></div>}
        <form noValidate style={bridge.ext ? "margin-top:18px" : undefined} onSubmit={(e) => { e.preventDefault(); take(url); }}><div class="field"><I n="link" /><input ref={field} aria-label={t("Subscription link")} type="url" inputMode="url" autocomplete="off" spellcheck={false} placeholder="https://" value={url} onInput={(e) => { setU(e.target.value); setE(""); }} />{!bridge.tv && <button type="button" onClick={paste}>{t("Paste")}</button>}</div>
          {hasSupport() && <button type="button" class={"help " + help} role="switch" aria-checked={help === "on"} onClick={toggle}><span class="ri"><I n="help2" /></span><span class="grow"><b>{t("Support connection")}</b><small>{t({ "": "Is your internet restricted? Turn this on to sign in.", go: "Looking for a way through", on: "On, only for signing in to AcclineVPN", no: "No way through was found. Tap to try again." }[help])}</small></span><span class={"k" + (help === "go" ? " go" : "")} /></button>}
          <p class="err" role="alert">{err}</p>
          <div class="duo3"><button type="button" class="ib" aria-label={t("Back")} onClick={() => setStep(0)}><I n="back" c={lang === "fa" ? "flip" : ""} /></button><button class="btn" disabled={busy || !url}>{busy ? t("Adding") : bridge.platform === "ios" ? t("Agree and add") : t("Add")}</button></div></form>{bridge.platform === "ios" && <><h2 class="notehead">{t("Before you connect: your data")}</h2><DataNote /></>}</div>}</div></section></div></div>
    <Sheet open={how} close={() => setHow(false)} title={t("Instructions")} c="howto"><ol class="how">{HOW.map(([i, a, b], n) => <li key={i}><span class="ri"><I n={i} /></span><div><b>{N(n + 1)}. {t(a)}</b><p>{t(b)}</p></div></li>)}</ol>
      <div class="duo3"><button class="btn" onClick={() => { setHow(false); setScan(true); }}><I n="qr" />{t("Scan QR code")}</button></div></Sheet>
    {scan && <Scanner close={() => setScan(false)} found={(s) => { setScan(false); setU(s); take(s); }} />}</>;
}
