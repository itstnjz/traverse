// Help for the Home Screen app: what only the iPhone's own Settings can do.
import { h, Fragment } from "preact";
import { t, lang, country, placeName } from "./i18n.js";
import { Sheet } from "./ui.jsx";
import { Steps, Mock } from "./clip-install.jsx";
import { bridge } from "./bridge.js";
const flagOf = (c) => (/^[A-Z]{2}$/.test(c) ? String.fromCodePoint(...[...c].map((x) => 127397 + x.charCodeAt())) : "");
/** kind: "move" to another location, "tick" when the VPN did not start, "still" when it did not stop, "short" for the shortcut. */
export function GuideSheet({ kind, close, to, from, set }) {
  const [c, n] = (to || "").split("|")[0].split("/"), name = `${bridge.clip.server} ${flagOf(c)} ${n || ""}`.trim(), open = [t("Open the Settings app"), t("Then open VPN. On some iPhones it is under General.")];
  const title = { move: t("Switch to {0}", placeName(to || "auto")), tick: t("The VPN didn't start"), still: t("It is still connected"), short: t("Connect with a shortcut") }[kind] || "";
  return <Sheet open={!!kind} close={close} title={title}>{kind === "short" ? <><p class="mute">{t("Apple's Shortcuts app can switch the VPN too. You set this up once.")}</p>
    <Steps list={[[t("Make a new shortcut"), t("Open Shortcuts and tap +.")], [t("Add the VPN action"), t("Search for Set VPN and add it. Choose Toggle, then pick a location."), <Mock a="Toggle VPN" />], [t("Name it Traverse"), t("Use exactly this name, in English letters, so the button can find it.")]]} />
    <button class="btn" onClick={() => { set(!bridge.clip.shortcut()); close(); }}>{t(bridge.clip.shortcut() ? "Go back to the normal button" : "Use my shortcut")}</button><button class="btn soft" style="margin-top:10px" onClick={() => bridge.clip.makeShortcut()}>{t("Open Shortcuts")}</button></>
  : kind === "still" ? <><p class="mute">{t("Turn it off in the iPhone's Settings:")}</p><Steps list={[open, [t("Switch the VPN off"), t("Tap the switch at the top.")]]} /><button class="btn" onClick={close}>{t("Got it")}</button></>
  : <><p class="mute">{kind === "move" ? (from ? t("The iPhone keeps the choice of location in its own Settings. You are on {0} now.", placeName(from)) : t("The iPhone keeps the choice of location in its own Settings.")) : t("Usually no location is ticked yet. This is needed once.")}</p>
    <Steps list={[open, [t("Tick the location"), t("Tap its name so the tick moves to it."), <Mock a={name || bridge.clip.server} on />], [t("Come back here"), t(kind === "move" ? "Traverse connects by itself." : "Press the power button again.")]]} /><button class="btn" onClick={close}>{t("Got it")}</button>{kind === "tick" && <button class="btn soft" style="margin-top:10px" onClick={() => set("short")}>{t("Use a shortcut instead")}</button>}</>}</Sheet>;
}
