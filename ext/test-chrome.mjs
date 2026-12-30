import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { createRequire } from "node:module";
const { chromium } = createRequire(path.resolve(import.meta.dirname, "../app/package.json"))("playwright-core");
export default async function chrome(dir, shots) {
  fs.mkdirSync(shots, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "extc-")), errors = [];
  const c = await chromium.launchPersistentContext(profile, { executablePath: process.env.CHROME || "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome", headless: true, viewport: { width: 340, height: 600 }, colorScheme: "light",
    args: ["--no-sandbox", "--ignore-certificate-errors", "--disable-extensions-except=" + dir, "--load-extension=" + dir] });
  const sw = c.serviceWorkers()[0] || (await c.waitForEvent("serviceworker"));
  sw.on("console", (m) => console.log("background:", m.text()));
  const url = `chrome-extension://${sw.url().split("/")[2]}/popup.html`;
  let page;
  const open = async () => { page = await c.newPage(); page.on("pageerror", (e) => errors.push(String(e))); page.on("console", (m) => m.type() === "error" && errors.push(m.text())); await page.goto(url); };
  await open();
  return {
    popup: { run: (code) => page.evaluate(code), shot: (n) => page.screenshot({ path: `${shots}/chrome-${n}.png`, fullPage: true }) },
    async visit(to, ms = 15000) {
      const p = await c.newPage();
      try { const r = await p.goto(to, { timeout: ms }); if (r.status() !== 200) throw Error("status " + r.status()); return (await r.body()).length; } finally { await p.close(); }
    },
    reopen: async () => { await page.close(); await open(); },
    errors: () => errors, close: () => c.close(),
  };
}
