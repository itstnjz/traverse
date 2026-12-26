// The customer's page, in the look of the AcclineVPN app. First the plan at a glance, then one question: how do I connect the
// device in my hand? Everything else is folded.
import ICONS from "./icons.json";
import { planet } from "./planet.js";
import { GEO } from "../../app/src/geo.js";
import { MARK } from "../../app/src/mark.js";
import { cityName } from "../../app/src/cities.js";
(() => {
  const $ = (id) => document.getElementById(id), ua = navigator.userAgent, base = location.pathname.replace(/\/$/, "");
  const here = /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1) ? "ios" : /Android/.test(ua) ? "android" : /Windows/.test(ua) ? "win" : /Mac/.test(ua) ? "mac" : "";
  const safari = /Version\/[\d.]+.*Safari/.test(ua), items = D.items || [], vpn = D.vpn || [], page = D.sub || location.href.split("#")[0];
  const keep = { get() { try { return localStorage.getItem("lang"); } catch { return null; } }, set(v) { try { localStorage.setItem("lang", v); } catch { /* private window */ } } };
  let lang = keep.get() || (/^fa/.test(navigator.language) ? "fa" : "en"), tab = here || "ios", anyway = false;

  const TEXT = {
    en: {
      gb: "GB", left: "left", used: (a, b) => `${a} of ${b} GB used`, usedOnly: (a) => `${a} GB used`, free: "Unlimited", freeSub: "data",
      ends: (d, n) => `Ends ${d}, ${n}`, ended: (d) => `Ended ${d}`, today: "today", days: (n) => (n === 1 ? "1 day left" : `${n} days left`), never: "No end date", waiting: (n) => `Your ${n === 1 ? "1 day starts" : n + " days start"} when you first connect`,
      stop: { limited: ["Your data is used up", "Renew your plan and this same link works again."], expired: ["Your plan has ended", "Renew it and this same link works again."], paused: ["Paused for a few minutes", "Too many devices were connected at once. Disconnect one and it comes back on its own."], disabled: ["This plan is turned off", "Contact the shop you bought it from."] },
      connect: { ios: "Connect your iPhone", android: "Connect your Android", win: "Connect your PC", mac: "Connect your Mac" }, choose: "Choose your device",
      add: "Add AcclineVPN to iPhone", s1: "Add the AcclineVPN app", s1b: "Tap Allow when the iPhone asks.", s2: "Install it in Settings", s2b: "Open the Settings app. Near the top, tap this:", s2c: "Then tap Install. The iPhone says the profile isn't signed, which is normal.", s3: "Open AcclineVPN", s3b: "Its icon is on your Home Screen. Press the power button, and pick any location right there.", all: "Without the app: every location in Settings, VPN", allB: "Get the profile",
      priv: "The file holds your password, so don't send it to anyone.",
      safari: "Open this page in Safari", safariB: "The browser you're in can't add a VPN. Copy the address, open Safari and paste it there.", copyPage: "Copy page address",
      fix: "It doesn't connect?", fixB: "Some networks block this type of VPN. An app gets through more often: install one of these from the App Store, come back, and tap its name.",
      a1: "Install an app", a1b: "Get one of these from the App Store: Streisand, Happ, V2Box or Hiddify.", a2: "Add your plan to it", a2b: "Come back here and tap the app you installed.", a3: "Connect", a3b: "Choose a location in the app and switch it on.",
      getMac: "Download for Mac", intel: "Older Mac with an Intel chip? Download this one", getAny: "Get the app", toSafari: "Copy address, open in Safari", copySub: "Copy subscription link", told: (n) => `${n} counts how much data each site uses on your plan. It keeps the names of the sites for 30 days, but not the pages or what you do there.`,
      get: { android: "Download for Android", win: "Download for Windows", "mac-arm64": "Download for Apple silicon", "mac-x64": "Download for Intel" },
      d1: "Install the AcclineVPN app", d1b: { android: "Open the file when it finishes. If Android asks, allow your browser to install it.", win: "Open the file when it finishes and follow the installer.", mac: "Most Macs since late 2020 have Apple silicon. To check, open the Apple menu, then About This Mac." },
      d2: "Copy your link", d2b: "This link holds your plan and every location.", d3: "Paste it and connect", d3b: "Open AcclineVPN, paste the link, then press the power button.",
      other: "Use another app", otherB: { android: "Already have one of these? Tap its name to add your plan.", win: "Already have Hiddify? Click it to add your plan. For v2rayN, copy your link and paste it in.", mac: "Already have one of these? Click its name to add your plan." }, oInstall: "Install one of these apps", oInstallB: { android: "Hiddify, Happ or v2rayNG.", win: "Hiddify or v2rayN.", mac: "Streisand, V2Box or Hiddify." },
      hand: { ios: "Continue on your iPhone", android: "Continue on your phone", win: "Continue on your PC", mac: "Continue on your Mac" }, scan: "Point its camera at this code. This page opens there with the right steps.", send: "Copy this page's address and open it on that computer.", sendP: "Copy this page's address and open it on that phone.", steps: "Show the steps here",
      link: "Your link", linkB: "For any VPN app, or another phone", copyLink: "Copy link", copy: "Copy", copied: "Copied",
      locs: "Single locations", locsB: (n) => (n === 1 ? "1 connection to copy" : `${n} connections to copy`), man: "Manual setup", manB: "WireGuard, OpenVPN and built-in VPN settings", login: "User name", pass: "Password", files: "iPhone, iPad, Mac", device: (n) => `WireGuard, device ${n}`, tg: "SOCKS5 in Telegram", swap: "فارسی", more: "More ways to connect",
      leftGB: "GB left", noLimit: "No limit", usedK: "Used", of: (a) => `of ${a} GB`, timeK: "Time left", dayU: (n) => (n === 1 ? "day" : "days"), noEnd: "No end", placesK: "Locations", placeU: (n) => (n === 1 ? "country" : "countries"),
    },
    fa: {
      gb: "گیگابایت", left: "باقی مانده", used: (a, b) => `${a} از ${b} گیگابایت مصرف شده`, usedOnly: (a) => `${a} گیگابایت مصرف شده`, free: "نامحدود", freeSub: "حجم",
      ends: (d, n) => `پایان ${d}، ${n}`, ended: (d) => `پایان: ${d}`, today: "امروز", days: (n) => `${n} روز مانده`, never: "بدون تاریخ پایان", waiting: (n) => `${n} روز شما با اولین اتصال شروع می‌شود`,
      stop: { limited: ["حجم شما تمام شده", "اشتراک را تمدید کنید؛ همین لینک دوباره کار می‌کند."], expired: ["اشتراک شما تمام شده", "آن را تمدید کنید؛ همین لینک دوباره کار می‌کند."], paused: ["چند دقیقه متوقف شده", "دستگاه‌های زیادی هم‌زمان وصل بودند. یکی را قطع کنید تا خودش دوباره وصل شود."], disabled: ["این اشتراک خاموش است", "با فروشگاهی که از آن خرید کرده‌اید تماس بگیرید."] },
      connect: { ios: "اتصال آیفون", android: "اتصال اندروید", win: "اتصال ویندوز", mac: "اتصال مک" }, choose: "دستگاه خود را انتخاب کنید",
      add: "افزودن AcclineVPN به آیفون", s1: "برنامهٔ AcclineVPN را اضافه کنید", s1b: "وقتی آیفون پرسید، Allow را بزنید.", s2: "در Settings نصبش کنید", s2b: "برنامهٔ Settings را باز کنید و بالای صفحه این را بزنید:", s2c: "سپس Install را بزنید. آیفون می‌گوید پروفایل امضا نشده؛ این طبیعی است.", s3: "AcclineVPN را باز کنید", s3b: "آیکنش روی صفحهٔ اصلی آیفون است. دکمهٔ روشن را بزنید و هر مکانی را همان‌جا انتخاب کنید.", all: "بدون برنامه: همهٔ مکان‌ها در Settings، بخش VPN", allB: "دریافت پروفایل",
      priv: "این فایل رمز شما را در خود دارد؛ آن را برای کسی نفرستید.",
      safari: "این صفحه را در Safari باز کنید", safariB: "مرورگر فعلی نمی‌تواند VPN اضافه کند. نشانی را کپی کنید، Safari را باز کنید و آنجا بچسبانید.", copyPage: "کپی نشانی صفحه",
      fix: "وصل نمی‌شود؟", fixB: "بعضی شبکه‌ها این نوع VPN را می‌بندند و برنامه‌ها بهتر عبور می‌کنند. یکی از این‌ها را از App Store نصب کنید، برگردید و نامش را بزنید.",
      a1: "یک برنامه نصب کنید", a1b: "یکی از این‌ها را از App Store بگیرید: Streisand، ‏Happ، ‏V2Box یا Hiddify.", a2: "اشتراک را به آن اضافه کنید", a2b: "به اینجا برگردید و برنامه‌ای را که نصب کردید بزنید.", a3: "وصل شوید", a3b: "در برنامه یک مکان انتخاب و آن را روشن کنید.",
      getMac: "دانلود برای مک", intel: "مک قدیمی با تراشهٔ Intel دارید؟ این را دانلود کنید", getAny: "دریافت برنامه", toSafari: "کپی آدرس و باز کردن در Safari", copySub: "کپی لینک اشتراک", told: (n) => `${n} مصرف هر سایت را در اشتراک شما می‌شمارد. نام سایت‌ها ۳۰ روز نگه داشته می‌شود، اما نه صفحه‌ها و نه کارهایی که آنجا می‌کنید.`,
      get: { android: "دانلود برای اندروید", win: "دانلود برای ویندوز", "mac-arm64": "دانلود برای Apple silicon", "mac-x64": "دانلود برای Intel" },
      d1: "برنامهٔ AcclineVPN را نصب کنید", d1b: { android: "بعد از دانلود، فایل را باز کنید. اگر اندروید پرسید، به مرورگر اجازهٔ نصب بدهید.", win: "بعد از دانلود، فایل را باز کنید و مراحل نصب را بروید.", mac: "بیشتر مک‌های بعد از اواخر ۲۰۲۰ Apple silicon دارند. برای اطمینان، از منوی اپل About This Mac را باز کنید." },
      d2: "لینک خود را کپی کنید", d2b: "این لینک اشتراک و همهٔ مکان‌های شما را دارد.", d3: "بچسبانید و وصل شوید", d3b: "AcclineVPN را باز کنید، لینک را بچسبانید و دکمهٔ روشن را بزنید.",
      other: "استفاده از برنامه‌ای دیگر", otherB: { android: "یکی از این‌ها را دارید؟ نامش را بزنید تا اشتراک اضافه شود.", win: "اگر Hiddify دارید، آن را بزنید تا اشتراک اضافه شود. برای v2rayN لینک را کپی کنید و در آن بچسبانید.", mac: "یکی از این‌ها را دارید؟ نامش را بزنید تا اشتراک اضافه شود." }, oInstall: "یکی از این برنامه‌ها را نصب کنید", oInstallB: { android: "Hiddify، ‏Happ یا v2rayNG.", win: "Hiddify یا v2rayN.", mac: "Streisand، ‏V2Box یا Hiddify." },
      hand: { ios: "روی آیفون ادامه دهید", android: "روی گوشی ادامه دهید", win: "روی ویندوز ادامه دهید", mac: "روی مک ادامه دهید" }, scan: "دوربینش را روی این کد بگیرید. همین صفحه با مراحل درست آنجا باز می‌شود.", send: "نشانی این صفحه را کپی و در آن رایانه باز کنید.", sendP: "نشانی این صفحه را کپی و در آن گوشی باز کنید.", steps: "مراحل را همین‌جا نشان بده",
      link: "لینک شما", linkB: "برای هر برنامهٔ VPN یا گوشی دیگر", copyLink: "کپی لینک", copy: "کپی", copied: "کپی شد",
      locs: "مکان‌های تکی", locsB: (n) => `${n} اتصال برای کپی`, man: "تنظیم دستی", manB: "WireGuard، ‏OpenVPN و VPN داخلی دستگاه", login: "نام کاربری", pass: "رمز عبور", files: "iPhone, iPad, Mac", device: (n) => `WireGuard، دستگاه ${n}`, tg: "SOCKS5 در تلگرام", swap: "English", more: "راه‌های دیگر اتصال",
      leftGB: "گیگابایت مانده", noLimit: "نامحدود", usedK: "مصرف شده", of: (a) => `از ${a} گیگابایت`, timeK: "زمان مانده", dayU: () => "روز", noEnd: "بدون پایان", placesK: "مکان‌ها", placeU: () => "کشور",
    },
  };

  // Text always goes in as text, never as markup.
  function E(tag, a, ...kids) {
    const e = document.createElement(tag);
    for (const k in a || {}) { if (a[k] == null || a[k] === false) continue; if (k === "on") e.onclick = a[k]; else e.setAttribute(k, a[k] === true ? "" : a[k]); }
    e.append(...kids.flat(9).filter((k) => k != null && k !== false));
    return e;
  }
  function svg(paths, box, cls) {
    const N = "http://www.w3.org/2000/svg", s = document.createElementNS(N, "svg");
    s.setAttribute("viewBox", box); s.setAttribute("aria-hidden", "true"); if (cls) s.setAttribute("class", cls);
    for (const d of paths) { const p = document.createElementNS(N, "path"); p.setAttribute("d", d); s.append(p); }
    return s;
  }
  const I = (n, c = "") => { const s = svg([], "0 0 24 24", "i " + c); s.innerHTML = ICONS[n]; return s; }; // our own drawings, nothing from the plan
  const tile = (n, c = "") => E("span", { class: "ri " + c }, I(n));
  let T, loc;
  const num = (n, d = 0) => n.toLocaleString(loc, { maximumFractionDigits: d });
  const gb = (n) => { const v = n / 1073741824; return num(v, v < 10 ? 2 : v < 100 ? 1 : 0); };

  let hush;
  function toast(s) { const t = $("toast"); t.textContent = s; t.classList.add("on"); clearTimeout(hush); hush = setTimeout(() => t.classList.remove("on"), 1800); }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); }
    catch { // plain http pages have no clipboard access
      const a = E("textarea", { style: "position:fixed;opacity:0", readonly: true }); a.value = text; document.body.append(a); a.select(); a.setSelectionRange(0, text.length); document.execCommand("copy"); a.remove();
    }
    toast(T.copied);
  }
  const copier = (text, label = T.copy, name) => {
    const b = E("button", { class: "cp", "aria-label": name && `${label} ${name}` }, I("copy"), label);
    b.onclick = async () => { await copy(text); b.classList.add("done"); b.firstChild.replaceWith(I("check")); setTimeout(() => { b.classList.remove("done"); b.firstChild.replaceWith(I("copy")); }, 1600); };
    return b;
  };
  const step = (n, title, ...body) => E("li", null, E("span", { class: "n", "aria-hidden": "true" }, num(n)), E("h3", null, title), ...body);
  const steps = (...l) => E("ol", { class: "steps" }, l.filter(Boolean).map((s, i) => step(i + 1, ...s)));
  const P = (s) => E("p", null, s);
  const fold = (icon, title, sub, cls, ...body) => E("details", { class: cls }, E("summary", null, tile(icon), E("span", { class: "grow" }, title, sub && E("small", null, sub)), I("down", "chev")), E("div", { class: "in" }, body));
  const qr = (text) => { const q = E("div", { class: "qr", role: "img", "aria-label": T.link }); drawQR(q, text); return q; };

  function schemes(list) {
    const n = encodeURIComponent(D.server), u = encodeURIComponent(D.sub);
    const to = { Streisand: `streisand://import/${D.sub}#${n}`, Happ: `happ://add/${D.sub}`, V2Box: `v2box://install-sub?url=${u}&name=${n}`, Hiddify: `hiddify://import/${D.sub}#${n}`, v2rayNG: `v2rayng://install-sub?url=${u}&name=${n}`, Karing: `karing://install-config?url=${u}&name=${n}` };
    return E("div", { class: "apps" }, list.map((x) => E("a", { href: to[x] }, x)));
  }
  const APPS = { ios: ["Streisand", "Happ", "V2Box", "Hiddify", "Karing"], android: ["Hiddify", "Happ", "v2rayNG", "Karing"], win: ["Hiddify"], mac: ["Streisand", "V2Box", "Hiddify"] };
  const canLink = D.sub && items.length > 0;

  // ---------- the plan, on the planet
  const plain = (n) => n.normalize("NFD").replace(/[\u0300-\u036f’' .-]/g, "").toLowerCase();
  const point = (cc, city) => { const l = (GEO[cc] || "").split(";").filter(Boolean).map((x) => x.split("|")), p = (city && l.find((x) => plain(x[0]) === plain(city))) || l[0]; return p && { lat: +p[1], lon: +p[2] }; };
  let drop, shown = false;
  /** Fills the ring and counts up to the number, once. */
  function fill(ring, num1, to, pct) {
    const L = 2 * Math.PI * 74, put = (k) => { ring.style.strokeDashoffset = L * (1 - (pct / 100) * k); num1.textContent = gb(to * k); }; ring.style.strokeDasharray = L;
    if (shown || matchMedia("(prefers-reduced-motion: reduce)").matches) return put(1);
    let t0 = 0; put(0); const go = (t) => { t0 ||= t; const k = Math.min(1, (t - t0) / 1300); put(1 - Math.pow(1 - k, 4)); if (k < 1 && ring.isConnected) requestAnimationFrame(go); }; requestAnimationFrame(go);
  }
  function plan() {
    const stop = T.stop[D.status], rest = Math.max(0, D.quota - D.used), pct = D.quota ? Math.min(100, (rest / D.quota) * 100) : 100, fa = (n) => (lang === "fa" ? num(n) : n);
    const days = D.expires ? Math.max(0, Math.ceil((D.expires * 1000 - Date.now()) / 864e5)) : 0;
    const date = D.expires && new Date(D.expires * 1000).toLocaleDateString(loc, { day: "numeric", month: "long" });
    const when = stop ? stop[1] : D.expires ? T.ends(date, days ? T.days(fa(days)) : T.today) : D.days ? T.waiting(fa(D.days)) : T.never;
    // each place once, so that the planet shows where the plan can take them
    const at = {}; for (const x of [...items, ...vpn]) if (x.cc) { const k = x.cc + "/" + (x.city || ""), p = at[k] || point(x.cc, x.city); if (p) at[k] ||= { ...p, el: E("span", { class: "spot2" }, E("i"), E("b", null, flag(x.cc), x.city ? cityName(x.city, lang) : place(x))) }; }
    const spots = Object.values(at).slice(0, 14), lands = new Set([...items, ...vpn].map((x) => x.cc).filter(Boolean)).size;
    const N = "http://www.w3.org/2000/svg", ring = document.createElementNS(N, "svg"), arc = (c) => { const o = document.createElementNS(N, "circle"); for (const [k, v] of [["cx", 80], ["cy", 80], ["r", 74], ["class", c]]) o.setAttribute(k, v); ring.append(o); return o; };
    ring.setAttribute("viewBox", "0 0 160 160"); ring.setAttribute("aria-hidden", "true"); ring.setAttribute("class", "ring"); arc("track"); const bar = arc("bar"), big = E("b"), kind = { limited: "data", expired: "day", paused: "pause", disabled: "off" }[D.status];
    const dial = E("div", { class: "dial", role: "img", "aria-label": stop ? stop[0] : D.quota ? `${gb(rest)} ${T.leftGB}` : T.noLimit }, ring, stop ? I(kind || "stop") : D.quota ? [big, E("small", null, T.leftGB)] : [I("free"), E("small", null, T.noLimit)]);
    if (stop) { bar.style.strokeDasharray = 0; bar.style.opacity = 1; } else if (D.quota) fill(bar, big, rest, pct);
    const globe = E("div", { class: "globe", "aria-hidden": "true" }, spots.map((p) => p.el)), fact = (icon, k, v, sub) => E("div", null, I(icon), E("span", null, k), E("b", null, v), sub && E("small", null, sub));
    const out = E("section", { class: "plan" + (stop ? " stop" : pct < 12 ? " low" : "") }, E("div", { class: "sky" }, globe, E("header", null, E(navigator.standalone ? "a" : "div", { class: "brand ltr", href: navigator.standalone && base + "/home" }, navigator.standalone && I("back"), svg(MARK, "0 0 32 32"), D.server), E("button", { class: "lang", lang: lang === "fa" ? "en" : "fa", on: () => { lang = lang === "fa" ? "en" : "fa"; keep.set(lang); draw(); } }, I("lang"), T.swap))),
      E("div", { class: "base" }, dial, E("h1", { dir: "auto" }, stop ? stop[0] : D.name), stop && E("p", { class: "who", dir: "auto" }, D.name), E("p", { class: "when" }, when), !stop && first(),
        E("div", { class: "facts" }, fact("data", T.usedK, E("span", { class: "ltr" }, gb(D.used) + (lang === "fa" ? "" : " GB")), D.quota ? T.of(gb(D.quota)) : lang === "fa" ? T.gb : null), fact("day", T.timeK, D.expires ? num(days) : D.days ? num(D.days) : "∞", D.expires || D.days ? T.dayU(days || D.days) : T.noEnd), lands > 0 && fact("pin", T.placesK, num(lands), T.placeU(lands)))));
    drop?.(); drop = null; const go = () => { drop = planet(globe, base + "/page/earth.webp", spots, (w, h) => ({ x: w / 2, y: h - 46, r: Math.min(w * 0.58, h - 46 - 92, 250) }), !!stop); };
    queueMicrotask(go); return out;
  }

  // ---------- the first thing to do: the app for this device, and right after it the link
  const filesOf = (os) => (os === "mac" ? ["mac-arm64", "mac-x64"] : [os]).filter((k) => D.apps && D.apps[k] && D.apps[k].ready);
  const toSteps = () => setTimeout(() => $("how")?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }), 700); // the download starts first
  function first() {
    const l = [], add = (label, icon, a) => l.push(E(a.href ? "a" : "button", { class: "btn" + (l.length ? " soft" : ""), ...a }, I(icon), label));
    const steps = (k) => () => { tab = k; anyway = true; draw(); $("how")?.scrollIntoView({ block: "start" }); };
    if (here === "ios" && D.iphone) safari ? add(T.add, "plus", { href: base + "/acclinevpn.mobileconfig?l=" + lang, on: toSteps }) : add(T.toSafari, "copy", { on: () => copy(location.href.split("#")[0]) });
    else if (here && here !== "ios" && filesOf(here).length) filesOf(here).slice(0, 1).forEach((k) => add(here === "mac" ? T.getMac : T.get[k], "get", { download: "", href: `${base}/app/${D.apps[k].name}`, on: toSteps }));
    else if (!here && canLink) add(T.getAny, "get", { on: steps(D.iphone ? "ios" : "android") });
    const intel = here === "mac" && filesOf("mac")[1];
    if (canLink) add(T.copySub, "copy", { on: () => copy(D.sub) });
    return l.length > 0 && E("div", { class: "first" }, l[0], intel && E("a", { class: "text", download: "", href: `${base}/app/${D.apps[intel].name}`, on: toSteps }, T.intel), l.slice(1));
  }

  // ---------- one path for each device
  function iphone() {
    if (!D.iphone) return canLink ? [steps([T.a1, P(T.a1b)], [T.a2, P(T.a2b), schemes(APPS.ios)], [T.a3, P(T.a3b)])] : null;
    const row = (label, end) => E("div", { class: "ios", "aria-hidden": "true" }, label, end);
    const out = here === "ios" && !safari
      ? [E("div", { class: "hand" }, E("h3", null, T.safari), P(T.safariB), E("button", { class: "btn", on: () => copy(location.href.split("#")[0]) }, I("copy"), T.copyPage))]
      : [steps([T.s1, P(T.s1b), E("a", { class: "btn", href: base + "/acclinevpn.mobileconfig?l=" + lang }, I("plus"), T.add)],
        [T.s2, P(T.s2b), row("Profile Downloaded", I("next")), P(T.s2c)], [T.s3, P(T.s3b), E("span", { class: "clip", "aria-hidden": "true" }, E("img", { src: base + "/page/icon.png", alt: "" }), E("small", null, "AcclineVPN"))]),
      E("p", { class: "tip" }, I("lock"), T.priv)];
    if (canLink) out.push(fold("help", T.fix, null, "fix", E("p", { class: "mute" }, T.fixB), schemes(APPS.ios)));
    return out;
  }
  function app(os) {
    const files = filesOf(os);
    if (!canLink) return null;
    const link = [T.d2, P(T.d2b), E("button", { class: files.length ? "btn soft" : "btn", on: () => copy(D.sub) }, I("copy"), T.copyLink)];
    if (!files.length) return [steps([T.oInstall, P(T.oInstallB[os])], [T.a2, P(os === "win" ? T.otherB.win : T.a2b), schemes(APPS[os]), os === "win" && link[2]], [T.a3, P(T.a3b)])];
    return [steps([T.d1, P(T.d1b[os]), files.map((k, i) => E("a", { class: i ? "btn soft" : "btn", download: "", href: `${base}/app/${D.apps[k].name}` }, I("get"), T.get[k]))], link, [T.d3, P(T.d3b)]),
      fold("grid", T.other, null, "fix", E("p", { class: "mute" }, T.otherB[os]), schemes(APPS[os]))];
  }
  function handoff(os) {
    const phone = os === "ios" || os === "android", onPhone = here === "ios" || here === "android";
    return [E("div", { class: "hand" }, phone && !onPhone && qr(page), E("h3", null, T.hand[os]), P(phone ? (onPhone ? T.sendP : T.scan) : T.send),
      !(phone && !onPhone) && E("button", { class: "btn", on: () => copy(page) }, I("copy"), T.copyPage), E("button", { class: "text", on: () => { anyway = true; draw(); } }, T.steps))];
  }
  function connect() {
    const tabs = ["ios", "android", "win", "mac"], names = { ios: "iPhone", android: "Android", win: "Windows", mac: "Mac" };
    if (!canLink && !D.iphone) return null;
    const slide = E("i", { "aria-hidden": "true" }); slide.style.transform = `translateX(${(lang === "fa" ? -1 : 1) * tabs.indexOf(tab) * 100}%)`;
    const pick = (k, focus) => { const from = slide.style.transform; tab = k; anyway = false; draw(); const s = document.querySelector(".tabs i"), to = s.style.transform; s.style.transition = "none"; s.style.transform = from; s.getBoundingClientRect(); s.style.transition = ""; s.style.transform = to; if (focus) $("t-" + k).focus(); };
    const bar = E("div", { class: "tabs", role: "tablist", "aria-label": T.choose }, slide, tabs.map((k) => E("button", { role: "tab", id: "t-" + k, "aria-selected": String(k === tab), "aria-controls": "how", tabindex: k === tab ? 0 : -1, on: () => pick(k, true) }, I(k), names[k])));
    bar.onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); pick(tabs[(tabs.indexOf(tab) + d * (lang === "fa" ? -1 : 1) + 4) % 4], true); } };
    const body = here && here !== tab && !anyway ? handoff(tab) : tab === "ios" ? iphone() : app(tab);
    return E("section", { class: "connect" }, E("h2", null, T.connect[tab]), bar, E("div", { id: "how", class: "card", role: "tabpanel", "aria-labelledby": "t-" + tab }, body || P(T.a3b)));
  }

  // ---------- everything else
  let names;
  function place(x) {
    let c = x.cc; try { c = (names ??= new Intl.DisplayNames([loc], { type: "region" })).of(x.cc) || x.cc; } catch { /* not a country */ }
    const city = x.city && cityName(x.city, lang); return city && c && city !== c ? `${city}${lang === "fa" ? "،" : ","} ${c}` : city || c || x.name;
  }
  const flag = (cc) => (/^[A-Z]{2}$/.test(cc || "") ? E("img", { class: "fl", src: `${base}/page/flags/${cc}.svg`, alt: "", loading: "lazy" }) : E("span", { class: "fl" }));
  const byPlace = () => Object.values(vpn.reduce((m, x) => { (m["s" + x.server] ||= []).push(x); return m; }, {})); // one row for each server
  function more() {
    const out = [];
    if (canLink) out.push(fold("link", T.link, T.linkB, null, qr(D.sub), E("button", { class: "btn soft", on: () => copy(D.sub) }, I("copy"), T.copyLink)));
    if (items.length) {
      const seen = {}, all = {}; const id = (x) => place(x) + x.via; items.forEach((x) => (all[id(x)] = (all[id(x)] || 0) + 1));
      out.push(fold("pin", T.locs, T.locsB(lang === "fa" ? num(items.length) : items.length), null, E("ul", { class: "rows" }, items.map((x) => { const k = id(x), n = (seen[k] = (seen[k] || 0) + 1); return E("li", null, flag(x.cc), E("div", { class: "grow" }, E("b", null, place(x)), E("span", { class: "small" }, x.via + (all[k] > 1 ? " " + num(n) : ""))), copier(x.link, T.copy, place(x))); }))));
    }
    if (vpn.length) out.push(fold("tune", T.man, T.manB, null, vpn.some((x) => /^(IKEv2|OpenVPN)/.test(x.kind)) && E("ul", { class: "rows" },
      [[T.login, D.login], [T.pass, D.pass]].map(([k, v]) => E("li", null, E("div", { class: "grow" }, E("span", { class: "small" }, k), E("b", null, E("span", { class: "ltr" }, v))), copier(v, T.copy, k)))
      ), D.iphone && E("ul", { class: "rows" }, E("li", null, E("div", { class: "grow" }, E("b", null, "iPhone"), E("span", { class: "small" }, T.all)), E("a", { class: "cp", href: base + "/iphone.mobileconfig" }, I("get"), T.allB))), byPlace().map((l) => E("details", { class: "spot" }, E("summary", null, flag(l[0].cc), E("span", { class: "grow" }, place(l[0]), E("small", null, E("span", { class: "ltr" }, l[0].addr))), I("down", "chev")),
        E("div", { class: "files" }, l.flatMap((x) => (x.link ? [E("a", { class: "cp", href: x.link }, I("next"), T.tg), copier(`socks5://${x.login}:${x.pass}@${x.addr}:${x.port}`, "SOCKS5"), copier(`http://${x.login}:${x.pass}@${x.addr}:${x.port}`, "HTTP")] : []).concat(x.files.map((f) => E("a", { class: "cp", href: `${base}/${f.file}`, download: /mobileconfig$/.test(f.file) ? null : "" }, I("get"), E("span", { class: "ltr" }, /^Device \d$/.test(f.label) ? T.device(lang === "fa" ? num(+f.label.slice(7)) : f.label.slice(7)) : f.label === "OpenVPN" ? x.kind : f.label))))))))));
    return out.length ? E("section", { class: "more", "aria-label": T.more }, out) : null;
  }

  let hero, was;
  function draw() {
    if (was !== lang) { hero = null; was = lang; } // the planet stays when only the device changes
    T = TEXT[lang]; loc = lang === "fa" ? "fa-IR" : "en-GB"; names = null;
    document.documentElement.lang = lang; document.documentElement.dir = lang === "fa" ? "rtl" : "ltr";
    const open = [...document.querySelectorAll(".more>details")].map((d) => d.open);
    const rest = [connect(), more(), D.sites && E("p", { class: "tip told" }, I("lock"), E("span", {}, T.told(D.server)))].filter(Boolean);
    if (hero && hero.isConnected) { while (hero.nextSibling) hero.nextSibling.remove(); hero.after(...rest); } else $("m").replaceChildren(E("main", { class: "wrap" }, (hero = plan()), rest));
    document.querySelectorAll(".more>details").forEach((d, i) => (d.open = !!open[i]));
    shown = true;
  }
  draw();
})();
