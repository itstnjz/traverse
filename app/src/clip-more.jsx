// What the iPhone itself cannot run inside this page. Apple keeps every VPN protocol except its own for apps from the App
// Store, so these open in one: the steps, the right apps, and the plan with only that protocol in it.
import { h, Fragment } from "preact";
import { useState } from "preact/hooks";
import { t, lang, city, country } from "./i18n.js";
import { I, Seg, Sheet } from "./ui.jsx";
import { Steps } from "./clip-install.jsx";
import { DNS } from "./engine.js";
import { bridge } from "./bridge.js";

const enc = encodeURIComponent;
export const STORE = {
  Streisand: { id: 6450534064, add: (u, n) => `streisand://import/${u}#${enc(n)}` }, Happ: { id: 6504287215, add: (u) => `happ://add/${u}` }, V2Box: { id: 6446814690, add: (u, n) => `v2box://install-sub?url=${enc(u)}&name=${enc(n)}` },
  Hiddify: { id: 6596777532, add: (u, n) => `hiddify://import/${u}#${enc(n)}` }, Karing: { id: 6472431552, add: (u, n) => `karing://install-config?url=${enc(u)}&name=${enc(n)}` },
  WireGuard: { id: 1441195209 }, AmneziaWG: { id: 6478942365 }, "OpenVPN Connect": { id: 590379981 },
};
/** In the order they are offered. `of` are the panel's names for the connections that count as this protocol. */
export const ELSEWHERE = [
  { k: "REALITY", of: ["reality"], d: "Fast, looks like a normal website", in: ["Streisand", "Happ", "V2Box", "Hiddify", "Karing"] },
  { k: "Hysteria2", of: ["hysteria2"], d: "For weak or mobile internet", in: ["Happ", "Hiddify", "Karing", "Streisand"] },
  { k: "XHTTP", of: ["reality-xhttp", "reality-enc"], d: "For networks that cut long connections", in: ["Happ", "Streisand", "V2Box"] },
  { k: "gRPC", of: ["reality-grpc"], d: "Many short streams in one connection", in: ["Streisand", "Happ", "V2Box", "Hiddify", "Karing"] },
  { k: "VLESS", of: ["vless-ws", "vless-hu", "vless-xhttp"], d: "Through a CDN. Hard to block", in: ["Streisand", "Happ", "V2Box", "Hiddify"] },
  { k: "Trojan", of: ["trojan-ws", "trojan-reality"], d: "Looks like a normal website", in: ["Streisand", "Happ", "V2Box"] },
  { k: "VMess", of: ["vmess-ws", "vmess-tcp"], d: "Works in almost every app", in: ["Streisand", "V2Box", "Happ", "Hiddify", "Karing"] },
  { k: "TUIC", of: ["tuic"], d: "Fast over UDP, good on mobile internet", in: ["Karing", "Hiddify"] },
  { k: "AnyTLS", of: ["anytls"], d: "Hides the shape of encrypted traffic", in: ["Karing"] },
  { k: "Mieru", of: ["mieru"], d: "Has no recognisable pattern", in: ["Karing"] },
  { k: "Shadowsocks", of: ["ss-reality", "ss2022", "ss"], d: "Light and simple", in: ["Happ", "Streisand", "V2Box", "Karing"] },
  { k: "WireGuard", file: "WireGuard", d: "Fast and light, but easy to recognise", in: ["WireGuard", "AmneziaWG"] },
  { k: "OpenVPN", file: "OpenVPN", d: "Opens in the OpenVPN app", in: ["OpenVPN Connect"] },
  { k: "SOCKS5", file: "SOCKS5", d: "Only for Telegram and apps with a proxy setting. Not encrypted", in: [] },
];
export const elsewhere = (m) => (m ? ELSEWHERE.filter((p) => (p.of ? m.kinds.some((k) => p.of.includes(k)) : m.vpn.some((x) => x.kind.startsWith(p.file)))) : []);

