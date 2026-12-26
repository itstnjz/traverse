// The first page: the same planet, sky and glass as the home screen, with one thing to do.
import { h, Fragment } from "preact";
import { useState, useRef, useEffect } from "preact/hooks";
import { t, lang, setLang } from "./i18n.js";
import { I, Logo, LangSeg } from "./ui.jsx";
import { parseLink } from "./engine.js";
import { bridge } from "./bridge.js";
import { startGlobe } from "./globe.js";
import { Scanner } from "./scan.jsx";
import { DataNote } from "./settings.jsx";

export function Start({ add, clip }) {
  const [step, setStep] = useState(0), [url, setU] = useState(""), [err, setE] = useState(""), [busy, setB] = useState(false), [scan, setScan] = useState(false), [, again] = useState(0), field = useRef(), cv = useRef(), base = useRef(), globe = useRef();
  useEffect(() => { const g = (globe.current = startGlobe(cv.current)), put = () => { if (!cv.current || !base.current) return; const c = cv.current.getBoundingClientRect(), b = base.current.getBoundingClientRect(); if (c.width) g.place(c.width / 2, b.top - c.top + 26, 60); }, ro = new ResizeObserver(put); ro.observe(cv.current); ro.observe(base.current); put(); return () => { ro.disconnect(); g.stop(); }; }, []);
  useEffect(() => { globe.current.show(!scan); }, [scan]);
  useEffect(() => { globe.current.set(busy ? "connecting" : "off"); }, [busy]);
  const words = () => { setLang(lang === "fa" ? "en" : "fa"); const d = document.documentElement; d.lang = lang; d.dir = lang === "fa" ? "rtl" : "ltr"; again(Math.random()); };
  const take = async (text) => {
    const u = text.trim(), links = u.split(/\s+/).filter((x) => parseLink(x)); if (!links.length && !/^https?:\/\/\S+$/i.test(u)) return setE(t("That is not a subscription link or config"));
    setB(true); setE(""); try { links.length ? await add("", links) : await add(u); } catch (x) { setE(x.message); setB(false); }
  };
  const paste = async () => { try { const s = (await clip()).trim(); if (s) { setU(s); setE(""); } } catch {} };
  return <><div class="frame start"><div class="stage"><section class={"page on s" + step}><div class="globe" ref={cv} aria-hidden="true" /><div class="lead"><Logo /><button class="lang" onClick={words} lang={lang === "fa" ? "en" : "fa"}><I n="lang" />{lang === "fa" ? "English" : "فارسی"}</button></div><div class="sky" />
    <div class="base" ref={base}>{!step ? <div class="hello" key="0"><h1>{t("Internet without borders")}</h1><p class="mute">{t("AcclineVPN finds a way through and keeps to the fastest one.")}</p>
        <ul>{[["fast", "Fastest route", "It tries every way out"], ["safe", "Protected", "Your address stays hidden"], ["globe", "Many countries", "Change with one tap"]].map(([i, a, b]) => <li key={i}><span class="ri"><I n={i} /></span><b>{t(a)}</b><small>{t(b)}</small></li>)}</ul>
        <button class="btn slide" onClick={() => { setStep(1); if (matchMedia("(pointer: fine)").matches) setTimeout(() => field.current?.focus({ preventScroll: true }), 420); }}>{t("Get started")}<I n="next" c={lang === "fa" ? "flip" : ""} /></button></div>
      : <div class="hello" key="1"><h1>{t("Add your subscription")}</h1><p class="mute">{t("Scan the QR code from your provider, or paste the link.")}</p>
        <button class="qrbtn" onClick={() => { setE(""); setScan(true); }}><span class="ri"><I n="qr" /></span><span class="grow"><b>{t("Scan QR code")}</b><small>{t("With the camera, or from a picture")}</small></span><I n="next" c="chev" /></button>
        <form noValidate onSubmit={(e) => { e.preventDefault(); take(url); }}><div class="field"><I n="link" /><input ref={field} aria-label={t("Subscription link")} type="url" inputMode="url" autocomplete="off" spellcheck={false} placeholder="https://" value={url} onInput={(e) => { setU(e.target.value); setE(""); }} /><button type="button" onClick={paste}>{t("Paste")}</button></div><p class="err" role="alert">{err}</p>
          <div class="duo3"><button type="button" class="ib" aria-label={t("Back")} onClick={() => setStep(0)}><I n="back" c={lang === "fa" ? "flip" : ""} /></button><button class="btn" disabled={busy || !url}>{busy ? t("Adding") : bridge.platform === "ios" ? t("Agree and add") : t("Add")}</button></div></form>{bridge.platform === "ios" && <><h2 class="notehead">{t("Before you connect: your data")}</h2><DataNote /></>}</div>}</div></section></div></div>
    {scan && <Scanner close={() => setScan(false)} found={(s) => { setScan(false); setU(s); take(s); }} />}</>;
}
