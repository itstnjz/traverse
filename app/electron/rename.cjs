// The app's own files were called Traverse until 2.19. The first start after the update gives them the new name.
module.exports = ({ app, fs, path, spawn }) => {
  const mac = process.platform === "darwin", win = process.platform === "win32", bundle = mac ? path.resolve(process.execPath, "../../..") : "", LS = "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister", ours = (p) => { try { return fs.readFileSync(path.join(p, "Contents/Info.plist"), "utf8").includes("<string>ac.accountor.traverse</string>"); } catch { return false; } };
  return {
    /** Traverse.app becomes AcclineVPN.app, also where it is kept in the Dock. True when the app has to close for it. */
    move() {
      if (!mac || !app.isPackaged || path.basename(bundle) !== "Traverse.app" || bundle.includes("/AppTranslocation/") || bundle.startsWith("/Volumes/")) return false;
      const to = path.join(path.dirname(bundle), "AcclineVPN.app"); if (fs.existsSync(to)) return false; try { fs.accessSync(path.dirname(bundle), fs.constants.W_OK); } catch { return false; }
      const login = app.getLoginItemSettings().openAtLogin; if (login) app.setLoginItemSettings({ openAtLogin: false });
      const sh = `while kill -0 "$1" 2>/dev/null; do sleep 0.1; done; mv "$2" "$3" || { /usr/bin/open "$2" --args --as-is; exit; }; touch "$3"; "${LS}" -u "$2" 2>/dev/null; "${LS}" -f "$3"
T=$(mktemp); if /usr/bin/defaults export com.apple.dock "$T" && /usr/bin/plutil -convert xml1 "$T" && grep -q "/Traverse.app/" "$T"; then /usr/bin/perl -0pi -e 's{<key>book</key>\\s*<data>[^<]*</data>\\s*(?=(?:(?!</dict>).)*?/Traverse\\.app/)}{}gs; s{/Traverse\\.app/}{/AcclineVPN.app/}g; s{<string>Traverse</string>}{<string>AcclineVPN</string>}g' "$T"; /usr/bin/plutil -lint -s "$T" && /usr/bin/defaults import com.apple.dock "$T" && /usr/bin/killall Dock; fi; rm -f "$T"
/usr/bin/open "$3" --args ${login ? "--login " : ""}${process.argv.includes("--hidden") ? "--hidden" : ""}`;
      spawn("/bin/sh", ["-c", sh, "sh", String(process.pid), bundle, to], { detached: true, stdio: "ignore" }).unref(); return true;
    },
    /** What the old name left behind: a second copy on a Mac, and on Windows the program that starts with the computer. */
    tidy() {
      if (!app.isPackaged) return;
      if (mac) {
        if (process.argv.includes("--login")) app.setLoginItemSettings({ openAtLogin: true });
        const old = path.join(path.dirname(bundle), "Traverse.app"); if (path.basename(bundle) === "AcclineVPN.app" && ours(old)) try { fs.renameSync(old, path.join(app.getPath("home"), ".Trash", "Traverse " + Date.now() + ".app")); } catch {}
      }
      if (win) {
        const R = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", { execFile } = require("node:child_process");
        execFile("reg", ["query", R], { windowsHide: true }, (e, out) => { const l = String(out || "").split(/\r?\n/).find((x) => x.toLowerCase().includes(path.join(path.dirname(process.execPath), "Traverse.exe").toLowerCase())); if (!l) return; const n = l.trim().split(/\s{2,}REG_/)[0]; execFile("reg", ["delete", R, "/v", n, "/f"], { windowsHide: true }, () => app.setLoginItemSettings({ openAtLogin: true, args: ["--hidden"] })); });
      }
    },
  };
};