const spot = (x) => <span class="row1"><img class="fl" src={`flags/${x.cc}.svg`} alt="" /><span class="grow">{x.city ? city(x.city) : country(x.cc)}</span></span>;
/** Hands a file to the iPhone's share sheet, where the app that reads it is one tap away. Without it, Safari downloads the file. */
async function share(file, toast) {
  const url = bridge.clip.link + "/" + file;
  try {
    const r = await fetch(url, { cache: "no-store" }); if (!r.ok) throw 0;
    const n = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") || "")?.[1] || file, f = new File([await r.blob()], n, { type: "application/octet-stream" });
    if (!navigator.canShare?.({ files: [f] })) throw 0; await navigator.share({ files: [f] });
  } catch (e) { if (e?.name !== "AbortError") location.href = url; }
}
const Copy = ({ a, v, toast }) => <div class="cfg"><span class="grow"><span class="mute small">{a}</span><br /><b class="ltr">{v}</b></span><button class="mini" onClick={async () => { try { await navigator.clipboard.writeText(v); toast(t("Copied")); } catch { toast(v); } }}>{t("Copy")}</button></div>;

export function MoreSheet({ p, m, close, toast }) {
  const [awg, setAwg] = useState(false); if (!p || !m) return <Sheet open={false} close={close} title="" />;
  const get = (n) => <button key={n} class="btn soft" onClick={() => { location.href = "https://apps.apple.com/app/id" + STORE[n].id; }}><I n="get" />{n}</button>;
  const link = m.sub + "?p=" + p.of?.join(","), files = m.vpn.filter((x) => p.file && x.kind.startsWith(p.file)), last = [t("Connect there"), t("An iPhone uses one VPN at a time, so AcclineVPN switches off by itself. To come back, press the power button here.")];
  return <Sheet open close={close} title={p.k} c="tall"><p class="mute">{t(p.d)}. {p.in.length > 0 && t("Apple lets a page like this one use IKEv2 only, so {0} runs in an app from the App Store.", p.k)}</p>
    {p.of ? <Steps list={[[t("Get one of these apps"), t("The first one is the easiest."), <div class="apps2">{p.in.map(get)}</div>],
      [t("Add your plan to it"), t("Come back here and tap the app you have."), <div class="apps2">{p.in.map((n) => <button key={n} class="btn soft" onClick={() => { location.href = STORE[n].add(link, `${m.server} ${p.k}`); }}>{n}</button>)}</div>], last]} />
    : p.k === "SOCKS5" ? <>{files.map((x) => <div class="card list" key={x.addr + x.port}><div class="cfg">{spot(x)}<button class="mini" onClick={() => { location.href = x.link; }}>{t("Open in Telegram")}</button></div><Copy a={t("Server")} v={x.addr} toast={toast} /><Copy a={t("Port")} v={String(x.port)} toast={toast} /><Copy a={t("User name")} v={x.login} toast={toast} /><Copy a={t("Password")} v={x.pass} toast={toast} /></div>)}</>
    : <><Steps list={[[t(p.in.length > 1 ? "Get one of these apps" : "Get the app"), p.k === "WireGuard" ? t("AmneziaWG hides WireGuard's handshake, so it gets through more networks.") : "", <div class="apps2">{p.in.map(get)}</div>],
        [t("Send it a location"), t("Tap a location, then choose the app in the list."), <>{p.k === "WireGuard" && <Seg label="WireGuard" list={[[false, "WireGuard"], [true, "AmneziaWG"]]} on={awg} set={setAwg} />}
          <div class="card list">{files.map((x) => { const f = p.k !== "WireGuard" ? x.files[0] : x.files.find((y) => (y.label === "AmneziaWG") === awg); return <button class="row" key={f.file} onClick={() => share(f.file, toast)}>{spot(x)}{p.k === "OpenVPN" && <span class="mute small ltr">{x.kind.split(" ")[1]}</span>}<I n="next" c={"chev" + (lang === "fa" ? " flip" : "")} /></button>; })}</div></>], last]} />
      {p.k === "OpenVPN" && <div class="card list"><Copy a={t("User name")} v={m.login} toast={toast} /><Copy a={t("Password")} v={m.pass} toast={toast} /></div>}</>}</Sheet>;
}

const v4 = /^(\d{1,3}\.){3}\d{1,3}$/;
/** The settings that the server carries out for this iPhone. */
export const forServer = (o) => ({ dns: o.ads ? DNS.adguard.ip : o.dns === "custom" ? (v4.test((o.dnsCustom || "").trim()) ? o.dnsCustom.trim() : "") : o.dns === "cloudflare" ? "" : DNS[o.dns]?.ip || "", noquic: !!o.quic, turbo: !!o.turbo });
