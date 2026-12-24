// The small window at the tray icon. It only shows what the app tells it, and passes taps back.
module.exports = ({ BrowserWindow, screen, path, act }) => {
  const W = 386, H = 318; let w = null, last = null, hidden = 0;
  const hide = () => { if (w?.isVisible()) { w.hide(); hidden = Date.now(); } };
  const make = () => {
    w = new BrowserWindow({ width: W, height: H, show: false, frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, title: "Traverse", webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false } });
    w.setAlwaysOnTop(true, "pop-up-menu"); if (process.platform === "darwin") w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    w.webContents.setWindowOpenHandler(() => ({ action: "deny" })); w.webContents.on("will-navigate", (e) => e.preventDefault());
    w.on("blur", hide); w.on("closed", () => (w = null)); w.loadFile(path.join(__dirname, "../www/tray.html"));
  };
  /** Next to the icon, inside the screen, whichever edge the taskbar is on. */
  const place = (b) => {
    if (!b || !b.width) { const p = screen.getCursorScreenPoint(); b = { x: p.x, y: p.y, width: 1, height: 1 }; }
    const a = screen.getDisplayNearestPoint({ x: Math.round(b.x), y: Math.round(b.y) }).workArea, mid = b.y + b.height / 2, clamp = (v, lo, hi) => Math.round(Math.max(lo, Math.min(hi, v)));
    return { x: clamp(b.x + b.width / 2 - W / 2, a.x, a.x + a.width - W), y: clamp(mid > a.y + a.height / 2 ? b.y - H : b.y + b.height, a.y, a.y + a.height - H), width: W, height: H };
  };
  return {
    toggle(b) { if (w?.isVisible()) return hide(); if (Date.now() - hidden < 250) return; if (!w) make(); w.setBounds(place(b)); const go = () => { w?.show(); w?.focus(); }; w.webContents.isLoading() ? w.webContents.once("did-finish-load", () => setTimeout(go, 60)) : go(); },
    set(c) { last = c; w?.webContents.send("t:card", c); }, ready() { if (last) w?.webContents.send("t:card", last); },
    act(a) { if (!["toggle", "settings", "home", "quit", "hide"].includes(a)) return; if (a !== "toggle") hide(); if (a !== "hide") act(a); },
    place,
  };
};
