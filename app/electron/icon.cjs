// The icon in the colors of the chosen palette: window, taskbar, tray, Dock, and the shortcuts that Windows made.
// The app draws it once and it is kept, so the next start shows it at once.
module.exports = ({ app, nativeImage, shell, fs, path, file, win, tray }) => {
  const plain = path.join(__dirname, "../www/icon.png"); let x = null;
  try { x = JSON.parse(fs.readFileSync(file("icon.json"), "utf8")); } catch {}
  const png = (n) => Buffer.from(x.sizes[n], "base64"), valid = (y) => y && /^[a-z]{2,12}$/.test(y.k) && y.dock && [16, 24, 32, 36, 48, 64, 256].every((n) => typeof y.sizes?.[n] === "string");
  if (!valid(x)) x = null;
  /** An .ico file is a list of pictures; Windows takes PNG inside it. */
  const ico = () => { const l = [16, 24, 32, 48, 64, 256].map((n) => [n, png(n)]), h = Buffer.alloc(6 + 16 * l.length); h.writeUInt16LE(1, 2); h.writeUInt16LE(l.length, 4); let at = h.length; l.forEach(([n, b], i) => { const o = 6 + 16 * i; h[o] = h[o + 1] = n & 255; h.writeUInt16LE(1, o + 4); h.writeUInt16LE(32, o + 6); h.writeUInt32LE(b.length, o + 8); h.writeUInt32LE(at, o + 12); at += b.length; }); return Buffer.concat([h, ...l.map(([, b]) => b)]); };
  // The tray and the menu bar have the mark alone, with a dot for the state. Every palette is drawn beforehand (scripts/icons.mjs).
  const marks = require("./marks.json"), bar = { win32: [[16, 1], [20, 1.25], [24, 1.5], [32, 2], [48, 3]], darwin: [[18, 1], [36, 2]] }[process.platform] || [[48, 1]]; let state = "off"; // Linux makes it as large as its bar
  const me = {
    window: () => (x ? nativeImage.createFromBuffer(png(256)) : plain),
    tray: () => { const m = (marks[x?.k] || marks.sky)[state], i = nativeImage.createEmpty(); for (const [n, scaleFactor] of bar) i.addRepresentation({ scaleFactor, buffer: Buffer.from(m[n], "base64") }); return i; },
    state(s) { if (s === state || !marks.sky[s]) return; state = s; tray()?.setImage(me.tray()); }, dot: () => state,
    apply() {
      if (!x) return; tray()?.setImage(me.tray()); if (process.platform === "darwin") return app.dock?.setIcon(nativeImage.createFromBuffer(Buffer.from(x.dock, "base64")));
      win()?.setIcon(me.window()); if (process.platform !== "win32" || !app.isPackaged) return;
      const f = file("icon6-" + x.k + ".ico"); if (!fs.existsSync(f)) fs.writeFileSync(f, ico());
      // Shortcuts that people pinned before the app was called AcclineVPN keep their old name.
      for (const l of ["AcclineVPN.lnk", "Traverse.lnk"].flatMap((n) => [path.join(app.getPath("desktop"), n), path.join(app.getPath("appData"), "Microsoft/Windows/Start Menu/Programs", n), path.join(app.getPath("appData"), "Microsoft/Internet Explorer/Quick Launch/User Pinned/TaskBar", n)]))
        try { if (!fs.existsSync(l)) continue; const o = shell.readShortcutLink(l); if (o.icon !== f && [process.execPath, path.join(path.dirname(process.execPath), "Traverse.exe")].some((p) => o.target.toLowerCase() === p.toLowerCase())) shell.writeShortcutLink(l, "update", { ...o, target: process.execPath, icon: f, iconIndex: 0 }); } catch {}
    },
    set(y) { if (!valid(y) || (y.k === x?.k && y.dock === x.dock) || (!x && y.k === "sky")) return; x = y; fs.writeFileSync(file("icon.json"), JSON.stringify(y)); me.apply(); },
    ico, now: () => x?.k,
  };
  return me;
};
