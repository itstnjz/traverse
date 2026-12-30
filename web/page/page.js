// The customer's page, in the look of the AcclineVPN app: the plan at a glance, then three steps with AcclineVPN for the
// device in their hand, then the code for another device. Everything else is folded.
import ICONS from "./icons.json";
import { planet } from "./planet.js";
import { GEO } from "../../app/src/geo.js";
import { cityName } from "../../app/src/cities.js";
(() => {
  const $ = (id) => document.getElementById(id), ua = navigator.userAgent, base = location.pathname.replace(/\/$/, "");
  const here = /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1) ? "ios" : /Android/.test(ua) ? "android" : /Windows/.test(ua) ? "win" : /Mac/.test(ua) ? "mac" : /Linux x86_64|X11.*Linux/.test(ua) ? "linux" : "";
  const safari = /Version\/[\d.]+.*Safari/.test(ua) && (!isSecureContext || "serviceWorker" in navigator), // browsers inside other apps may call themselves Safari, but have no service workers
    ios17 = +(/OS (\d+)_/.exec(ua)?.[1] || (here === "ios" ? 17 : 0)) >= 17, toSafari = here === "ios" && ios17 && location.protocol === "https:" ? location.href.split("#")[0].replace(/^https:/, "x-safari-https:") : "", items = D.items || [], vpn = D.vpn || [], page = D.sub || location.href.split("#")[0];
  const keep = { get() { try { return localStorage.getItem("lang"); } catch { return null; } }, set(v) { try { localStorage.setItem("lang", v); } catch { /* private window */ } } };
  let lang = keep.get() || (/^fa/.test(navigator.language) ? "fa" : "en"), tab = here || "ios";

  const TEXT = {
    en: {
      used: (a, b) => `${a} of ${b} GB used`, usedOnly: (a) => `${a} GB used`, left: "GB left", noLimit: "Unlimited data",
      ended: (d) => `Ended ${d}`, today: "Ends today", days: (n) => (n === 1 ? "1 day left" : `${n} days left`), ends: (d) => `Ends ${d}`, never: "No end date", waiting: (n) => `Your ${n === 1 ? "1 day starts" : n + " days start"} when you first connect`, lands: (n) => (n === 1 ? "1 country" : `${n} countries`),
      stop: { limited: ["Your data is used up", "Renew your plan and this same link works again."], expired: ["Your plan has ended", "Renew it and this same link works again."], paused: ["Paused for a few minutes", "Too many devices were connected at once. Disconnect one and it comes back on its own."], disabled: ["This plan is turned off", "Contact the shop you bought it from."] },
      start: "Connect in three steps", choose: "Choose your device", app: "AcclineVPN", appB: "Our own app. It picks the fastest route by itself.", best: "Recommended",
      get: { tv: "Download for TV", android: "Download for Android", win: "Download for Windows", mac: "Download for Mac", "mac-arm64": "Download for Mac", "mac-x64": "Mac with an Intel chip? Download this one", linux: "Download for Linux" },
      i1: "Install the app", i1b: { android: "Open the file when it has downloaded. If Android asks, allow your browser to install it.", win: "Open the file when it has downloaded and click Install.", mac: "Open the file when it has downloaded and drag AcclineVPN onto Applications.", linux: "Open the file when it has downloaded and click Install. It is for Ubuntu, Debian and Mint, 64-bit." },
      warn: { android: "Play Protect stops it? Tap More details, then Install anyway.", win: "Windows shows a blue window? Click More info, then Run anyway.", mac: "Mac refuses to open it? Open System Settings, Privacy & Security, scroll down and click Open Anyway.", linux: "Nothing opens it? In a terminal, in the download folder: sudo apt install ./AcclineVPN-linux-x64.deb" },
      i2: "Copy your link and paste it in the app", i2b: "It holds your plan and every location. In the app, press Paste, then Add.", i3: "Press the power button", i3b: "The first time, your device asks to allow a VPN. Allow it, and you are connected.", copyLink: "Copy my link",
      add: "Add AcclineVPN to iPhone", s1: "Add the app", s1b: "Tap the button, then Allow.", s2: "Install it in Settings", s2b: "Open the Settings app. Near the top, tap this:", s2c: "Then tap Install. The iPhone says the profile isn't signed, which is normal.", s3: "Press the power button", s3b: "AcclineVPN is on your Home Screen now. Open it, press the power button, and pick any location right there.",
      priv: "The file holds your password, so don't send it to anyone.", safari: "Open this page in Safari", safariB: "Only Safari can add a VPN to an iPhone. If the button doesn't open it, copy the address and paste it in Safari.", toSafari: "Open in Safari", already: "I'm in Safari already", saved: "It offers to save a file?", savedB: "Then you are not in Safari. Open this page there and tap the button again. If you already saved the file, open the Files app and tap it.", copyPage: "Copy page address",
      away: { tv: "Set up your TV", ios: "Set up your iPhone", android: "Set up your phone", win: "Set up your PC", mac: "Set up your Mac", linux: "Set up your Linux PC" }, awayQ: "Point its camera at the code below. This page opens there with the same steps.", awayC: "Send yourself this page's address and open it there.",
      ext: "Only need your browser?", extB: "An add-on for Chrome, without installing the app", extGet: "Download the extension", extBF: "An add-on for Chrome or Firefox, without installing the app", x1: "Add it to your browser", x1b: "Press the button, then confirm with Add in the window that your browser opens.", x1f: "Press the button. When Firefox asks, choose Continue to Installation, then Add.", addC: "Add to Chrome", addF: "Add to Firefox",
      e1: "Download and unzip it", e1b: "Right-click the downloaded file and choose Extract All. Keep that folder: deleting it removes the extension.", e2: "Open Chrome's extensions page", e2b: "Tap the address to copy it, paste it into Chrome's address bar and press Enter.", e2c: "Address copied. Paste it into the address bar and press Enter.", e4: "Switch on Developer mode", e4b: "It is at the top right of that page.", e5: "Load the folder", e5b: "Press Load unpacked and choose the folder you unzipped.", e3: "Paste your link", e3b: "Click the AcclineVPN icon by the address bar (it may be under the puzzle-piece button), paste your link and press the power button.",
      t1: "Bring the app to your TV", t1b: "Download it here, on your phone. Then install the free app Send Files to TV from the Play Store on the phone and on the TV, and send the file across. A USB stick works too.", t2: "Open the file on the TV", t2b: "If the TV asks, allow that app to install. This needs a TV or box with Android TV or Google TV.", t3: "Sign in with your phone", t3b: "Choose Get started on the TV and scan the code on its screen. Paste this link there and tap Send.", t4: "Press OK on the power button", t4b: "The first time, the TV asks to allow a VPN.",
      fix: "It doesn't connect?", tips: ["Choose another location, or set Protocol to Automatic.", "Try the other internet: mobile data instead of Wi-Fi, or the other way round.", "Switch off any other VPN. A device uses only one at a time.", "The app can't open your link? Turn on Support connection on its first page, then add the link."], tipsIos: ["Open AcclineVPN and choose another location.", "Try the other internet: mobile data instead of Wi-Fi, or the other way round.", "Some networks block this type of VPN. An app from the App Store gets through more often: install one of these, come back and tap its name."],
      a1: "Install an app", a1b: { ios: "Get one of these from the App Store: Streisand, Happ, V2Box or Hiddify.", android: "Hiddify, Happ or v2rayNG.", win: "Hiddify or v2rayN.", mac: "Streisand, V2Box or Hiddify." }, a2: "Add your plan to it", a2b: "Come back here and tap the app you installed.", a2w: "Click Hiddify to add your plan. For v2rayN, copy your link and paste it in.", a3: "Connect", a3b: "Choose a location in the app and switch it on.",
      code: "Your code and link", codeB: "They hold your whole plan. Keep them to yourself.", how: "Instructions", hideHow: "Hide",
      c1: "On a new device, open AcclineVPN", c1b: "Not installed yet? Point the phone's camera at this code and this page opens there.", c2: "Tap Scan QR code", c2b: "Point the camera at this code. On the same device, take a screenshot of it and choose that picture.", c3: "No camera? Use the link", c3b: "Copy it here and press Paste in the app.", c4: "Press the power button", c4b: "Your plan and every location are already in the app.",
      other: "Use another app", otherB: "Already have one of these? Tap its name to add your plan.", copy: "Copy", copied: "Copied", told: (n) => `${n} counts how much data each site uses on your plan. It keeps the names of the sites for 30 days, but not the pages or what you do there.`,
      locs: "Single locations", locsB: (n) => (n === 1 ? "1 connection to copy" : `${n} connections to copy`), man: "Manual setup", manB: "WireGuard, OpenVPN and built-in VPN settings", login: "User name", pass: "Password", device: (n) => `WireGuard, device ${n}`, tg: "SOCKS5 in Telegram", all: "Every location in Settings, VPN", allB: "Get the profile", swap: "فارسی", more: "Other ways",
    },
    fa: {
      used: (a, b) => `${a} از ${b} گیگ مصرف شده`, usedOnly: (a) => `${a} گیگ مصرف شده`, left: "گیگ مانده", noLimit: "حجم نامحدود",
      ended: (d) => `${d} تمام شد`, today: "امروز تمام می‌شود", days: (n) => `${n} روز مانده`, ends: (d) => `تا ${d}`, never: "بدون تاریخ پایان", waiting: (n) => `${n} روز شما از اولین اتصال شروع می‌شود`, lands: (n) => `${n} کشور`,
      stop: { limited: ["حجم‌تان تمام شده", "اشتراک‌تان را تمدید کنید؛ همین لینک دوباره کار می‌کند."], expired: ["اشتراک‌تان تمام شده", "تمدیدش کنید؛ همین لینک دوباره کار می‌کند."], paused: ["چند دقیقه متوقف شده", "دستگاه‌های زیادی همزمان وصل بودند. یکی را قطع کنید، خودش دوباره وصل می‌شود."], disabled: ["این اشتراک غیرفعال است", "به فروشگاهی که از آن خرید کرده‌اید پیام بدهید."] },
      start: "در سه قدم وصل شوید", choose: "دستگاه‌تان را انتخاب کنید", app: "AcclineVPN", appB: "برنامهٔ خودمان؛ سریع‌ترین مسیر را خودش پیدا می‌کند.", best: "پیشنهاد ما",
      get: { tv: "دانلود برای تلویزیون اندرویدی", android: "دانلود برای اندروید", win: "دانلود برای ویندوز", mac: "دانلود برای مک", "mac-arm64": "دانلود برای مک", "mac-x64": "مک‌تان پردازندهٔ Intel دارد؟ این را دانلود کنید", linux: "دانلود برای لینوکس" },
      i1: "برنامه را نصب کنید", i1b: { android: "وقتی دانلود شد، فایل را باز کنید. اگر اندروید پرسید، به مرورگر اجازهٔ نصب بدهید.", win: "وقتی دانلود شد، فایل را باز کنید و «نصب» را بزنید.", mac: "وقتی دانلود شد، فایل را باز کنید و AcclineVPN را روی پوشهٔ Applications بکشید.", linux: "وقتی دانلود شد، فایل را باز کنید و «Install» را بزنید. برای Ubuntu، ‏Debian و Mint شصت‌وچهار بیتی است." },
      warn: { android: "اگر Play Protect جلویش را گرفت، More details و بعد Install anyway را بزنید.", win: "اگر ویندوز یک پنجرهٔ آبی نشان داد، More info و بعد Run anyway را بزنید.", mac: "اگر مک بازش نکرد، به System Settings و بخش Privacy & Security بروید و پایین صفحه Open Anyway را بزنید.", linux: "باز نمی‌شود؟ در ترمینال و در پوشهٔ دانلود بزنید: sudo apt install ./AcclineVPN-linux-x64.deb" },
      i2: "لینک‌تان را کپی کنید و در برنامه بچسبانید", i2b: "اشتراک و همهٔ لوکیشن‌ها داخل همین لینک است. در برنامه «چسباندن» و بعد «افزودن» را بزنید.", i3: "دکمهٔ روشن را بزنید", i3b: "بار اول، دستگاه برای VPN اجازه می‌خواهد. اجازه بدهید؛ تمام، وصل شدید.", copyLink: "کپی لینک من",
      add: "افزودن به آیفون", s1: "برنامه را اضافه کنید", s1b: "دکمه را بزنید و بعد Allow.", s2: "در Settings نصبش کنید", s2b: "برنامهٔ Settings را باز کنید و بالای صفحه روی این بزنید:", s2c: "بعد Install را بزنید. آیفون می‌گوید پروفایل امضا نشده؛ مشکلی نیست.", s3: "دکمهٔ روشن را بزنید", s3b: "AcclineVPN حالا روی صفحهٔ اصلی آیفون است. بازش کنید، دکمهٔ روشن را بزنید و هر لوکیشنی خواستید همان‌جا انتخاب کنید.",
      priv: "رمز شما داخل این فایل است؛ برای کسی نفرستیدش.", safari: "این صفحه را در سافاری باز کنید", safariB: "روی آیفون فقط سافاری می‌تواند VPN اضافه کند. اگر دکمه سافاری را باز نکرد، آدرس را کپی کنید و آنجا بچسبانید.", toSafari: "باز کردن در سافاری", already: "همین حالا در سافاری هستم", saved: "می‌خواهد فایل ذخیره کند؟", savedB: "یعنی در سافاری نیستید. همین صفحه را آنجا باز کنید و دوباره دکمه را بزنید. اگر فایل را ذخیره کرده‌اید، در برنامهٔ Files روی آن بزنید.", copyPage: "کپی آدرس صفحه",
      away: { tv: "راه‌اندازی روی تلویزیون", ios: "راه‌اندازی روی آیفون", android: "راه‌اندازی روی گوشی", win: "راه‌اندازی روی ویندوز", mac: "راه‌اندازی روی مک", linux: "راه‌اندازی روی لینوکس" }, awayQ: "دوربین آن گوشی را روی کد پایین بگیرید؛ همین صفحه با همین مراحل آنجا باز می‌شود.", awayC: "آدرس این صفحه را برای خودتان بفرستید و آنجا بازش کنید.",
      ext: "فقط مرورگر را می‌خواهید؟", extB: "افزونه برای Chrome، بدون نصب برنامه", extGet: "دانلود افزونه", extBF: "افزونه برای Chrome یا Firefox، بدون نصب برنامه", x1: "به مرورگر اضافه کنید", x1b: "دکمه را بزنید و در پنجره‌ای که مرورگر باز می‌کند، افزودن (Add) را تأیید کنید.", x1f: "دکمه را بزنید. وقتی Firefox پرسید، Continue to Installation و بعد Add را بزنید.", addC: "افزودن به Chrome", addF: "افزودن به Firefox",
      e1: "دانلود کنید و از حالت فشرده خارج کنید", e1b: "روی فایل دانلودشده راست‌کلیک کنید و Extract All را بزنید. آن پوشه را نگه دارید؛ اگر پاک شود افزونه هم حذف می‌شود.", e2: "صفحهٔ افزونه‌های Chrome را باز کنید", e2b: "روی آدرس بزنید تا کپی شود، آن را در نوار آدرس Chrome بچسبانید و Enter بزنید.", e2c: "آدرس کپی شد. در نوار آدرس بچسبانید و Enter بزنید.", e4: "Developer mode را روشن کنید", e4b: "بالا، سمت راست همان صفحه است.", e5: "پوشه را انتخاب کنید", e5b: "دکمهٔ Load unpacked را بزنید و همان پوشه‌ای را که از فایل خارج کردید انتخاب کنید.", e3: "لینک را بچسبانید", e3b: "روی آیکن AcclineVPN کنار نوار آدرس بزنید (شاید زیر دکمهٔ پازل باشد)، لینک‌تان را بچسبانید و دکمهٔ اتصال را بزنید.",
      t1: "برنامه را به تلویزیون ببرید", t1b: "همین‌جا با گوشی دانلودش کنید. بعد برنامهٔ رایگان Send Files to TV را از پلی‌استور، هم روی گوشی و هم روی تلویزیون نصب کنید و فایل را بفرستید. با فلش هم می‌شود.", t2: "فایل را در تلویزیون باز کنید", t2b: "اگر تلویزیون پرسید، به آن برنامه اجازهٔ نصب بدهید. تلویزیون یا باکس باید Android TV یا Google TV داشته باشد.", t3: "با گوشی وارد شوید", t3b: "در تلویزیون «شروع کنید» را بزنید و کد روی صفحه را با گوشی اسکن کنید. این لینک را آنجا بچسبانید و «ارسال» را بزنید.", t4: "روی دکمهٔ گرد روشن، OK را بزنید", t4b: "بار اول تلویزیون برای VPN اجازه می‌خواهد.",
      fix: "وصل نمی‌شود؟", tips: ["یک لوکیشن دیگر انتخاب کنید یا پروتکل را روی «خودکار» بگذارید.", "با اینترنت دیگری امتحان کنید؛ مثلاً به‌جای وای‌فای، دیتای گوشی.", "اگر VPN دیگری روشن است، خاموشش کنید. هر دستگاه فقط یکی را روشن نگه می‌دارد.", "برنامه لینک‌تان را باز نمی‌کند؟ در صفحهٔ اول برنامه «اتصال پشتیبانی» را روشن کنید و بعد لینک را اضافه کنید."], tipsIos: ["AcclineVPN را باز کنید و یک لوکیشن دیگر انتخاب کنید.", "با اینترنت دیگری امتحان کنید؛ مثلاً به‌جای وای‌فای، دیتای گوشی.", "بعضی اینترنت‌ها این نوع VPN را می‌بندند و برنامه‌های App Store راحت‌تر رد می‌شوند. یکی از این‌ها را نصب کنید، برگردید و روی اسمش بزنید."],
      a1: "یک برنامه نصب کنید", a1b: { ios: "یکی از این‌ها را از App Store بگیرید: Streisand، ‏Happ، ‏V2Box یا Hiddify.", android: "Hiddify، ‏Happ یا v2rayNG.", win: "Hiddify یا v2rayN.", mac: "Streisand، ‏V2Box یا Hiddify." }, a2: "اشتراک‌تان را به آن اضافه کنید", a2b: "برگردید همین‌جا و روی برنامه‌ای که نصب کردید بزنید.", a2w: "روی Hiddify بزنید تا اشتراک اضافه شود. برای v2rayN، لینک را کپی کنید و در آن بچسبانید.", a3: "وصل شوید", a3b: "در برنامه یک لوکیشن انتخاب کنید و روشنش کنید.",
      code: "کد و لینک شما", codeB: "کل اشتراک‌تان داخل این‌هاست؛ به کسی ندهید.", how: "راهنما", hideHow: "بستن راهنما",
      c1: "روی دستگاه جدید، AcclineVPN را باز کنید", c1b: "هنوز نصب نکرده‌اید؟ دوربین گوشی را روی این کد بگیرید تا همین صفحه آنجا باز شود.", c2: "«اسکن کد QR» را بزنید", c2b: "دوربین را روی این کد بگیرید. اگر روی همین دستگاه هستید، از کد اسکرین‌شات بگیرید و همان عکس را انتخاب کنید.", c3: "دوربین ندارید؟ با لینک", c3b: "لینک را از همین‌جا کپی کنید و در برنامه «چسباندن» را بزنید.", c4: "دکمهٔ روشن را بزنید", c4b: "اشتراک و همهٔ لوکیشن‌ها از قبل داخل برنامه است.",
      other: "با یک برنامهٔ دیگر", otherB: "یکی از این‌ها را دارید؟ روی اسمش بزنید تا اشتراک‌تان اضافه شود.", copy: "کپی", copied: "کپی شد", told: (n) => `${n} حساب می‌کند هر سایت چقدر از اشتراک شما مصرف کرده. اسم سایت‌ها ۳۰ روز می‌ماند، ولی نه صفحه‌ها ثبت می‌شود و نه کاری که آنجا می‌کنید.`,
      locs: "لوکیشن‌ها، تک به تک", locsB: (n) => `${n} کانفیگ برای کپی`, man: "تنظیم دستی", manB: "WireGuard، ‏OpenVPN و VPN خود دستگاه", login: "نام کاربری", pass: "رمز عبور", device: (n) => `WireGuard، دستگاه ${n}`, tg: "SOCKS5 در تلگرام", all: "همهٔ لوکیشن‌ها در Settings، بخش VPN", allB: "دریافت پروفایل", swap: "English", more: "راه‌های دیگر",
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
  async function copy(text, said = T.copied) {
    try { await navigator.clipboard.writeText(text); }
    catch { // plain http pages have no clipboard access
      const a = E("textarea", { style: "position:fixed;opacity:0", readonly: true }); a.value = text; document.body.append(a); a.select(); a.setSelectionRange(0, text.length); document.execCommand("copy"); a.remove();
    }
    toast(said);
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

  function schemes(list) {
    const n = encodeURIComponent(D.server), u = encodeURIComponent(D.sub);
    const to = { Streisand: `streisand://import/${D.sub}#${n}`, Happ: `happ://add/${D.sub}`, V2Box: `v2box://install-sub?url=${u}&name=${n}`, Hiddify: `hiddify://import/${D.sub}#${n}`, v2rayNG: `v2rayng://install-sub?url=${u}&name=${n}`, Karing: `karing://install-config?url=${u}&name=${n}` };
    return E("div", { class: "apps" }, list.map((x) => E("a", { href: to[x] }, x)));
  }
  const APPS = { ios: ["Streisand", "Happ", "V2Box", "Hiddify", "Karing"], android: ["Hiddify", "Happ", "v2rayNG", "Karing"], win: ["Hiddify"], mac: ["Streisand", "V2Box", "Hiddify"], linux: ["Hiddify"] };
  const canLink = D.sub && items.length > 0;

  // ---------- the plan: the planet, and on it one card with everything that matters
  const plain = (n) => n.normalize("NFD").replace(/[\u0300-\u036f’' .-]/g, "").toLowerCase();
  const point = (cc, city) => { const l = (GEO[cc] || "").split(";").filter(Boolean).map((x) => x.split("|")), p = (city && l.find((x) => plain(x[0]) === plain(city))) || l[0]; return p && { lat: +p[1], lon: +p[2] }; };
  let drop;
  function plan() {
    const stop = T.stop[D.status], rest = Math.max(0, D.quota - D.used), pct = D.quota ? Math.min(100, (D.used / D.quota) * 100) : 0, fa = (n) => (lang === "fa" ? num(n) : n);
    const days = D.expires ? Math.max(0, Math.ceil((D.expires * 1000 - Date.now()) / 864e5)) : 0, date = D.expires && new Date(D.expires * 1000).toLocaleDateString(loc, { day: "numeric", month: "long" });
    // each place once, so that the planet shows where the plan can take them
    const at = {}; for (const x of [...items, ...vpn]) if (x.cc) { const k = x.cc + "/" + (x.city || ""), p = at[k] || point(x.cc, x.city); if (p) at[k] ||= { ...p, el: E("span", { class: "spot2" }, E("i"), E("b", null, flag(x.cc), x.city ? cityName(x.city, lang) : place(x))) }; }
    const spots = Object.values(at).slice(0, 14), lands = [...new Set([...items, ...vpn].map((x) => x.cc).filter(Boolean))], globe = E("div", { class: "globe", "aria-hidden": "true" }, spots.map((p) => p.el));
    const bar = E("i"); bar.style.width = (stop ? 100 : Math.max(pct, 1.5)) + "%";
    const pill = D.status === "expired" ? T.ended(date) : D.expires ? (days ? T.days(fa(days)) : T.today) : D.days ? T.days(fa(D.days)) : T.never;
    const out = E("section", { class: "plan" + (stop ? " stop" : "") + (D.quota && rest / D.quota < 0.12 ? " low" : "") }, E("div", { class: "sky" }, globe),
      E("header", null, E(navigator.standalone ? "a" : "div", { class: "brand ltr", href: navigator.standalone && base + "/home" }, navigator.standalone && I("back"), E("img", { class: "logo", src: base + "/page/icon.png", alt: "" }), D.server), E("button", { class: "lang", lang: lang === "fa" ? "en" : "fa", on: () => { lang = lang === "fa" ? "en" : "fa"; keep.set(lang); draw(); } }, I("lang"), T.swap)),
      E("div", { class: "pcard" }, E("div", { class: "pt" }, E("span", { class: "one", dir: "auto" }, D.name), E("span", { class: "pill" }, pill)),
        stop ? [E("h1", null, stop[0]), E("p", null, stop[1])] : D.quota ? E("h1", null, E("span", { class: "ltr" }, gb(rest)), E("small", null, T.left)) : E("h1", { class: "word" }, T.noLimit),
        (stop ? D.quota > 0 : true) && E("div", { class: "tube", "aria-hidden": "true" }, bar), E("div", { class: "pu" }, E("span", null, D.quota ? T.used(gb(D.used), gb(D.quota)) : T.usedOnly(gb(D.used))), !stop && (D.expires ? E("span", null, T.ends(date)) : lands.length > 0 && E("span", null, T.lands(fa(lands.length))))),
        !stop && !D.expires && D.days > 0 && E("p", null, T.waiting(fa(D.days)))));
    drop?.(); drop = null; const go = () => { drop = planet(globe, base + "/page/earth.webp", spots, (w, h) => ({ x: w / 2, y: h - 10, r: Math.min(w * 0.56, h - 10 - 104, 230) }), !!stop); };
    queueMicrotask(go); return out;
  }

  // ---------- the way to connect: one device, three steps, AcclineVPN first
  const filesOf = (os) => (os === "mac" ? ["mac-arm64", "mac-x64"] : [os === "tv" ? "android" : os]).filter((k) => D.apps && D.apps[k] && D.apps[k].ready);
  const shot = (n) => E("img", { class: "shot", src: `${base}/page/how${n}-${lang}.webp`, alt: "", width: 374, height: n === 1 ? 211 : 294, loading: "lazy" });
  const linkBtn = (c = "btn") => E("button", { class: c, on: () => copy(D.sub) }, I("copy"), T.copyLink);
  const appHead = () => E("div", { class: "ahead" }, E("img", { src: base + "/page/icon.png", alt: "" }), E("div", { class: "grow" }, E("div", { class: "t" }, E("b", { class: "ltr" }, T.app), E("em", { class: "best" }, T.best)), E("span", null, T.appB)));
  const tips = (l) => E("ul", { class: "tips" }, l.map((x) => E("li", null, x)));
  const warn = (os) => E("p", { class: "note" }, I("help"), E("span", null, T.warn[os]));
  const without = (os) => [steps([T.a1, P(T.a1b[os])], [T.a2, P(os === "win" ? T.a2w : T.a2b), schemes(APPS[os]), os === "win" && linkBtn("btn soft")], [T.a3, P(T.a3b)])];
  function iphone() {
    if (!D.iphone) return canLink ? without("ios") : null;
    const row = (label, end) => E("div", { class: "ios", "aria-hidden": "true" }, label, end);
    const out = [appHead(), here === "ios" && !safari
      ? E("div", { class: "hand" }, E("h3", null, T.safari), P(T.safariB), toSafari && E("a", { class: "btn", href: toSafari }, I("next"), T.toSafari), E("button", { class: toSafari ? "btn soft" : "btn", on: () => copy(location.href.split("#")[0]) }, I("copy"), T.copyPage), E("a", { class: "text", href: base + "/acclinevpn.mobileconfig?l=" + lang }, T.already))
      : steps([T.s1, P(T.s1b), E("a", { class: "btn", href: base + "/acclinevpn.mobileconfig?l=" + lang }, I("plus"), T.add), here === "ios" && E("details", { class: "asks" }, E("summary", null, T.saved), P(T.savedB), toSafari && E("a", { class: "text", href: toSafari }, T.toSafari)), E("p", { class: "note" }, I("lock"), E("span", null, T.priv))],
        [T.s2, P(T.s2b), row("Profile Downloaded", I("next")), P(T.s2c)], [T.s3, P(T.s3b), shot(2)])];
    out.push(fold("help", T.fix, null, "fix", tips(T.tipsIos), canLink && schemes(APPS.ios))); return out;
  }
  function app(os) {
    const files = filesOf(os); if (!canLink) return null;
    if (os === "tv") return files.length ? [appHead(), steps([T.t1, P(T.t1b), E("a", { class: "btn", download: "", href: `${base}/app/${D.apps.android.name}` }, I("get"), T.get.tv)], [T.t2, P(T.t2b)], [T.t3, P(T.t3b), linkBtn()], [T.t4, P(T.t4b)]), fold("help", T.fix, null, "fix", tips(T.tips))] : null; if (!files.length) return without(os);
    return [appHead(), steps([T.i1, P(T.i1b[os]), files.map((k, i) => E("a", { class: i ? "text" : "btn", download: "", href: `${base}/app/${D.apps[k].name}` }, !i && I("get"), T.get[k])), warn(os)],
      [T.i2, P(T.i2b), linkBtn(), shot(1)], [T.i3, P(T.i3b), shot(2)]), fold("help", T.fix, null, "fix", tips(T.tips))];
  }
  const pic = (n) => E("img", { class: "shot", src: `${base}/page/ext${n}.webp`, alt: "", width: 374, height: 150, loading: "lazy" });
  /** Chrome lets no web page open its own pages, so the address is copied for the person to paste. */
  const address = () => E("button", { class: "btn soft ltr", on: () => copy("chrome://extensions", T.e2c) }, I("copy"), "chrome://extensions");
  /** For computers: the browser extension, folded away under the app. */
  const extension = () => {
    if (!canLink || !D.ext) return null;
    const S = { ...D.stores }, me = /Firefox\//.test(ua) ? "firefox" : "chrome", last = [T.e3, P(T.e3b), linkBtn()], add = { chrome: T.addC, firefox: T.addF };
    if (S.firefox && !/^https:/.test(S.firefox)) S.firefox = base + "/" + S.firefox;
    // From a store the browser installs it by itself. The browser that is open comes first. Chrome takes it only from its own store,
    // and Firefox has to open its link in this very tab.
    const mine = S[me], l = [me, "chrome", "firefox"].filter((k, i, a) => S[k] && a.indexOf(k) === i);
    if (l.length && (mine || here === "ios" || here === "android")) return fold("grid", T.ext, S.firefox && S.chrome ? T.extBF : T.extB, null, steps([T.x1, P(l[0] === "firefox" ? T.x1f : T.x1b), l.map((k, i) => E("a", { class: i ? "text" : "btn", href: S[k], ...(k === "firefox" ? {} : { target: "_blank", rel: "noopener" }) }, !i && I("plus"), add[k]))], last));
    const else_ = l.length > 0 && E("div", null, l.map((k) => E("a", { class: "text", style: "margin-inline-end:18px", href: S[k], target: "_blank", rel: "noopener" }, add[k])));
    return fold("grid", T.ext, T.extB, null, steps([T.e1, P(T.e1b), E("a", { class: "btn soft", download: "", href: base + "/acclinevpn-chrome.zip" }, I("get"), T.extGet), else_, pic(1)], [T.e2, P(T.e2b), address(), pic(2)], [T.e4, P(T.e4b), pic(3)], [T.e5, P(T.e5b), pic(4)], last));
  };
  /** Someone sets up another device than the one in their hand: how this page gets there. */
  const away = (os) => { const phone = os === "ios" || os === "android", hold = here === "ios" || here === "android"; return E("div", { class: "away" }, I(os), E("div", { class: "grow" }, E("b", null, T.away[os]), E("span", null, phone && !hold ? T.awayQ : T.awayC)), !(phone && !hold) && copier(page, T.copy, T.copyPage)); };
  function connect() {
    const linux = filesOf("linux").length && canLink, tabs = ["ios", "android", "win", "mac", ...(linux ? ["linux"] : []), ...(filesOf("tv").length && canLink ? ["tv"] : [])], names = { tv: "TV", ios: "iPhone", android: "Android", win: "Windows", mac: "Mac", linux: "Linux" };
    if (!tabs.includes(tab)) tab = "win";
    if (!canLink && !D.iphone) return null;
    const slide = E("i", { "aria-hidden": "true" }); slide.style.transform = `translateX(${(lang === "fa" ? -1 : 1) * tabs.indexOf(tab) * 100}%)`;
    const pick = (k, focus) => { const from = slide.style.transform; tab = k; draw(); const s = document.querySelector(".tabs i"), to = s.style.transform; s.style.transition = "none"; s.style.transform = from; s.getBoundingClientRect(); s.style.transition = ""; s.style.transform = to; if (focus) $("t-" + k).focus({ preventScroll: true }); };
    const bar = E("div", { class: "tabs" + (tabs.length > 5 ? " six" : tabs.length > 4 ? " five" : ""), role: "tablist", "aria-label": T.choose }, slide, tabs.map((k) => E("button", { role: "tab", id: "t-" + k, "aria-selected": String(k === tab), "aria-controls": "how", tabindex: k === tab ? 0 : -1, on: () => pick(k, true) }, I(k), names[k])));
    bar.onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); pick(tabs[(tabs.indexOf(tab) + d * (lang === "fa" ? -1 : 1) + tabs.length) % tabs.length], true); } };
    return E("section", { class: "connect" }, E("h2", null, T.start), bar, E("div", { id: "how", class: "card", role: "tabpanel", "aria-labelledby": "t-" + tab }, here && here !== tab && tab !== "tv" && away(tab), (tab === "ios" ? iphone() : app(tab)) || P(T.a3b), ["win", "mac", "linux"].includes(tab) && extension()));
  }

  // ---------- the code and the link, with their own instructions
  let told = false;
  function code() {
    if (!canLink) return null;
    const list = E("div", { id: "howcode", hidden: !told }, steps([T.c1, P(T.c1b)], [T.c2, P(T.c2b)], [T.c3, P(T.c3b)], [T.c4, P(T.c4b)])), b = E("button", { class: "btn soft", "aria-expanded": String(told), "aria-controls": "howcode" }, I("help"), told ? T.hideHow : T.how);
    b.onclick = () => { told = !told; list.hidden = !told; b.setAttribute("aria-expanded", told); b.replaceChildren(I("help"), told ? T.hideHow : T.how); if (told) list.scrollIntoView({ block: "nearest", behavior: "smooth" }); };
    return E("section", { class: "card code" }, E("h2", null, T.code), E("p", { class: "mute" }, T.codeB), E("div", { class: "qr", role: "img", "aria-label": T.code }), E("div", { class: "pair" }, linkBtn(), b), list);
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
    if (canLink && tab !== "tv" && (tab === "ios" ? D.iphone : filesOf(tab).length)) out.push(fold("grid", T.other, null, null, E("p", { class: "mute" }, T.otherB), schemes(APPS[tab])));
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
    const open = [...document.querySelectorAll(".more>details")].map((d) => d.open), q = code();
    const rest = [connect(), q, more(), E("footer", null, D.sites && E("p", { class: "tip told" }, I("lock"), E("span", {}, T.told(D.server))), E("p", { class: "maker ltr" }, E("img", { class: "logo", src: base + "/page/icon.png", alt: "" }), "AcclineVPN by Accountor"))].filter(Boolean);
    if (hero && hero.isConnected) { while (hero.nextSibling) hero.nextSibling.remove(); hero.after(...rest); } else $("m").replaceChildren(E("main", { class: "wrap" }, (hero = plan()), rest));
    if (q) drawQR(q.querySelector(".qr"), D.sub);
    document.querySelectorAll(".more>details").forEach((d, i) => (d.open = !!open[i]));
  }
  draw();
})();
