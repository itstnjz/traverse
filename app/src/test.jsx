// The iPhone and web version: a speed test and nothing else. It contains no VPN code.
import { h, render } from "preact";
import { useState } from "preact/hooks";
import { LangSeg, Seg, Logo } from "./ui.jsx";
import { Speed } from "./speed.jsx";
import { mode, setTheme } from "./theme.js";
import { t, lang, setLang } from "./i18n.js";
function App() {
  const [, force] = useState(0), again = () => force(Math.random()); document.documentElement.lang = lang; document.documentElement.dir = lang === "fa" ? "rtl" : "ltr";
  return <div class="frame"><div class="stage"><div class="page on"><Logo /><Speed on label={() => t("Your connection")} extra={<div class="set" style="margin-top:22px"><div class="card pair"><span class="grow b">{t("Appearance")}</span><Seg label={t("Appearance")} list={[["auto", t("Auto")], ["light", t("Light")], ["dark", t("Dark")]]} on={mode} set={(m) => { setTheme(m); again(); }} /></div><div class="card pair"><span class="grow b">{t("Language")}</span><LangSeg set={(l) => { setLang(l); again(); }} /></div></div>} /></div></div></div>;
}
render(<App />, document.getElementById("app"));
