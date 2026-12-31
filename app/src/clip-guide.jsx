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
  const copyReport = async () => { try { await navigator.clipboard.writeText(bridge.clip.report()); setDone(true); } catch { /* nothing to copy with */ } };
  const title = { renew: t("Update AcclineVPN once"), tick: t("The VPN didn't start"), still: t("It is still connected"), short: t("Connect with a shortcut"), profile: t("Update the VPN settings"), bell: t("Know when the VPN stops"), home: t("Notifications need one more step") }[kind] || "";
  return <Sheet open={!!kind} close={close} title={title}>{kind === "short" ? <><p class="mute">{t("With this, the power button also works after you used another VPN. You set it up once.")}</p>
    <Steps list={[[t("Make a new shortcut"), t("Tap Open Shortcuts below.")], [t("Add the VPN action"), t("Search for Set VPN and add it. It has to say Connect to, followed by {0}.", bridge.clip.server), <Mock a={"Connect to " + bridge.clip.server} />], [t("Name it AcclineVPN"), t("Use exactly this name, in English letters, so the button can find it.")], [t("Come back here"), t("Tap the last button below. The first time, your iPhone asks whether the shortcut may run: choose Always Allow.")]]} />
    <button class="btn soft" onClick={() => bridge.clip.makeShortcut()}>{t("Open Shortcuts")}</button><button class="btn" style="margin-top:10px" onClick={() => { set(!bridge.clip.shortcut()); close(); }}>{t(bridge.clip.shortcut() ? "Go back to the normal button" : "I made it, use it")}</button></>
  : kind === "profile" ? <><p class="mute">{t("Your location and settings stay as they are.")}</p><Steps list={[[t("Tap Update below"), t("Safari opens and asks to download a profile. Tap Allow.")], [t("Open the Settings app"), t("Tap Profile Downloaded at the top, then Install.")], [t("Open AcclineVPN again"), t("Use the icon on your Home Screen and press the power button.")]]} />
    <button class="btn" onClick={() => bridge.clip.newProfile()}>{t("Update")}</button><button class="btn soft" style="margin-top:10px" onClick={async () => { try { await navigator.clipboard.writeText(bridge.clip.profileLink()); setDone(true); } catch { /* the first button is there */ } }}>{t(done ? "Copied" : "Safari didn't open? Copy the link")}</button></>
  : kind === "bell" ? <><p class="mute">{t("Get a notification when the VPN is interrupted, also while AcclineVPN is closed. Your iPhone asks for permission once.")}</p><button class="btn" style="margin-top:16px" onClick={ring}>{t("Turn on notifications")}</button><button class="btn soft" style="margin-top:10px" onClick={close}>{t("Not now")}</button></>
  : kind === "home" ? <><p class="mute">{t("Apple allows notifications from iOS 16.4 on, and on some iPhones only for an icon that you add yourself:")}</p><Steps list={[[t("Copy your link"), <bdi class="ltr" style="overflow-wrap:anywhere">{bridge.clip.here()}</bdi>], [t("Open it in Safari"), t("Paste it in the address bar.")], [t("Add it to the Home Screen"), t("Tap the Share button, then Add to Home Screen.")], [t("Turn on notifications there"), t("Open the new icon, then Settings. You can delete the old icon.")]]} />
    <button class="btn" onClick={async () => { try { await navigator.clipboard.writeText(bridge.clip.here()); setDone(true); } catch { /* the address is shown too */ } }}>{t(done ? "Copied" : "Copy your link")}</button></>
  : kind === "still" ? <><p class="mute">{t("Turn it off in the iPhone's Settings:")}</p><Steps list={[open, [t("Switch the VPN off"), t("Tap the switch at the top.")]]} /><button class="btn" onClick={close}>{t("Got it")}</button></>
  : kind === "renew" ? <><p class="mute">{t("After this, you change the location right here and never need Settings for it.")}</p><Steps list={[[t("Copy your link"), <bdi class="ltr" style="overflow-wrap:anywhere">{bridge.clip.link}/home/</bdi>], [t("Open it in Safari"), t("Paste it in the address bar.")], [t("Add AcclineVPN again"), t("Follow the steps there. The new icon replaces this one.")]]} /><button class="btn" onClick={copy}>{t(done ? "Copied" : "Copy your link")}</button></>
  : <><p class="mute">{t("Another VPN is selected on this iPhone, or was used last. Apple lets only the person, or its own Shortcuts app, choose between them.")}</p>
    <button class="btn" style="margin-top:14px" onClick={() => set("short")}>{t("Fix it for good, takes a minute")}</button>
    <p class="mute" style="margin:18px 0 0">{t("Or just for this time:")}</p>
    <Steps list={[open, [t("Tick AcclineVPN's VPN"), t("Tap its name so the tick moves to it."), <Mock a={bridge.clip.server} on />], [t("Switch on Connect On Demand"), t("Tap the i next to the name. Without it, the button here cannot start the VPN.")], [t("Come back here"), t("Press the power button again.")]]} />
    <button class="btn soft" onClick={() => { close(); bridge.clip.bySafari(); }}>{t("Start it through Safari")}</button><button class="btn soft" style="margin-top:10px" onClick={copyReport}>{t(done ? "Copied" : "Copy a report for support")}</button></>}</Sheet>;
}
