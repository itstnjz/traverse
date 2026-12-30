import { MARK, WORD } from "../../app/src/mark.js";
import { cityName } from "../../app/src/cities.js";
const api = globalThis.browser || globalThis.chrome, $ = (id) => document.getElementById(id);
const TEXT = {
  en: {
    welcome: "Add your link", welcomeB: "Copy your subscription link from your page and paste it here.", add: "Add link", location: "Location",
    off: "Not connected", offB: "Press the button to connect", on: "Connected", onB: "This browser goes through AcclineVPN", connecting: "Connecting…",
    direct: "Open Iranian sites directly", directB: "Sites ending in .ir skip the VPN", only: "Protects this browser only", remove: "Remove link", sure: "Tap again to remove", on_: "Turn on", off_: "Turn off",
    used: (a, b) => (b ? `${a} of ${b} GB` : `${a} GB used`), days: (n) => (n === 1 ? "1 day left" : `${n} days left`), today: "Ends today", never: "No end date", later: (n) => `${n} days from first use`,
    private: { chrome: "Private windows: allow this extension in Incognito in its settings.", firefox: "Private windows: allow this extension in private windows in Add-ons." },
    error: {
      badlink: "This link did not work. Copy it again from your page.", offline: "The server can't be reached. Check your internet.", notready: "Browser access isn't available yet. Please contact your seller.",
      limited: "Your data is used up. Renew your plan.", expired: "Your plan has ended. Renew it to connect.", paused: "Your plan is paused. Please contact your seller.",
      blocked: "Your network does not let the browser reach the server. Try another internet, or use the AcclineVPN app.", noway: "This location did not answer. Choose another one.",
      other: "Another extension controls the proxy. Turn it off, then try again.", policy: "Your organization controls the proxy on this computer.",
    },
  },
  fa: {
    welcome: "لینک‌تان را اضافه کنید", welcomeB: "لینک اشتراک را از صفحه‌تان کپی کنید و اینجا بچسبانید.", add: "افزودن لینک", location: "لوکیشن",
    off: "وصل نیست", offB: "برای اتصال دکمه را بزنید", on: "وصل است", onB: "این مرورگر از AcclineVPN رد می‌شود", connecting: "در حال اتصال…",
    direct: "سایت‌های ایرانی مستقیم باز شوند", directB: "سایت‌های ‎.ir از VPN رد نمی‌شوند", only: "فقط همین مرورگر را محافظت می‌کند", remove: "حذف لینک", sure: "برای حذف دوباره بزنید", on_: "روشن کردن", off_: "خاموش کردن",
    used: (a, b) => (b ? `${a} از ${b} گیگ` : `${a} گیگ مصرف شده`), days: (n) => `${n} روز مانده`, today: "امروز تمام می‌شود", never: "بدون تاریخ پایان", later: (n) => `${n} روز از اولین استفاده`,
    private: { chrome: "برای پنجرهٔ ناشناس: در تنظیمات افزونه، اجرا در Incognito را روشن کنید.", firefox: "برای پنجرهٔ خصوصی: در بخش Add-ons اجرا در پنجرهٔ خصوصی را روشن کنید." },
    error: {
      badlink: "این لینک کار نکرد. دوباره از صفحه‌تان کپی کنید.", offline: "به سرور دسترسی نیست. اینترنت‌تان را بررسی کنید.", notready: "دسترسی مرورگر هنوز آماده نیست. به فروشنده خبر دهید.",
      limited: "حجم‌تان تمام شده. اشتراک را تمدید کنید.", expired: "اشتراک‌تان تمام شده. برای اتصال تمدیدش کنید.", paused: "اشتراک‌تان متوقف است. به فروشنده خبر دهید.",
      blocked: "اینترنت شما اجازه نمی‌دهد مرورگر به سرور برسد. اینترنت دیگری را امتحان کنید یا از برنامهٔ AcclineVPN استفاده کنید.", noway: "این لوکیشن جواب نداد. لوکیشن دیگری انتخاب کنید.",
      other: "افزونهٔ دیگری پراکسی را در دست دارد. خاموشش کنید و دوباره امتحان کنید.", policy: "پراکسی این کامپیوتر در دست سازمان شماست.",
    },
  },
};
let v = null, lang = "en", T = TEXT.en, open = false, sure = 0;
const send = async (m) => { const x = await api.runtime.sendMessage(m); if (x) { v = x; draw(); } return x; };

const svg = (paths, box, cls) => `<svg class="${cls}" viewBox="${box}" aria-hidden="true">${paths.map((d) => `<path d="${d}"/>`).join("")}</svg>`;
document.querySelector(".logo").innerHTML = svg(MARK, "0 0 32 32", "m") + svg(WORD, "0 -1 429 41", "w"); // drawn from the app's own shapes

