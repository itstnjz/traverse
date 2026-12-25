// Help for the Home Screen app: what only the iPhone's own Settings can do.
import { h, Fragment } from "preact";
import { useState } from "preact/hooks";
import { t } from "./i18n.js";
import { Sheet } from "./ui.jsx";
import { Steps, Mock } from "./clip-install.jsx";
import { bridge } from "./bridge.js";
/** kind: "renew" for an old profile, "tick" when the VPN did not start, "still" when it did not stop, "short" for the shortcut. */
export function GuideSheet({ kind, close, set, ring }) {
  const open = [t("Open the Settings app"), t("Then open VPN. On some iPhones it is under General.")], [done, setDone] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(bridge.clip.link + "/home/"); setDone(true); } catch { /* the address is shown too */ } };
  const title = { renew: t("Update AcclineVPN once"), tick: t("The VPN didn't start"), still: t("It is still connected"), short: t("Connect with a shortcut"), profile: t("Update the VPN settings"), bell: t("Know when the VPN stops"), home: t("Notifications need one more step") }[kind] || "";
  return <Sheet open={!!kind} close={close} title={title}>{kind === "short" ? <><p class="mute">{t("Apple's Shortcuts app can switch the VPN too. You set this up once.")}</p>
    <Steps list={[[t("Make a new shortcut"), t("Open Shortcuts and tap +.")], [t("Add the VPN action"), t("Search for Set VPN and add it. Choose Toggle, then pick a location."), <Mock a="Toggle VPN" />], [t("Name it AcclineVPN"), t("Use exactly this name, in English letters, so the button can find it.")]]} />
    <button class="btn" onClick={() => { set(!bridge.clip.shortcut()); close(); }}>{t(bridge.clip.shortcut() ? "Go back to the normal button" : "Use my shortcut")}</button><button class="btn soft" style="margin-top:10px" onClick={() => bridge.clip.makeShortcut()}>{t("Open Shortcuts")}</button></>
  : kind === "profile" ? <><p class="mute">{t("Your location and settings stay as they are.")}</p><Steps list={[[t("Tap Update below"), t("Safari opens and asks to download a profile. Tap Allow.")], [t("Open the Settings app"), t("Tap Profile Downloaded at the top, then Install.")], [t("Open AcclineVPN again"), t("Use the icon on your Home Screen and press the power button.")]]} />
    <button class="btn" onClick={() => bridge.clip.newProfile()}>{t("Update")}</button><button class="btn soft" style="margin-top:10px" onClick={async () => { try { await navigator.clipboard.writeText(bridge.clip.profileLink()); setDone(true); } catch { /* the first button is there */ } }}>{t(done ? "Copied" : "Safari didn't open? Copy the link")}</button></>
  : kind === "bell" ? <><p class="mute">{t("Get a notification when the VPN is interrupted, also while AcclineVPN is closed. Your iPhone asks for permission once.")}</p><button class="btn" style="margin-top:16px" onClick={ring}>{t("Turn on notifications")}</button><button class="btn soft" style="margin-top:10px" onClick={close}>{t("Not now")}</button></>
  : kind === "home" ? <><p class="mute">{t("Apple allows notifications from iOS 16.4 on, and on some iPhones only for an icon that you add yourself:")}</p><Steps list={[[t("Copy your link"), <bdi class="ltr" style="overflow-wrap:anywhere">{bridge.clip.here()}</bdi>], [t("Open it in Safari"), t("Paste it in the address bar.")], [t("Add it to the Home Screen"), t("Tap the Share button, then Add to Home Screen.")], [t("Turn on notifications there"), t("Open the new icon, then Settings. You can delete the old icon.")]]} />
    <button class="btn" onClick={async () => { try { await navigator.clipboard.writeText(bridge.clip.here()); setDone(true); } catch { /* the address is shown too */ } }}>{t(done ? "Copied" : "Copy your link")}</button></>
  : kind === "still" ? <><p class="mute">{t("Turn it off in the iPhone's Settings:")}</p><Steps list={[open, [t("Switch the VPN off"), t("Tap the switch at the top.")]]} /><button class="btn" onClick={close}>{t("Got it")}</button></>
  : kind === "renew" ? <><p class="mute">{t("After this, you change the location right here and never need Settings for it.")}</p><Steps list={[[t("Copy your link"), <bdi class="ltr" style="overflow-wrap:anywhere">{bridge.clip.link}/home/</bdi>], [t("Open it in Safari"), t("Paste it in the address bar.")], [t("Add AcclineVPN again"), t("Follow the steps there. The new icon replaces this one.")]]} /><button class="btn" onClick={copy}>{t(done ? "Copied" : "Copy your link")}</button></>
  : <><p class="mute">{t("Another VPN may be ticked on this iPhone. This is needed once.")}</p>
    <Steps list={[open, [t("Tick AcclineVPN's VPN"), t("Tap its name so the tick moves to it."), <Mock a={bridge.clip.server} on />], [t("Come back here"), t("Press the power button again.")]]} /><button class="btn" onClick={close}>{t("Got it")}</button><button class="btn soft" style="margin-top:10px" onClick={() => set("short")}>{t("Use a shortcut instead")}</button></>}</Sheet>;
}
