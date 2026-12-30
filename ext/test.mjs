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
  const p = B.popup, text = (id) => p.run(`document.getElementById(${JSON.stringify(id)}).textContent`), click = (sel) => p.run(`document.querySelector(${JSON.stringify(sel)}).click()`);
  const visible = (id) => p.run(`!document.getElementById(${JSON.stringify(id)}).closest("[hidden]")`);
  const state = () => p.run(`document.getElementById("power").className`);
  const add = (s) => p.run(`(document.getElementById("link").value = ${JSON.stringify(s)}, document.getElementById("add").requestSubmit(), true)`);
  await until("setup screen", () => visible("setup"));
  await p.shot("setup");
  if (B.offered) {
    const f = await B.offered(LINK);
    assert.equal(f.name, "acclinevpn-chrome.zip"); assert.ok(f.size > 100000); ok("the customer's page offers the extension, and it downloads");
  }
  await add("not a link");
  await until("bad link", async () => (await text("adderr")).includes("did not work")); ok("a bad link is refused");
  await add("  My link: " + LINK + "?x=1#top\n");
  await until("home", () => visible("home"));
  assert.match(await text("used"), /GB/); ok("the link is added");
  await p.run(`(globalThis.browser || chrome).storage.local.set({ probe: ${JSON.stringify(HTTP_SITE + "/204")} })`);

  let before = (await ctl()).bytes;
  assert.equal(await B.visit(HTTP_SITE + "/"), 100000);
  await sleep(500);
  await same(before); ok("off: pages do not go through the proxy");

  const connected = () => until("connected", async () => { const c = await state(), e = await text("err"); if (e) throw Error(e); return c === "on"; }, 40000);
  await click("#power"); await connected(); await p.shot("connected");
  for (const site of [HTTP_SITE, HTTPS_SITE]) {
    before = (await ctl()).bytes;
    assert.equal(await B.visit(site + "/"), 100000);
    await until("counted " + site, async () => (await ctl()).bytes - before >= 100000, 8000);
    ok("on: " + site.split(":")[0] + " pages go through the proxy");
  }

  await click("#place");
  await until("two places", () => p.run(`document.querySelectorAll("#places button").length === 2`));
  await p.shot("places");
  let far = (await ctl()).far;
  await click("#places li:nth-child(2) button"); await sleep(500); await connected();
  assert.equal(await B.visit(HTTPS_SITE + "/?there"), 100000);
  await until("far", async () => (await ctl()).far > far, 8000); ok("another location: pages leave from there");
  await click("#place"); await click("#places li:nth-child(1) button"); await sleep(500); await connected();
  await sleep(1500); far = (await ctl()).far;
  assert.equal(await B.visit(HTTP_SITE + "/?here"), 100000);
  await sleep(1500);
  assert.equal((await ctl()).far, far); ok("back again: pages leave from here");

  await click("#lang"); await until("persian", () => p.run(`document.documentElement.dir === "rtl"`)); await p.shot("connected-fa"); await click("#lang");

  await ctl("/stop");
  await assert.rejects(B.visit(HTTP_SITE + "/?down", 8000)); ok("proxy gone: nothing goes around it");
  await ctl("/start");
  await until("works again", async () => (await B.visit(HTTP_SITE + "/?up", 8000)) === 100000); ok("proxy back: pages open again");

  await B.reopen();
  await until("still on", async () => (await state()) === "on");
  assert.equal(await B.visit(HTTP_SITE + "/?later"), 100000); ok("popup closed and opened again: still connected");

  await ctl("/end");
  await B.reopen(); // opening it reads the plan again
  await until("ended", async () => (await state()) === "off" && /paused/.test(await text("err")));
  await p.shot("ended"); ok("ended plan: switched off, with the reason");
  before = (await ctl()).bytes;
  assert.equal(await B.visit(HTTP_SITE + "/?after"), 100000); await same(before); ok("and the browser is direct again");
  await ctl("/back");

  await B.reopen();
  await click("#power"); await connected(); ok("renewed: connects again");
  await click("#power"); await until("off", async () => (await state()) === "off");
  await sleep(500);
  before = (await ctl()).bytes; await B.visit(HTTP_SITE + "/?off"); await sleep(500);
  await same(before); ok("switched off: direct again");
  await click("#remove"); await click("#remove");
  await until("removed", () => visible("setup")); ok("the link is removed");
  assert.deepEqual(B.errors(), []); ok("no script errors");
} finally { await B.close(); }
