// Help for the Home Screen app: what only the iPhone's own Settings can do.
import { h, Fragment } from "preact";
import { useState } from "preact/hooks";
import { t } from "./i18n.js";
import { Sheet } from "./ui.jsx";
import { Steps, Mock } from "./clip-install.jsx";
import { bridge } from "./bridge.js";
/** kind: "renew" for an old profile, "tick" when the VPN did not start, "still" when it did not stop, "short" for the shortcut. */
export function GuideSheet({ kind, close, set }) {
  const open = [t("Open the Settings app"), t("Then open VPN. On some iPhones it is under General.")], [done, setDone] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(bridge.clip.link + "/home/"); setDone(true); } catch { /* the address is shown too */ } };
  const title = { renew: t("Update Traverse once"), tick: t("The VPN didn't start"), still: t("It is still connected"), short: t("Connect with a shortcut") }[kind] || "";
  return <Sheet open={!!kind} close={close} title={title}>{kind === "short" ? <><p class="mute">{t("Apple's Shortcuts app can switch the VPN too. You set this up once.")}</p>
    <Steps list={[[t("Make a new shortcut"), t("Open Shortcuts and tap +.")], [t("Add the VPN action"), t("Search for Set VPN and add it. Choose Toggle, then pick a location."), <Mock a="Toggle VPN" />], [t("Name it Traverse"), t("Use exactly this name, in English letters, so the button can find it.")]]} />
    <button class="btn" onClick={() => { set(!bridge.clip.shortcut()); close(); }}>{t(bridge.clip.shortcut() ? "Go back to the normal button" : "Use my shortcut")}</button><button class="btn soft" style="margin-top:10px" onClick={() => bridge.clip.makeShortcut()}>{t("Open Shortcuts")}</button></>
  : kind === "still" ? <><p class="mute">{t("Turn it off in the iPhone's Settings:")}</p><Steps list={[open, [t("Switch the VPN off"), t("Tap the switch at the top.")]]} /><button class="btn" onClick={close}>{t("Got it")}</button></>
  : kind === "renew" ? <><p class="mute">{t("After this, you change the location right here and never need Settings for it.")}</p><Steps list={[[t("Copy your link"), <bdi class="ltr" style="overflow-wrap:anywhere">{bridge.clip.link}/home/</bdi>], [t("Open it in Safari"), t("Paste it in the address bar.")], [t("Add Traverse again"), t("Follow the steps there. The new icon replaces this one.")]]} /><button class="btn" onClick={copy}>{t(done ? "Copied" : "Copy your link")}</button></>
  : <><p class="mute">{t("Another VPN may be ticked on this iPhone. This is needed once.")}</p>
    <Steps list={[open, [t("Tick Traverse's VPN"), t("Tap its name so the tick moves to it."), <Mock a={bridge.clip.server} on />], [t("Come back here"), t("Press the power button again.")]]} /><button class="btn" onClick={close}>{t("Got it")}</button><button class="btn soft" style="margin-top:10px" onClick={() => set("short")}>{t("Use a shortcut instead")}</button></>}</Sheet>;
}