const region = (cc) => { try { return new Intl.DisplayNames([lang], { type: "region" }).of(cc) || cc; } catch { return cc; } };
const title = (s) => (s.cc ? (s.city ? `${region(s.cc)} · ${cityName(s.city, lang)}` : region(s.cc)) : s.name);
const flag = (cc) => (/^[A-Z]{2}$/.test(cc) ? `flags/${cc}.svg` : "icons/on48.png");
const num = (x) => x.toLocaleString(lang === "fa" ? "fa-IR" : "en-US", { maximumFractionDigits: 1 });

function draw() {
  if (!v) return;
  lang = v.lang || (/^fa/.test(navigator.language) ? "fa" : "en"); T = TEXT[lang];
  Object.assign(document.documentElement, { lang, dir: lang === "fa" ? "rtl" : "ltr" });
  for (const e of document.querySelectorAll("[data-t]")) e.textContent = T[e.dataset.t];
  $("lang").textContent = lang === "fa" ? "English" : "فارسی";
  $("setup").hidden = !!v.link; $("home").hidden = !v.link;
  $("adderr").textContent = !v.link && v.error ? T.error[v.error] || "" : "";
  if (!v.link) return;
  const st = v.busy ? "connecting" : v.on ? "on" : "off", d = v.data || {}, list = d.servers || [], cur = list.find((s) => s.user === v.user);
  $("power").className = st; $("power").setAttribute("aria-pressed", v.on); $("power").setAttribute("aria-label", v.on ? T.off_ : T.on_);
  $("st").textContent = T[st]; $("sub").textContent = st === "off" ? T.offB : st === "on" ? T.onB : d.brand || "";
  $("err").textContent = !v.on && !v.busy && v.error ? T.error[v.error] || "" : "";
  $("place").hidden = !cur;
  if (cur) { $("place").querySelector("img").src = flag(cur.cc); $("place").querySelector("b").textContent = title(cur); }
  $("place").disabled = list.length < 2 || !!v.busy; $("place").setAttribute("aria-expanded", open && list.length > 1);
  $("places").hidden = !open || list.length < 2;
  $("places").replaceChildren(...list.map((s) => {
    const li = document.createElement("li"), b = document.createElement("button"), i = new Image(30, 30), t = document.createElement("span");
    i.src = flag(s.cc); i.alt = ""; t.textContent = title(s); b.type = "button"; b.setAttribute("aria-current", s.user === v.user);
    b.onclick = () => { open = false; v.user = s.user; if (v.on) v.busy = "connecting"; draw(); send({ do: "place", user: s.user }); };
    b.append(i, t); li.append(b); return li;
  }));
  const gb = (x) => num(x / 1e9);
  $("used").textContent = v.data ? T.used(gb(d.used || 0), d.quota ? gb(d.quota) : "") : "";
  const left = d.expires ? Math.ceil((d.expires - Date.now() / 1000) / 86400) : 0;
  $("days").textContent = !v.data ? "" : d.expires ? (left > 1 ? T.days(left) : left === 1 ? T.today : "") : d.days ? T.later(d.days) : T.never;
  document.querySelector(".meter").hidden = !d.quota;
  document.querySelector(".meter i").style.width = Math.min(100, d.quota ? (100 * d.used) / d.quota : 0) + "%";
  $("direct").setAttribute("aria-checked", v.direct);
  $("remove").textContent = sure ? T.sure : T.remove;
}

$("add").onsubmit = async (e) => { e.preventDefault(); const b = e.target.querySelector("button"); b.disabled = true; await send({ do: "add", text: $("link").value }); b.disabled = false; };
$("link").onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("add").requestSubmit(); } };
$("power").onclick = () => { if (v.busy) return; const on = v.on; v.busy = on ? "" : "connecting"; v.on = false; v.error = ""; draw(); send({ do: on ? "disconnect" : "connect" }); };
$("place").onclick = () => { open = !open; draw(); };
$("direct").onclick = () => { v.direct = !v.direct; draw(); send({ do: "direct", on: v.direct }); };
$("lang").onclick = () => { v.lang = lang === "fa" ? "en" : "fa"; draw(); send({ do: "lang", lang: v.lang }); };
$("remove").onclick = () => {
  if (!sure) { sure = setTimeout(() => { sure = 0; draw(); }, 3000); return draw(); }
  clearTimeout(sure); sure = 0; $("link").value = ""; send({ do: "remove" });
};
api.extension.isAllowedIncognitoAccess?.().then((ok) => { if (ok) return; $("private").hidden = false; $("private").textContent = TEXT[v?.lang || (/^fa/.test(navigator.language) ? "fa" : "en")].private[api.proxy.onRequest ? "firefox" : "chrome"]; });
// The background may be busy connecting when the popup is opened: ask until it has settled.
const watch = async () => { await send({ do: "state" }); if (v?.busy) setTimeout(watch, 500); };
watch().then(() => send({ do: "refresh" }));
