// The iPhone and web version: a speed test and nothing else. It contains no VPN code.
import { h, render } from "preact";
import { useState } from "preact/hooks";
import { Speed, LangSeg } from "./ui.jsx";
import { t, lang, setLang } from "./i18n.js";
function App() {
  const [, force] = useState(0); document.documentElement.lang = lang; document.documentElement.dir = lang === "fa" ? "rtl" : "ltr";
  return <div class="frame"><div class="stage"><div class="page on"><Speed on label={() => t("Your connection")} /><div style="display:flex;align-items:center;margin-top:28px"><span class="grow mute">{t("Language")}</span><LangSeg lang={lang} set={(l) => { setLang(l); force(Math.random()); }} /></div></div></div></div>;
}
render(<App />, document.getElementById("app"));
