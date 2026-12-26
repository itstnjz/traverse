// node scripts/setup.mjs   Before electron-builder on Windows: its one-click installer opens a small banner of its own.
// Ours has a window (assets/setup/installer.nsh), so the banner is taken out. An update runs silently and shows neither.
import fs from "node:fs"; const f = "node_modules/app-builder-lib/templates/nsis/installSection.nsh", s = fs.readFileSync(f, "utf8");
if (!s.includes("SpiderBanner")) process.exit(); const i = s.indexOf("  ${IfNot} ${Silent}\n    !ifdef HEADER_ICO"), j = s.indexOf("    StrCpy $1 $hwndparent", i); if (i < 0 || j < 0) throw Error("electron-builder's installer has changed");
fs.writeFileSync(f, s.slice(0, i) + "  ${IfNot} ${Silent}\n" + s.slice(j)); console.log("banner removed");
