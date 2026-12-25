// The customer's page. One question comes first: how do I connect the device in my hand? Everything else is folded.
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
      add: "Add VPN to iPhone", s1: "Add the VPN", s1b: "Tap Allow when the iPhone asks.", s2: "Install it in Settings", s2b: "Open the Settings app. Near the top, tap this:", s2c: "Then tap Install. The iPhone says the profile isn't signed, which is normal.", s3: "Switch it on", s3b: "In Settings, open VPN, pick a location and turn it on:",
      priv: "The file holds your password, so don't send it to anyone.",
      safari: "Open this page in Safari", safariB: "The browser you're in can't add a VPN. Copy the address, open Safari and paste it there.", copyPage: "Copy page address",
      fix: "It doesn't connect?", fixB: "Some networks block this type of VPN. An app gets through more often: install one of these from the App Store, come back, and tap its name.",
      a1: "Install an app", a1b: "Get one of these from the App Store: Streisand, Happ, V2Box or Hiddify.", a2: "Add your plan to it", a2b: "Come back here and tap the app you installed.", a3: "Connect", a3b: "Choose a location in the app and switch it on.",
      get: { android: "Download for Android", win: "Download for Windows", "mac-arm64": "Download for Apple silicon", "mac-x64": "Download for Intel" },
      d1: "Install the Traverse app", d1b: { android: "Open the file when it finishes. If Android asks, allow your browser to install it.", win: "Open the file when it finishes and follow the installer.", mac: "Most Macs since late 2020 have Apple silicon. To check, open the Apple menu, then About This Mac." },
      d2: "Copy your link", d2b: "This link holds your plan and every location.", d3: "Paste it and connect", d3b: "Open Traverse, paste the link, then press the power button.",
      other: "Use another app", otherB: { android: "Already have one of these? Tap its name to add your plan.", win: "Already have Hiddify? Click it to add your plan. For v2rayN, copy your link and paste it in.", mac: "Already have one of these? Click its name to add your plan." }, oInstall: "Install one of these apps", oInstallB: { android: "Hiddify, Happ or v2rayNG.", win: "Hiddify or v2rayN.", mac: "Streisand, V2Box or Hiddify." },
      hand: { ios: "Continue on your iPhone", android: "Continue on your phone", win: "Continue on your PC", mac: "Continue on your Mac" }, scan: "Point its camera at this code. This page opens there with the right steps.", send: "Copy this page's address and open it on that computer.", steps: "Show the steps here",
      link: "Your link", linkB: "For any VPN app, or another phone", copyLink: "Copy link", copy: "Copy", copied: "Copied", 
      locs: "Single locations", locsB: (n) => (n === 1 ? "1 connection to copy" : `${n} connections to copy`), man: "Manual setup", manB: "OpenVPN and built-in VPN settings", login: "User name", pass: "Password", files: "iPhone, iPad, Mac", swap: "فارسی", more: "More ways to connect",
    },
    fa: {
      gb: "گیگابایت", left: "باقی مانده", used: (a, b) => `${a} از ${b} گیگابایت مصرف شده`, usedOnly: (a) => `${a} گیگابایت مصرف شده`, free: "نامحدود", freeSub: "حجم",
      ends: (d, n) => `پایان ${d}، ${n}`, ended: (d) => `پایان: ${d}`, today: "امروز", days: (n) => `${n} روز مانده`, never: "بدون تاریخ پایان", waiting: (n) => `${n} روز شما با اولین اتصال شروع می‌شود`,
      stop: { limited: ["حجم شما تمام شده", "اشتراک را تمدید کنید؛ همین لینک دوباره کار می‌کند."], expired: ["اشتراک شما تمام شده", "آن را تمدید کنید؛ همین لینک دوباره کار می‌کند."], paused: ["چند دقیقه متوقف شده", "دستگاه‌های زیادی هم‌زمان وصل بودند. یکی را قطع کنید تا خودش دوباره وصل شود."], disabled: ["این اشتراک خاموش است", "با فروشگاهی که از آن خرید کرده‌اید تماس بگیرید."] },
      connect: { ios: "اتصال آیفون", android: "اتصال اندروید", win: "اتصال ویندوز", mac: "اتصال مک" }, choose: "دستگاه خود را انتخاب کنید",
      add: "افزودن VPN به آیفون", s1: "VPN را اضافه کنید", s1b: "وقتی آیفون پرسید، Allow را بزنید.", s2: "در Settings نصبش کنید", s2b: "برنامهٔ Settings را باز کنید و بالای صفحه این را بزنید:", s2c: "سپس Install را بزنید. آیفون می‌گوید پروفایل امضا نشده؛ این طبیعی است.", s3: "روشنش کنید", s3b: "در Settings وارد VPN شوید، یک مکان انتخاب و آن را روشن کنید:",
      priv: "این فایل رمز شما را در خود دارد؛ آن را برای کسی نفرستید.",
      safari: "این صفحه را در Safari باز کنید", safariB: "مرورگر فعلی نمی‌تواند VPN اضافه کند. نشانی را کپی کنید، Safari را باز کنید و آنجا بچسبانید.", copyPage: "کپی نشانی صفحه",
      fix: "وصل نمی‌شود؟", fixB: "بعضی شبکه‌ها این نوع VPN را می‌بندند و برنامه‌ها بهتر عبور می‌کنند. یکی از این‌ها را از App Store نصب کنید، برگردید و نامش را بزنید.",
      a1: "یک برنامه نصب کنید", a1b: "یکی از این‌ها را از App Store بگیرید: Streisand، ‏Happ، ‏V2Box یا Hiddify.", a2: "اشتراک را به آن اضافه کنید", a2b: "به اینجا برگردید و برنامه‌ای را که نصب کردید بزنید.", a3: "وصل شوید", a3b: "در برنامه یک مکان انتخاب و آن را روشن کنید.",
      get: { android: "دانلود برای اندروید", win: "دانلود برای ویندوز", "mac-arm64": "دانلود برای Apple silicon", "mac-x64": "دانلود برای Intel" },
      d1: "برنامهٔ Traverse را نصب کنید", d1b: { android: "بعد از دانلود، فایل را باز کنید. اگر اندروید پرسید، به مرورگر اجازهٔ نصب بدهید.", win: "بعد از دانلود، فایل را باز کنید و مراحل نصب را بروید.", mac: "بیشتر مک‌های بعد از اواخر ۲۰۲۰ Apple silicon دارند. برای اطمینان، از منوی اپل About This Mac را باز کنید." },
      d2: "لینک خود را کپی کنید", d2b: "این لینک اشتراک و همهٔ مکان‌های شما را دارد.", d3: "بچسبانید و وصل شوید", d3b: "Traverse را باز کنید، لینک را بچسبانید و دکمهٔ روشن را بزنید.",
      other: "استفاده از برنامه‌ای دیگر", otherB: { android: "یکی از این‌ها را دارید؟ نامش را بزنید تا اشتراک اضافه شود.", win: "اگر Hiddify دارید، آن را بزنید تا اشتراک اضافه شود. برای v2rayN لینک را کپی کنید و در آن بچسبانید.", mac: "یکی از این‌ها را دارید؟ نامش را بزنید تا اشتراک اضافه شود." }, oInstall: "یکی از این برنامه‌ها را نصب کنید", oInstallB: { android: "Hiddify، ‏Happ یا v2rayNG.", win: "Hiddify یا v2rayN.", mac: "Streisand، ‏V2Box یا Hiddify." },
      hand: { ios: "روی آیفون ادامه دهید", android: "روی گوشی ادامه دهید", win: "روی ویندوز ادامه دهید", mac: "روی مک ادامه دهید" }, scan: "دوربینش را روی این کد بگیرید. همین صفحه با مراحل درست آنجا باز می‌شود.", send: "نشانی این صفحه را کپی و در آن رایانه باز کنید.", steps: "مراحل را همین‌جا نشان بده",
      link: "لینک شما", linkB: "برای هر برنامهٔ VPN یا گوشی دیگر", copyLink: "کپی لینک", copy: "کپی", copied: "کپی شد",
      locs: "مکان‌های تکی", locsB: (n) => `${n} اتصال برای کپی`, man: "تنظیم دستی", manB: "OpenVPN و VPN داخلی دستگاه", login: "نام کاربری", pass: "رمز عبور", files: "iPhone, iPad, Mac", swap: "English", more: "راه‌های دیگر اتصال",
    },
  };
  const ICON = {
    ios: "M8 2.500h8a2.500 2.500 0 0 1 2.500 2.500v14a2.500 2.500 0 0 1-2.500 2.500H8A2.500 2.500 0 0 1 5.500 19V5A2.500 2.500 0 0 1 8 2.500ZM10.500 5.500h3", android: "M4 17.500a8 8 0 0 1 16 0ZM7.300 10.400 5.500 7.200M16.700 10.400l1.800-3.200M9 14.300h.01M15 14.300h.01",
    win: "M3.500 5.800 10.500 4.800v6.700h-7ZM13 4.400l7.500-1.100v8.200H13ZM3.500 13.800h7v6.600l-7-1ZM13 13.800h7.500v8L13 20.700Z", mac: "M6 5h12a1.500 1.500 0 0 1 1.500 1.500V16h-15V6.500A1.500 1.500 0 0 1 6 5ZM2.500 19h19",
    get: "M12 4v11M7 10.500l5 5 5-5M5 20h14", plus: "M12 5v14M5 12h14", copy: "M9 9h11v11H9zM5 15H4V4h11v1", check: "m5 12.500 4.500 4.500L19 7.500", down: "m5 9 7 7 7-7", next: "m9 5 7 7-7 7", back: "m15 5-7 7 7 7", lock: "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3",
    link: "M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1", pin: "M12 21.500c4-4.300 7-7.800 7-11.500a7 7 0 1 0-14 0c0 3.700 3 7.200 7 11.500ZM12 12.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5Z", tune: "M4 8h9M19 8h1M4 16h1M11 16h9M16 10.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5ZM8 18.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5Z", help: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM9.700 9.500a2.400 2.400 0 1 1 3.500 2.200c-.8.400-1.200 1-1.200 1.800M12 16.500h.01", grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  };
  const MARK = ["M3.1 4.6H10.3Q11.4 4.6 11.08 5.65L9.75 10.05Q9.43 11.1 8.33 11.1H3.1Q2 11.1 2 10V5.7Q2 4.6 3.1 4.6Z", "M15.1 4.6H20.6Q21.75 4.6 21.4 5.7L14.86 26.7Q14.5 27.8 13.35 27.8H8.9Q7.75 27.8 8.1 26.7L13.95 5.6Q14.25 4.6 15.1 4.6Z", "M25.2 4.6H29.5Q30.6 4.6 30.27 5.65L28.9 10.05Q28.57 11.1 27.47 11.1H22.95Q21.85 11.1 22.2 10.05L23.55 5.65Q23.88 4.6 25.2 4.6Z"];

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
  const I = (n, c = "") => svg([ICON[n]], "0 0 24 24", "i " + c);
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
  const fold = (icon, title, sub, cls, ...body) => E("details", { class: cls }, E("summary", null, I(icon), E("span", { class: "grow" }, title, sub && E("small", null, sub)), I("down", "chev")), E("div", { class: "in" }, body));
  const qr = (text) => { const q = E("div", { class: "qr", role: "img", "aria-label": T.link }); drawQR(q, text); return q; };

  function schemes(list) {
    const n = encodeURIComponent(D.server), u = encodeURIComponent(D.sub);
    const to = { Streisand: `streisand://import/${D.sub}#${n}`, Happ: `happ://add/${D.sub}`, V2Box: `v2box://install-sub?url=${u}&name=${n}`, Hiddify: `hiddify://import/${D.sub}#${n}`, v2rayNG: `v2rayng://install-sub?url=${u}&name=${n}` };
    return E("div", { class: "apps" }, list.map((x) => E("a", { href: to[x] }, x)));
  }
  const APPS = { ios: ["Streisand", "Happ", "V2Box", "Hiddify"], android: ["Hiddify", "Happ", "v2rayNG"], win: ["Hiddify"], mac: ["Streisand", "V2Box", "Hiddify"] };
  const canLink = D.sub && items.length > 0;

  // ---------- the plan
  function plan() {
    const stop = T.stop[D.status], pct = D.quota ? Math.min(100, (D.used / D.quota) * 100) : 0;
    const days = D.expires ? Math.max(0, Math.ceil((D.expires * 1000 - Date.now()) / 864e5)) : 0;
    const date = D.expires && new Date(D.expires * 1000).toLocaleDateString(loc, { day: "numeric", month: "long" });
    const when = D.expires ? (stop ? (D.status === "expired" ? T.ended(date) : "") : T.ends(date, days ? T.days(lang === "fa" ? num(days) : days) : T.today)) : D.days ? T.waiting(lang === "fa" ? num(D.days) : D.days) : T.never;
    const big = stop ? E("p", { class: "left" }, stop[0]) : D.quota ? E("p", { class: "left" }, gb(Math.max(0, D.quota - D.used)), E("small", null, `${T.gb} ${T.left}`)) : E("p", { class: "left" }, T.free, E("small", null, T.freeSub));
    const bar = E("i"); bar.style.width = pct + "%";
    return E("section", { class: "plan side" + (stop ? " stop" : "") }, E("h1", { dir: "auto" }, D.name), big, stop && E("p", { class: "say" }, stop[1]),
      D.quota ? E("div", { class: "meter", role: "progressbar", "aria-valuenow": Math.round(pct), "aria-valuemin": 0, "aria-valuemax": 100, "aria-label": T.used(gb(D.used), gb(D.quota)) }, bar) : E("div", { style: "height:16px" }),
      E("div", { class: "ends" }, E("span", null, D.quota ? T.used(gb(D.used), gb(D.quota)) : T.usedOnly(gb(D.used))), E("span", null, when)));
  }

  // ---------- one path for each device
  function iphone() {
    if (!D.iphone) return canLink ? [steps([T.a1, P(T.a1b)], [T.a2, P(T.a2b), schemes(APPS.ios)], [T.a3, P(T.a3b)])] : null;
    const row = (label, end) => E("div", { class: "ios", "aria-hidden": "true" }, label, end);
    const out = here === "ios" && !safari
      ? [E("div", { class: "hand" }, E("h3", null, T.safari), P(T.safariB), E("button", { class: "btn", on: () => copy(location.href.split("#")[0]) }, I("copy"), T.copyPage))]
      : [steps([T.s1, P(T.s1b), E("a", { class: "btn", href: base + "/iphone.mobileconfig" }, I("plus"), T.add)],
        [T.s2, P(T.s2b), row("Profile Downloaded", I("next")), P(T.s2c)], [T.s3, P(T.s3b), row("VPN", E("span", { class: "sw" }))]),
      E("p", { class: "tip" }, I("lock"), T.priv)];
    if (canLink) out.push(fold("help", T.fix, null, "fix", E("p", { class: "mute" }, T.fixB), schemes(APPS.ios)));
    return out;
  }
  function app(os) {
    const files = (os === "mac" ? ["mac-arm64", "mac-x64"] : [os]).filter((k) => D.apps && D.apps[k] && D.apps[k].ready);
    if (!canLink) return null;
    const link = [T.d2, P(T.d2b), E("button", { class: files.length ? "btn soft" : "btn", on: () => copy(D.sub) }, I("copy"), T.copyLink)];
    if (!files.length) return [steps([T.oInstall, P(T.oInstallB[os])], [T.a2, P(os === "win" ? T.otherB.win : T.a2b), schemes(APPS[os]), os === "win" && link[2]], [T.a3, P(T.a3b)])];
    return [steps([T.d1, P(T.d1b[os]), files.map((k, i) => E("a", { class: i ? "btn soft" : "btn", download: "", href: `${base}/app/${D.apps[k].name}` }, I("get"), T.get[k]))], link, [T.d3, P(T.d3b)]),
      fold("grid", T.other, null, "fix", E("p", { class: "mute" }, T.otherB[os]), schemes(APPS[os]))];
  }
  function handoff(os) {
    const phone = os === "ios" || os === "android", onPhone = here === "ios" || here === "android";
    return [E("div", { class: "hand" }, phone && !onPhone && qr(page), E("h3", null, T.hand[os]), P(phone && !onPhone ? T.scan : T.send),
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
    return E("section", null, E("h2", null, T.connect[tab]), bar, E("div", { id: "how", role: "tabpanel", "aria-labelledby": "t-" + tab }, body || P(T.a3b)));
  }

  // ---------- everything else
  let names;
  function place(x) {
    let c = x.cc; try { c = (names ??= new Intl.DisplayNames([loc], { type: "region" })).of(x.cc) || x.cc; } catch { /* not a country */ }
    return x.city && c ? `${x.city}${lang === "fa" ? "،" : ","} ${c}` : x.city || c || x.name;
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
    if (vpn.length) out.push(fold("tune", T.man, T.manB, null, E("ul", { class: "rows" },
      [[T.login, D.login], [T.pass, D.pass]].map(([k, v]) => E("li", null, E("div", { class: "grow" }, E("span", { class: "small" }, k), E("b", null, E("span", { class: "ltr" }, v))), copier(v, T.copy, k)))
      ), byPlace().map((l) => E("details", { class: "spot" }, E("summary", null, flag(l[0].cc), E("span", { class: "grow" }, place(l[0]), E("small", null, E("span", { class: "ltr" }, l[0].addr))), I("down", "chev")),
        E("div", { class: "files" }, l.flatMap((x) => x.files.map((f) => E("a", { class: "cp", href: `${base}/${f.file}`, download: /mobileconfig$/.test(f.file) ? null : "" }, I("get"), E("span", { class: "ltr" }, f.label === "OpenVPN" ? x.kind : f.label)))))))));
    return out.length ? E("section", { class: "more", "aria-label": T.more }, out) : null;
  }

  function draw() {
    T = TEXT[lang]; loc = lang === "fa" ? "fa-IR" : "en-GB"; names = null;
    document.documentElement.lang = lang; document.documentElement.dir = lang === "fa" ? "rtl" : "ltr";
    const open = [...document.querySelectorAll(".more>details")].map((d) => d.open);
    $("m").replaceChildren(E("main", { class: "wrap" }, E("header", null, E(navigator.standalone ? "a" : "div", { class: "brand ltr", href: navigator.standalone && base + "/home" }, navigator.standalone && I("back"), svg(MARK, "0 0 32 32"), D.server), E("button", { class: "lang", lang: lang === "fa" ? "en" : "fa", on: () => { lang = lang === "fa" ? "en" : "fa"; keep.set(lang); draw(); } }, T.swap)), plan(), connect(), more()));
    document.querySelectorAll(".more>details").forEach((d, i) => (d.open = !!open[i]));
  }
  draw();
})();
