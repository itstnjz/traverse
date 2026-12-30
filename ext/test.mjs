// Run by TestRealExtBrowser (ext_test.go): node ext/test.mjs chrome|firefox. The extension is the built one in ext/out.
import assert from "node:assert/strict"; import path from "node:path";
const which = process.argv[2], { LINK, HTTP_SITE, HTTPS_SITE, CONTROL } = process.env, shots = process.env.SHOTS || "/tmp/extshots";
const driver = (await import(`./test-${which}.mjs`)).default;
const ctl = async (p = "/") => (await fetch(CONTROL + p)).json();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, f, ms = 30000) { const end = Date.now() + ms; let x, err; do { try { if ((x = await f())) return x; } catch (e) { err = e; } await sleep(250); } while (Date.now() < end); throw Error("timed out: " + what + " " + (err || "")); }
const ok = (s) => console.log("ok  " + s);
const same = async (before) => { const n = (await ctl()).bytes - before; assert.ok(n < 50000, "went through the proxy: " + n); }; // a page is 100000 bytes; the last of older connections may still be counted

const B = await driver(path.resolve(import.meta.dirname, "out", which), shots);
try {
  const p = B.popup, one = (sel) => `document.querySelector(${JSON.stringify(sel)})`, text = (sel) => p.run(`(${one(sel)}?.innerText || "")`), has = (sel) => p.run(`!!${one(sel)}`), click = async (sel) => { await until("there: " + sel, () => has(sel), 6000); await p.run(`(${one(sel)}.click(), true)`); };
  const state = () => p.run(`(${one(".power")}?.className || "").replace("power ", "")`), tab = async (n) => { await click(".t-" + n); await sleep(500); };
  const type = (s) => p.run(`(() => { const i = ${one(".field input")}; i.value = ${JSON.stringify(s)}; i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`), add = async (s) => { await type(s); await sleep(150); await click(".hello form .btn"); };
  await until("first page", () => has(".hello .slide")); await sleep(1500);
  await p.shot("start"); await click(".slide"); await until("link field", () => has(".field input")); await sleep(500); await p.shot("setup");
  if (B.offered) {
    const f = await B.offered(LINK);
    assert.equal(f.name, "acclinevpn-chrome.zip"); assert.ok(f.size > 100000); ok("the customer's page offers the extension, and it downloads");
  }
  await add("not a link");
  await until("bad link", async () => /not a subscription link/.test(await text(".hello .err"))); ok("text that is no link is refused");
  await add(LINK.replace(/\/s\/.*/, "/s/nothing-here"));
  await until("dead link", async () => /did not work/.test(await text(".hello .err")), 20000); ok("a dead link is refused");
  await add("  " + LINK + "?x=1#top ");
  await until("home", () => has(".power"));
  await until("usage", async () => /[GM]B/.test(await text(".usage"))); ok("the link is added");
  await p.run(`(globalThis.browser || chrome).storage.local.set({ probe: ${JSON.stringify(HTTP_SITE + "/204")} })`);

  let before = (await ctl()).bytes;
  assert.equal(await B.visit(HTTP_SITE + "/"), 100000);
  await sleep(500);
  await same(before); ok("off: pages do not go through the proxy");

  const connected = () => until("connected", async () => { const c = await state(); if (c === "error") throw Error(await text(".info")); return c === "on"; }, 40000);
  await click(".power"); await connected(); await p.shot("connected");
  for (const site of [HTTP_SITE, HTTPS_SITE]) {
    before = (await ctl()).bytes;
    assert.equal(await B.visit(site + "/"), 100000);
    await until("counted " + site, async () => (await ctl()).bytes - before >= 100000, 8000);
    ok("on: " + site.split(":")[0] + " pages go through the proxy");
  }

  const other = async () => { await click(".field-at"); await until("two places", () => p.run(`document.querySelectorAll(".sheet.on .grid .place").length === 2`)); await sleep(600); };
  await other(); await p.shot("places");
  let far = (await ctl()).far;
  await click(".sheet.on .grid .place:not(.on)"); await sleep(500); await connected();
  assert.equal(await B.visit(HTTPS_SITE + "/?there"), 100000);
  await until("far", async () => (await ctl()).far > far, 8000); ok("another location: pages leave from there");
  await other(); await click(".sheet.on .grid .place:not(.on)"); await sleep(500); await connected();
  await sleep(1500); far = (await ctl()).far;
  assert.equal(await B.visit(HTTP_SITE + "/?here"), 100000);
  await sleep(1500);
  assert.equal((await ctl()).far, far); ok("back again: pages leave from here");

  for (const n of ["globe", "gear", "speed"]) { await tab(n); await p.shot(n); }
  await tab("gear"); await click(".set .seg button:nth-of-type(2)"); await until("persian", () => p.run(`document.documentElement.dir === "rtl"`)); await p.shot("gear-fa");
  await tab("home"); await sleep(600); await p.shot("connected-fa"); await tab("gear"); await click(".set .seg button:nth-of-type(1)"); await tab("home"); ok("every page, in both languages");
  await tab("gear"); await click(".row:has(.five)"); await sleep(500); await click(".sheet.on .seg button:nth-of-type(2)"); await sleep(300); await click(".sheet.on .swatch"); await until("dark", () => p.run(`document.documentElement.dataset.theme === "dark"`)); await p.run(`(dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })), true)`); await tab("home"); await sleep(600); await p.shot("dark"); ok("the app's colors");
  if (B.whole) { assert.deepEqual(await B.whole("popup"), [384, 662]); ok("the window that the button opens"); }
  await click(".prot"); await sleep(700); await p.shot("details"); await p.run(`(dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })), true)`); await sleep(500);

  await ctl("/stop");
  await assert.rejects(B.visit(HTTP_SITE + "/?down", 8000)); ok("proxy gone: nothing goes around it");
  await ctl("/start");
  await until("works again", async () => (await B.visit(HTTP_SITE + "/?up", 8000)) === 100000); ok("proxy back: pages open again");

  await B.reopen();
  await until("still on", async () => (await state()) === "on");
  assert.equal(await B.visit(HTTP_SITE + "/?later"), 100000); ok("popup closed and opened again: still connected");

  await ctl("/end");
  await B.reopen(); // opening it reads the plan again
  await until("ended", async () => (await state()) === "error" && /paused/.test(await text(".info")));
  await p.shot("ended"); ok("ended plan: switched off, with the reason");
  before = (await ctl()).bytes;
  assert.equal(await B.visit(HTTP_SITE + "/?after"), 100000); await same(before); ok("and the browser is direct again");
  await ctl("/back");

  await B.reopen();
  await click(".power"); await connected(); ok("renewed: connects again");
  await click(".power"); await until("off", async () => (await state()) === "off");
  await sleep(500);
  before = (await ctl()).bytes; await B.visit(HTTP_SITE + "/?off"); await sleep(500);
  await same(before); ok("switched off: direct again");
  await tab("gear"); await click(".plan .two button:nth-child(2)"); await sleep(300); await click(".sheet.on .btn.red");
  await until("removed", () => has(".hello")); ok("the link is removed");
  assert.deepEqual(B.errors(), []); ok("no script errors");
} finally { await B.close(); }
