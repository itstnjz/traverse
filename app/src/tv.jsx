// Signing in on a TV: the phone scans the code, opens a small page that this TV serves in the home network, and sends the link.
import { h } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import qrcode from "qrcode-generator";
import { t } from "./i18n.js";
import { I } from "./ui.jsx";
import { bridge } from "./bridge.js";
const draw = (text) => { const q = qrcode(0, "M"); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); };
export function PhoneSign({ take, busy }) {
  const [url, setU] = useState(""), [no, setNo] = useState(false), give = useRef(); give.current = take;
  useEffect(() => { let dead = false; const go = () => bridge.phone.start().then((x) => { if (!dead) { setU(x.url); setNo(!x.url); } }).catch(() => dead || setNo(true)); go(); const off = bridge.phone.on((x) => { if (x.text) give.current(x.text); }), i = setInterval(go, 20000); return () => { dead = true; clearInterval(i); bridge.phone.stop().catch(() => {}); off?.then?.((x) => x.remove?.()); }; }, []);
  return <div class="card phonein"><div class="code" aria-hidden="true">{url ? <span dangerouslySetInnerHTML={{ __html: draw(url) }} /> : <I n="qr" />}</div><ol><li>{t("Connect your phone to the same Wi-Fi as this TV.")}</li><li>{t("Scan this code with the phone's camera.")}</li><li>{t("Paste your subscription link there and tap Send.")}</li><li class="mono">{busy ? t("Adding") : no ? t("Connect this TV to Wi-Fi first.") : url ? <bdi>{url.replace("http://", "")}</bdi> : "…"}</li></ol></div>;
}
