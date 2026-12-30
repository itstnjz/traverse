// Fake location on computers. Computers let no program change their own location, so this opens the person's Chrome
// or Edge in a separate profile where every page is given the chosen place. The browser is steered over a private pipe,
// which no other program and no website can reach.
const { spawn } = require("node:child_process"), fs = require("node:fs"), path = require("node:path");
const E = process.env, win = [["Google\\Chrome\\Application\\chrome.exe"], ["Microsoft\\Edge\\Application\\msedge.exe"], ["BraveSoftware\\Brave-Browser\\Application\\brave.exe"]].flatMap(([p]) => [E.PROGRAMFILES, E["PROGRAMFILES(X86)"], E.LOCALAPPDATA].filter(Boolean).map((d) => path.join(d, p)));
const mac = ["Google Chrome", "Microsoft Edge", "Brave Browser", "Chromium"].flatMap((n) => ["/Applications", path.join(E.HOME || "", "Applications")].map((d) => `${d}/${n}.app/Contents/MacOS/${n}`));
const linux = ["google-chrome-stable", "google-chrome", "chromium", "chromium-browser", "microsoft-edge", "brave-browser"].flatMap((n) => ["/usr/bin/", "/snap/bin/"].map((d) => d + n));
const find = () => (E.TRAVERSE_BROWSER ? [E.TRAVERSE_BROWSER] : process.platform === "win32" ? win : process.platform === "darwin" ? mac : process.platform === "linux" ? linux : []).find((f) => fs.existsSync(f));

module.exports = (dir) => {
  let now = null; // the open browser: { child, send, place, pages }
  const place = (b, id) => {
    return b.send("Emulation.setGeolocationOverride", { latitude: b.place.lat, longitude: b.place.lon, accuracy: 20 }, id);
  };
  function open(p, proxy, url) {
    if (now) { if (now.proxy === proxy) { now.place = p; for (const id of now.pages) place(now, id); now.send("Target.createTarget", { url }); return; } now.child.kill(); now = null; }
    const exe = find(); if (!exe) throw new Error("Install Google Chrome or Microsoft Edge first.");
    const args = ["--user-data-dir=" + path.join(dir, "browser"), "--remote-debugging-pipe", "--no-first-run", "--no-default-browser-check", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp", ...(proxy ? ["--proxy-server=" + proxy] : []), ...(E.TRAVERSE_BROWSER_ARGS || "").split(" ").filter(Boolean), "about:blank"];
    const child = spawn(exe, args, { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] }), wait = new Map(), b = (now = { child, place: p, proxy, pages: new Set() }); let n = 0, buf = "";
    b.send = (method, params = {}, sessionId) => new Promise((ok) => { const id = ++n; wait.set(id, ok); child.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0", () => {}); });
    const gone = () => { if (now === b) now = null; for (const f of wait.values()) f(null); wait.clear(); };
    child.on("exit", gone); child.on("error", gone); child.stdio[3].on("error", () => {}); child.stdio[4].on("error", () => {});
    // Every new page and frame waits until the place is set, so no website sees the real one first.
    const auto = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true };
    const met = async ({ sessionId: id, targetInfo: t }) => {
      if (t.type === "page" || t.type === "iframe") { b.pages.add(id); await Promise.all([place(b, id), b.send("Target.setAutoAttach", auto, id)]); }
      await b.send("Runtime.runIfWaitingForDebugger", {}, id);
      if (!b.first && t.type === "page") { b.first = true; b.send("Page.navigate", { url }, id); }
    };
    child.stdio[4].setEncoding("utf8"); child.stdio[4].on("data", (d) => {
      buf += d; const l = buf.split("\0"); buf = l.pop();
      for (const x of l) { const m = JSON.parse(x); if (m.id) { wait.get(m.id)?.(m); wait.delete(m.id); } else if (m.method === "Target.attachedToTarget") met(m.params); else if (m.method === "Target.detachedFromTarget") b.pages.delete(m.params.sessionId); }
    });
    b.send("Browser.setPermission", { permission: { name: "geolocation" }, setting: "granted" }); // only the chosen place can be seen in this profile
    b.send("Target.setAutoAttach", auto);
  }
  return { open, close: () => { now?.child.kill(); now = null; }, found: () => !!find() };
};
