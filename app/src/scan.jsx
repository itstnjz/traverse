// Reads a subscription from a QR code: through the camera, from a picture, or from one that was copied.
import { h } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import jsQR from "jsqr";
import { t } from "./i18n.js";
import { I } from "./ui.jsx";
import { bridge } from "./bridge.js";
/** What a picture says. Large ones are tried at several sizes, because fine patterns are found better when they are smaller. */
export function readQR(src, w, h) {
  const c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true });
  for (const max of [720, 1400, 380]) { const k = Math.min(1, max / Math.max(w, h)); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(src, 0, 0, c.width, c.height); const r = jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: "attemptBoth" }); if (r?.data) return r.data; if (k === 1 && max !== 380) break; }
  return "";
}
const picture = (u) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = u; });

export function Scanner({ found, close }) {
  const video = useRef(), file = useRef(), [st, setSt] = useState("wait"), [say, setSay] = useState("");
  const give = (s) => { if (!s) return false; navigator.vibrate?.(30); found(s.trim()); return true; };
  useEffect(() => {
    let stream, raf = 0, dead = false, last = 0;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia || (bridge.camera && !(await bridge.camera()))) throw 0;
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } } }); if (dead) return stream.getTracks().forEach((x) => x.stop());
        const v = video.current; v.srcObject = stream; await v.play(); setSt("on");
        const c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true });
        const look = (n) => { if (dead) return; raf = requestAnimationFrame(look); if (n - last < 140 || !v.videoWidth) return; last = n; const s = Math.min(v.videoWidth, v.videoHeight) * 0.86, k = Math.min(1, 560 / s); c.width = c.height = Math.round(s * k); x.drawImage(v, (v.videoWidth - s) / 2, (v.videoHeight - s) / 2, s, s, 0, 0, c.width, c.height); const r = jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: "dontInvert" }); if (r?.data && give(r.data)) { dead = true; cancelAnimationFrame(raf); } };
        raf = requestAnimationFrame(look);
      } catch { if (!dead) setSt("none"); }
    })();
    const k = (e) => e.key === "Escape" && close(); addEventListener("keydown", k);
    return () => { dead = true; cancelAnimationFrame(raf); removeEventListener("keydown", k); stream?.getTracks().forEach((x) => x.stop()); };
  }, []);
  const read = async (u) => { try { const i = await picture(u); if (!give(readQR(i, i.naturalWidth, i.naturalHeight))) setSay(t("No QR code was found in this picture.")); } catch { setSay(t("No QR code was found in this picture.")); } };
  const pick = async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; setSay(""); const r = new FileReader(); r.onload = () => read(r.result); r.readAsDataURL(f); };
  const paste = async () => { setSay(""); const u = await bridge.clipImage().catch(() => ""); u ? read(u) : setSay(t("There is no picture in the clipboard. Take a screenshot of the QR code first.")); };
  return <div class={"scan " + st} role="dialog" aria-label={t("Scan QR code")}><video ref={video} playsInline muted /><div class="hole"><i /><i /><i /><i />{st === "on" && <u />}{st === "none" && <span><I n="camera" />{t("The camera can't be used. Choose a picture instead.")}</span>}</div>
    <p class="hinttext">{say || t("Hold the QR code of your subscription in the frame")}</p>
    <div class="scanbar"><button onClick={() => file.current.click()}><I n="image" />{t("Choose a picture")}</button>{bridge.clipImage && <button onClick={paste}><I n="copy" />{t("Paste a picture")}</button>}</div>
    <button class="ib" aria-label={t("Close")} onClick={close}><I n="x" /></button><input ref={file} type="file" accept="image/*" hidden onChange={pick} /></div>;
}
