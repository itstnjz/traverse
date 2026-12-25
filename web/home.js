// Traverse on the Home Screen: one button for the iPhone's own VPN.
(() => {
  const $ = (id) => document.getElementById(id), q = new URLSearchParams(location.search);
  const keep = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private window */ } } };
  const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
  const alone = navigator.standalone || matchMedia("(display-mode: standalone)").matches || q.has("app");
  let lang = keep.get("lang") || (/^(fa|en)$/.test(q.get("l")) ? q.get("l") : /^fa/.test(navigator.language) ? "fa" : "en"), S = D.now, mode = S.on ? "on" : "off", help = "", blind = false, run = 0;
  if (!S.on) keep.set("own", S.ip);

  const TEXT = {
    en: {
      swap: "فارسی", off: "Not connected", offP: "Tap the button to connect", wait: "Connecting", waitP: "This takes a few seconds", on: "Connected", onP: (p) => p || "Your traffic goes through Traverse", stop: "Disconnecting", ip: "Your address", blind: "Can't reach the server. You can still try to connect.",
      power: { off: "Connect", on: "Disconnect", wait: "Cancel", stop: "Disconnecting" }, left: (n) => `${n} GB left`, of: (a, b) => `${a} of ${b} GB used`, free: "Unlimited data", used: (a) => `${a} GB used`, days: (n) => (n < 1 ? "Ends today" : n === 1 ? "1 day left" : `${n} days left`), never: "No end date", fresh: (n) => `${n} days, starting now`,
      ended: { limited: "Your data is used up", expired: "Your plan has ended", paused: "Paused: too many devices", disabled: "This plan is turned off" }, renew: "Renew your plan and this app works again.",
      place: "Change location", placeP: "Settings, then VPN", page: "Your plan and other devices", quick: "Use a shortcut instead", quickOn: "Using your shortcut", quickP: "If the button doesn't start the VPN",
      failT: "The VPN didn't start", failP: "Open Settings, then VPN. Tick an entry in the list, come back and try again.", failB: "Set up a shortcut instead",
      offT: "It's still connected", offF: "Turn it off in Settings, then VPN.", 
      plT: "Change location", plP: "The iPhone keeps your locations in its own settings.", pl: [["Open the Settings app", "Then open VPN. On some iPhones it's under General."], ["Tick a location", "Tap its name so the tick moves to it."], ["Come back and connect", "The button uses the ticked location."]], done: "Done",
      scT: "Connect with a shortcut", scP: "Apple's Shortcuts app can switch the VPN too. You set this up once.", sc: [["Make a new shortcut", "Open Shortcuts and tap +."], ["Add the VPN action", "Search for Set VPN and add it. Choose Toggle, then pick a location."], ["Name it Traverse", "Use exactly this name, in English letters, so the button can find it."]], scB: "Use my shortcut", scO: "Open Shortcuts", scX: "Go back to the normal button",
      getT: "Put Traverse on your Home Screen", getP: "Its own icon, a Connect button and your data at a glance.", get: [["Add Traverse", "Tap the button, then Allow."], ["Install it in Settings", "Open Settings and tap Profile Downloaded near the top, then Install. If you added the VPN before, this replaces it."], ["Open it from the Home Screen", "Look for the blue Traverse icon and tap Connect."]], getB: "Add Traverse", safari: "Open this page in Safari to add it.", other: "Open this page on an iPhone to add it.", none: "This plan has no location that works with the iPhone's own VPN.", back: "Back to your plan",
    },
    fa: {
      swap: "English", off: "وصل نیستید", offP: "برای اتصال دکمه را بزنید", wait: "در حال اتصال", waitP: "چند ثانیه طول می‌کشد", on: "وصل هستید", onP: (p) => p || "ترافیک شما از Traverse می‌گذرد", stop: "در حال قطع", ip: "نشانی شما", blind: "سرور در دسترس نیست. باز هم می‌توانید وصل شدن را امتحان کنید.",
      power: { off: "اتصال", on: "قطع اتصال", wait: "لغو", stop: "در حال قطع" }, left: (n) => `${n} گیگابایت باقی مانده`, of: (a, b) => `${a} از ${b} گیگابایت`, free: "حجم نامحدود", used: (a) => `${a} گیگابایت مصرف شده`, days: (n, s) => (n < 1 ? "پایان: امروز" : `${s} روز مانده`), never: "بدون تاریخ پایان", fresh: (n) => `${n} روز، از همین حالا`,
      ended: { limited: "حجم شما تمام شده", expired: "اشتراک شما تمام شده", paused: "متوقف: دستگاه‌ها زیاد است", disabled: "این اشتراک خاموش است" }, renew: "اشتراک را تمدید کنید تا برنامه دوباره کار کند.",
      place: "تغییر مکان", placeP: "Settings و سپس VPN", page: "اشتراک و دستگاه‌های دیگر", quick: "استفاده از Shortcut", quickOn: "با Shortcut شما کار می‌کند", quickP: "اگر دکمه VPN را روشن نمی‌کند",
      failT: "VPN روشن نشد", failP: "به Settings و سپس VPN بروید، یکی از مکان‌ها را تیک بزنید، برگردید و دوباره امتحان کنید.", failB: "راه دیگر: Shortcut",
      offT: "هنوز وصل است", offF: "آن را در Settings و سپس VPN خاموش کنید.",
      plT: "تغییر مکان", plP: "آیفون مکان‌های شما را در تنظیمات خودش نگه می‌دارد.", pl: [["برنامهٔ Settings را باز کنید", "سپس VPN را باز کنید. در بعضی آیفون‌ها داخل General است."], ["یک مکان را تیک بزنید", "نامش را بزنید تا تیک روی آن برود."], ["برگردید و وصل شوید", "دکمه با مکان تیک‌خورده وصل می‌شود."]], done: "باشه",
      scT: "اتصال با Shortcut", scP: "برنامهٔ Shortcuts اپل هم می‌تواند VPN را روشن و خاموش کند. فقط یک بار تنظیمش می‌کنید.", sc: [["یک Shortcut بسازید", "برنامهٔ Shortcuts را باز کنید و + را بزنید."], ["دستور VPN را اضافه کنید", "Set VPN را جست‌وجو و اضافه کنید. Toggle را انتخاب و یک مکان را مشخص کنید."], ["نامش را Traverse بگذارید", "دقیقاً همین نام با حروف انگلیسی، تا دکمه پیدایش کند."]], scB: "از Shortcut من استفاده کن", scO: "باز کردن Shortcuts", scX: "برگشت به دکمهٔ عادی",
      getT: "Traverse را به صفحهٔ اصلی اضافه کنید", getP: "با آیکن خودش، دکمهٔ اتصال و حجم باقی‌مانده.", get: [["Traverse را اضافه کنید", "دکمه را بزنید و سپس Allow را انتخاب کنید."], ["در Settings نصبش کنید", "به Settings بروید، بالای صفحه Profile Downloaded و سپس Install را بزنید. اگر قبلاً VPN را اضافه کرده‌اید، این جایگزین آن می‌شود."], ["از صفحهٔ اصلی بازش کنید", "آیکن آبی Traverse را پیدا کنید و اتصال را بزنید."]], getB: "افزودن Traverse", safari: "برای افزودن، این صفحه را در Safari باز کنید.", other: "برای افزودن، این صفحه را در آیفون باز کنید.", none: "این اشتراک مکانی ندارد که با VPN خود آیفون کار کند.", back: "برگشت به اشتراک",
    },
  };
  const ICON = { power: "M12 3.200v8.600M17.800 6.400a8.200 8.200 0 1 1-11.600 0", next: "m9 5 7 7-7 7", pin: "M12 21.500c4-4.300 7-7.800 7-11.500a7 7 0 1 0-14 0c0 3.700 3 7.200 7 11.500ZM12 12.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5Z", user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.500 20.500a7.500 7.500 0 0 1 15 0", bolt: "M13 2.500 4.500 13.500H11l-1 8 8.500-11H12z", check: "m5 12.500 4.500 4.500L19 7.500", plus: "M12 5v14M5 12h14" };
  const MARK = ["M3.1 4.6H10.3Q11.4 4.6 11.08 5.65L9.75 10.05Q9.43 11.1 8.33 11.1H3.1Q2 11.1 2 10V5.7Q2 4.6 3.1 4.6Z", "M15.1 4.6H20.6Q21.75 4.6 21.4 5.7L14.86 26.7Q14.5 27.8 13.35 27.8H8.9Q7.75 27.8 8.1 26.7L13.95 5.6Q14.25 4.6 15.1 4.6Z", "M25.2 4.6H29.5Q30.6 4.6 30.27 5.65L28.9 10.05Q28.57 11.1 27.47 11.1H22.95Q21.85 11.1 22.2 10.05L23.55 5.65Q23.88 4.6 25.2 4.6Z"];
  function E(tag, a, ...kids) {
    const e = document.createElement(tag);
    for (const k in a || {}) { if (a[k] == null || a[k] === false) continue; if (k === "on") e.onclick = a[k]; else e.setAttribute(k, a[k] === true ? "" : a[k]); }
    e.append(...kids.flat(9).filter((k) => k != null && k !== false)); return e;
  }
  function svg(paths, box, cls) { const N = "http://www.w3.org/2000/svg", s = document.createElementNS(N, "svg"); s.setAttribute("viewBox", box); s.setAttribute("aria-hidden", "true"); if (cls) s.setAttribute("class", cls); for (const d of paths) { const p = document.createElementNS(N, "path"); p.setAttribute("d", d); s.append(p); } return s; }
  const I = (n) => svg([ICON[n]], "0 0 24 24", "i");
  let T, loc;
  const num = (n, d = 0) => n.toLocaleString(loc, { maximumFractionDigits: d }), gb = (n) => { const v = n / 1073741824; return num(v, v < 10 ? 2 : v < 100 ? 1 : 0); };
  const place = () => { if (!S.cc) return ""; let c = S.cc; try { c = new Intl.DisplayNames([loc], { type: "region" }).of(c) || c; } catch { /* not a country */ } return S.city ? S.city + (lang === "fa" ? "، " : ", ") + c : c; };
  const steps = (l, extra = []) => E("ol", { class: "steps" }, l.map(([t, p], i) => E("li", null, E("span", { class: "n", "aria-hidden": "true" }, num(i + 1)), E("h3", null, t), E("p", null, p), extra[i])));

  // ---------- the VPN itself
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function ask(path, o) { const c = new AbortController(), t = setTimeout(() => c.abort(), 3000); try { const r = await fetch(BASE + path, { ...o, cache: "no-store", signal: c.signal }); if (!r.ok) throw 0; return await r.json(); } finally { clearTimeout(t); } }
  // The address other sites see. When it can't be read, the server judges from its sessions.
  async function exit() { const c = new AbortController(), t = setTimeout(() => c.abort(), 2500); try { return /^ip=(\S+)/m.exec(await (await fetch("https://www.cloudflare.com/cdn-cgi/trace", { cache: "no-store", signal: c.signal })).text())?.[1] || ""; } catch { return ""; } finally { clearTimeout(t); } }
  let seen = "";
  async function look() {
    try { seen = await exit(); S = await ask("/state?exit=" + encodeURIComponent(seen)); blind = false; if (!S.on) keep.set("own", S.ip); return true; } catch { blind = true; return false; }
  }
  // Opening an address that exists only inside the VPN makes iOS start it. A new name each time, so no old answer is reused.
  const knock = () => fetch(`https://c${Date.now().toString(36)}.${D.trigger}/`, { mode: "no-cors", cache: "no-store" }).catch(() => {});
  const shortcut = () => { location.href = "shortcuts://run-shortcut?name=Traverse"; };
  async function until(want, secs, mine, each) {
    for (let i = 0, end = Date.now() + secs * 1000; Date.now() < end; i++) { each?.(i); await sleep(900); if (mine !== run) return null; await look(); if (mine !== run) return null; if (!blind && S.on === want) return true; }
    return false;
  }
  async function connect() {
    const mine = ++run, sc = keep.get("sc"); mode = "wait"; help = ""; draw();
    if (sc) shortcut();
    const ok = await until(true, sc ? 20 : 16, mine, (i) => { if (!sc && i % 4 === 0) knock(); });
    if (ok === null) return;
    mode = ok ? "on" : "off"; help = ok ? "" : "fail"; draw();
  }
  async function disconnect() {
    const mine = ++run; mode = "stop"; help = ""; draw();
    if (keep.get("sc")) shortcut(); else await ask(`/off?exit=${encodeURIComponent(seen)}&ip=${encodeURIComponent(keep.get("own") || "")}`, { method: "POST" }).catch(() => {});
    const ok = await until(false, 10, mine);
    if (ok === null) return;
    mode = ok ? "off" : "on"; help = ok ? "" : "still"; draw();
  }
  function press() { if (mode === "off") connect(); else if (mode === "on") disconnect(); else if (mode === "wait") { run++; mode = "off"; draw(); } }
  async function check() { if (document.hidden || mode === "wait" || mode === "stop") return; const mine = run; await look(); if (mine !== run) return; mode = !blind && S.on ? "on" : "off"; if (mode === "on" && help === "fail") help = ""; if (mode === "off" && help === "still") help = ""; draw(); }
  document.addEventListener("visibilitychange", check); setInterval(check, 15000);

  // ---------- drawing
  function sheet(...body) { const d = $("d"); d.replaceChildren(E("div", { class: "in" }, body)); if (!d.open) d.showModal(); d.scrollTop = 0; }
  const close = () => $("d").close();
  $("d").addEventListener("click", (e) => { if (e.target === $("d")) close(); });
  const places = () => sheet(E("h2", null, T.plT), E("p", { class: "lead" }, T.plP), steps(T.pl, [null, E("div", { class: "ios", "aria-hidden": "true" }, place() && lang === "en" ? place() : D.server, I("check"))]), E("button", { class: "btn", on: close }, T.done));
  const quick = () => sheet(E("h2", null, T.scT), E("p", { class: "lead" }, T.scP), steps(T.sc, [null, E("div", { class: "ios", "aria-hidden": "true" }, "Toggle VPN")]),
    E("button", { class: "btn", on: () => { keep.set("sc", "1"); help = ""; close(); draw(); } }, T.scB), E("a", { class: "btn soft", href: "shortcuts://create-shortcut" }, T.scO), keep.get("sc") && E("button", { class: "btn soft", on: () => { keep.set("sc", null); close(); draw(); } }, T.scX));
  const swap = () => { lang = lang === "fa" ? "en" : "fa"; keep.set("lang", lang); draw(); };

  function app() {
    const days = S.expires ? Math.ceil((S.expires * 1000 - Date.now()) / 864e5) : 0, dead = !S.can, where = place();
    const when = S.expires ? T.days(days, num(Math.max(0, days))) : S.days ? T.fresh(num(S.days)) : T.never;
    const meter = E("i"); meter.style.width = (S.quota ? Math.min(100, (S.used / S.quota) * 100) : 0) + "%";
    const row = (icon, t, p, a) => E(a.href ? "a" : "button", { class: "row", ...a }, I(icon), E("span", { class: "g" }, t, p && E("small", null, p)), I("next"));
    return E("main", { class: "app " + (mode === "stop" ? "wait" : mode) },
      E("section", { class: "sky" }, E("div", { class: "sun" }), E("div", { class: "globe" }),
        E("div", { class: "bar" }, E("div", { class: "logo ltr" }, svg(MARK, "0 0 32 32"), "Traverse", E("small", null, "by Accountor")), E("button", { lang: lang === "fa" ? "en" : "fa", on: swap }, T.swap)),
        E("div", { class: "say", role: "status" }, E("h1", null, dead && mode === "off" ? T.ended[S.status] || T.off : T[mode]), E("p", null, dead && mode === "off" ? T.renew : mode === "on" ? T.onP(where) : mode === "wait" ? T.waitP : mode === "stop" ? "" : blind ? T.blind : T.offP),
          !blind && (mode === "on" || mode === "off") && S.ip && E("span", { class: "pill" }, T.ip, E("span", { class: "ltr" }, seen || S.ip))),
        E("button", { class: "power", "aria-label": T.power[mode], disabled: (dead && mode === "off") || mode === "stop", on: press }, I("power"))),
      E("section", { class: "sheet" },
        help && E("div", { class: "help", role: "alert" }, E("b", null, help === "fail" ? T.failT : T.offT), E("p", null, help === "fail" ? T.failP : T.offF), help === "fail" && E("button", { on: quick }, T.failB)),
        E("div", { class: "plan" }, E("div", null, E("b", null, S.quota ? T.left(gb(Math.max(0, S.quota - S.used))) : T.free), E("span", null, when)), S.quota > 0 && E("div", { class: "meter" }, meter), E("div", null, E("span", null, S.quota ? T.of(gb(S.used), gb(S.quota)) : T.used(gb(S.used))))),
        row("pin", T.place, T.placeP, { on: places }), row("bolt", keep.get("sc") ? T.quickOn : T.quick, T.quickP, { on: quick }), row("user", T.page, null, { href: BASE })));
  }
  function get() {
    const safari = /Version\/[\d.]+.*Safari/.test(navigator.userAgent), can = D.ready && S.can;
    return E("main", { class: "get" }, E("img", { src: BASE + "/page/icon.png", alt: "" }), E("h1", null, T.getT), E("p", { class: "lead" }, T.getP), can && steps(T.get),
      !can ? E("p", { class: "lead" }, S.can ? T.none : T.ended[S.status]) : !iphone ? E("p", { class: "lead" }, T.other) : !safari ? E("p", { class: "lead" }, T.safari) : E("a", { class: "btn", href: `${BASE}/traverse.mobileconfig?l=${lang}` }, I("plus"), T.getB),
      E("div", null, E("a", { class: "alt", href: BASE }, T.back)), E("div", null, E("button", { class: "alt", on: swap }, T.swap)));
  }
  function draw() {
    T = TEXT[lang]; loc = lang === "fa" ? "fa-IR" : "en-GB"; document.documentElement.lang = lang; document.documentElement.dir = lang === "fa" ? "rtl" : "ltr";
    const held = document.activeElement?.className === "power", old = document.querySelector(".app"), next = alone ? app() : get();
    if (old && alone && old.className !== next.className) { const to = next.className; next.className = old.className; $("m").replaceChildren(next); next.getBoundingClientRect(); next.className = to; } else $("m").replaceChildren(next);
    if (held) document.querySelector(".power")?.focus();
  }
  draw(); if (alone) check();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register(BASE + "/home-sw.js", { scope: BASE + "/home" }).catch(() => {});
})();
