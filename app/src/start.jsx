import { h, Fragment } from "preact";
import { useState, useRef, useEffect } from "preact/hooks";
import { t, lang, setLang } from "./i18n.js";
import { I, Logo, LangSeg } from "./ui.jsx";
import { parseLink } from "./engine.js";
import { bridge } from "./bridge.js";
import { DataNote } from "./settings.jsx";

/* What Flux does, as a picture: it tries every way out and keeps the one that opens. */
const Doors = () => <div class="doors" aria-hidden="true"><svg class="wire" viewBox="0 0 320 340" preserveAspectRatio="none"><path d="M160 34v26M84 172v40q0 22 22 22h32M236 172v40q0 22-22 22h-32M160 256v24" /><path class="flow" d="M160 34v26M236 172v40q0 22-22 22h-32M160 256v24" /></svg>
  <span class="chip a">{t("Your device")}</span><div class="panel">{[["bridge", "Bridge"], ["wave", "UDP"], ["lock", "Direct"], ["cloud", "Cloudflare"]].map(([i, l], k) => <div class={"door d" + k} key={i}><span class="k"><I n={i} /></span><b>{t(l)}</b><i class="st"><I n={k === 3 ? "check" : "x"} /></i></div>)}</div><span class="chip b">{t("The fastest open route")}</span><span class="chip c">{t("Open internet")}</span></div>;

export function Start({ add, clip }) {
  const [step, setStep] = useState(0), [go, setGo] = useState(false), [url, setU] = useState(""), [err, setE] = useState(""), [busy, setB] = useState(false), [, again] = useState(0), field = useRef();
  useEffect(() => { if (step) setTimeout(() => field.current?.focus({ preventScroll: true }), 420); }, [step]);
  const next = () => { if (go) return; setGo(true); setTimeout(() => { setStep(1); setGo(false); }, 330); };
  const send = async (e) => { e.preventDefault(); const u = url.trim(), links = u.split(/\s+/).filter((x) => parseLink(x)); if (links.length) { setB(true); try { await add("", links); } catch (x) { setE(x.message); setB(false); } return; } if (!/^https?:\/\/\S+$/i.test(u)) return setE(t("That is not a subscription link or config")); setB(true); setE(""); try { await add(u); } catch (x) { setE(x.message); setB(false); } };
  return <div class="frame start"><div class="stage">
    <section class={"page s0 " + (step ? "l" : "on")} aria-hidden={!!step}><div class="lead"><Logo /><LangSeg set={(l) => { setLang(l); const d = document.documentElement; d.lang = l; d.dir = l === "fa" ? "rtl" : "ltr"; again(Math.random()); }} /></div>
      <h1 class="big" aria-label={t("Internet without borders")}>{lang === "fa" ? <>اینترنت<br /><span>بدون مرز <i class="tog" /></span></> : <>Internet without<br /><span>b<i class="tog" />rders</span></>}</h1><p class="mute c">{t("Traverse finds a way through and keeps to the fastest one.")}</p><Doors />
      <button class={"slide" + (go ? " go" : "")} onClick={next}><span class="k"><Mk /></span><b>{t("Get started")}</b><span class="ar"><I n="next" c={lang === "fa" ? "flip" : ""} /><I n="next" c={lang === "fa" ? "flip" : ""} /></span></button></section>
    <section class={"page s1 " + (step ? "on" : "r")} aria-hidden={!step}><button class="ib" aria-label={t("Back")} onClick={() => setStep(0)}><I n="back" c={lang === "fa" ? "flip" : ""} /></button><div class="grow" /><h1 class="big s">{t("Add your subscription")}</h1><p class="mute c">{t("Paste your subscription link, or one or more config links.")}</p>
      <form noValidate onSubmit={send}><div class="field"><input ref={field} tabIndex={step ? 0 : -1} aria-label={t("Subscription link")} type="url" inputMode="url" autocomplete="off" spellcheck={false} placeholder="https://" value={url} onInput={(e) => { setU(e.target.value); setE(""); }} /><button type="button" onClick={async () => { try { setU((await clip()).trim()); setE(""); } catch {} }}>{t("Paste")}</button></div><p class="err" role="alert">{err}</p><button class="btn" disabled={busy || !url}>{busy ? t("Adding") : bridge.platform === "ios" ? t("Agree and add") : t("Add")}</button></form>{bridge.platform === "ios" && <><h2 class="notehead">{t("Before you connect: your data")}</h2><DataNote /></>}<div class="grow" /></section></div></div>;
}
const Mk = () => <svg class="m" viewBox="0 0 32 32"><path d="M1.500 5h9.400l-2.070 6.800H1.500zM14.200 5h7.200l-7 23H7.200zM24.700 5H31l-2.070 6.800h-6.300z" /></svg>;
