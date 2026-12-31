import { h, Fragment } from "preact";
import { t, N, bytes, rate, lang, loc, cap, ago, useLoad } from "./base.js";
import { I, Flag, Ava, Btn } from "./ui.jsx";
import { UseSum } from "./uses.jsx";

/* The network drawn in isometric: masts for the internet, towers for the locations, a field of phones for the
   people online and boxes for their connections. All of it is our own geometry, coloured by the theme. */
const C = 0.866, iso = (x, y, z = 0) => `${(330 + (x - y) * C).toFixed(1)},${(150 + (x + y) * 0.5 - z).toFixed(1)}`;
const face = (c, pts) => <polygon class={c} points={pts.map((p) => iso(...p)).join(" ")} />;
function Box({ x, y, w, d, h: hh, z = 0, lines = 0, ribs = 0 }) {
  return <g>
    {face("f-l", [[x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + hh], [x, y + d, z + hh]])}
    {face("f-r", [[x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + hh], [x + w, y, z + hh]])}
    {face("f-t", [[x, y, z + hh], [x + w, y, z + hh], [x + w, y + d, z + hh], [x, y + d, z + hh]])}
    {Array.from({ length: lines }, (_, i) => { const k = z + ((i + 1) * hh) / (lines + 1); return <path class="seam" d={`M${iso(x, y + d, k)} L${iso(x + w, y + d, k)} L${iso(x + w, y, k)}`} />; })}
    {Array.from({ length: ribs }, (_, i) => { const k = x + ((i + 1) * w) / (ribs + 1); return <path class="seam" d={`M${iso(k, y + d, z)} L${iso(k, y + d, z + hh)} L${iso(k, y, z + hh)}`} />; })}
  </g>;
}
const Mast = ({ x, y, hh }) => { const at = (dx, dy, z) => iso(x + dx, y + dy, z), w = 15, q = 4; return <g class="mast">
  <path d={`M${at(-w, -w, 0)}L${at(-q, -q, hh)}L${at(q, -q, hh)}L${at(w, -w, 0)}M${at(-w, w, 0)}L${at(-q, q, hh)}L${at(q, q, hh)}L${at(w, w, 0)}`} />
  <path d={[0.18, 0.4, 0.62, 0.84].map((k) => { const a = w - (w - q) * k, b = w - (w - q) * (k + 0.16); return `M${at(-a, a, hh * k)}L${at(a, a, hh * k)}L${at(a, -a, hh * k)}M${at(-a, a, hh * k)}L${at(b, b, hh * (k + 0.16))}L${at(a, -a, hh * k)}`; }).join("")} />
  <path d={`M${at(-18, 0, hh - 8)}L${at(18, 0, hh - 8)}M${at(-13, 0, hh + 4)}L${at(13, 0, hh + 4)}M${at(0, 0, hh)}L${at(0, 0, hh + 16)}`} /></g>; };
const Shadow = ({ x, y, w, d }) => face("shade", [[x + 8, y + 8, 0], [x + w + 26, y + 8, 0], [x + w + 26, y + d + 20, 0], [x + 8, y + d + 20, 0]]);
const line = (...p) => "M" + p.map((q) => iso(...q)).join(" L");
const flow = `M${iso(70, 190)} C ${iso(130, 190)} ${iso(130, 150)} ${iso(175, 135)} S ${iso(215, 60)} ${iso(240, 50)}`;
const Art = () => <svg viewBox="60 -5 540 465" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
  <path class="wire" d={line([40, -10], [180, -10], [240, 30])} /><path class="wire" d={line([150, 170], [230, 190], [230, 160])} />
  <Mast x={-5} y={5} hh={112} /><Mast x={38} y={-30} hh={126} /><Mast x={48} y={38} hh={104} /><Mast x={92} y={2} hh={118} />
  <Shadow x={212} y={-6} w={52} d={52} /><Box x={212} y={-6} w={52} d={52} h={150} lines={13} ribs={2} /><Box x={220} y={2} w={36} d={36} z={150} h={9} />
  <Shadow x={262} y={56} w={50} d={50} /><Box x={262} y={56} w={50} d={50} h={122} lines={10} ribs={2} /><Box x={270} y={64} w={34} d={34} z={122} h={9} />
  {[0, 1, 2].map((r) => [0, 1, 2, 3, 4].map((c) => <g>{face("panel", [[-40 + c * 25, 130 + r * 50, 8], [-19 + c * 25, 130 + r * 50, 8], [-19 + c * 25, 165 + r * 50, 24], [-40 + c * 25, 165 + r * 50, 24]])}<path class="leg-" d={line([-30 + c * 25, 148 + r * 50, 0], [-30 + c * 25, 148 + r * 50, 15])} /></g>))}
  <Shadow x={190} y={172} w={100} d={46} /><Box x={190} y={172} w={100} d={46} h={40} ribs={11} />
  <Shadow x={214} y={236} w={100} d={46} /><Box x={214} y={236} w={100} d={46} h={40} ribs={11} />
  <path class="flow" d={flow} /><path class="flow dash" d={flow} />
</svg>;

const Tag = ({ x, y, end, label, value, ok = true, onClick }) => <button type="button" class={"tagx" + (ok ? "" : " bad")} style={{ [end ? "right" : "left"]: x + "%", top: y + "%" }} onClick={onClick}><small><i />{label}</small><b><bdi>{value}</bdi></b></button>;
const Stat = ({ icon, label, value, onClick }) => <button type="button" class="card sx" onClick={onClick}><span class="ic"><I n={icon} /></span><small>{label}</small><b><bdi>{value}</bdi></b></button>;
const Grad = ({ c, icon, label, value, unit, pill, note, onClick }) => <button type="button" class={"grad " + c} onClick={onClick}><span class="row"><I n={icon} />{label}</span><b><bdi>{value}</bdi>{unit && <small>{unit}</small>}</b><span class="row foot"><em>{pill}</em>{note}</span></button>;

/* A month of use as one smooth line. */
function Trend() {
  const [d] = useLoad("/usage?range=month", 120000), v = (d || []).map((x) => x.up + x.down), max = Math.max(1, ...v), sum = v.reduce((a, b) => a + b, 0), used = v.filter(Boolean).length;
  const p = v.map((y, i) => [(i / Math.max(1, v.length - 1)) * 300, 92 - (y / max) * 80]);
  const path = p.map(([x, y], i) => { if (!i) return `M${x} ${y}`; const [a, b] = p[i - 1], m = (x - a) / 2; return `C${a + m} ${b} ${x - m} ${y} ${x} ${y}`; }).join("");
  const day = (x) => new Date(x.at * 1000).toLocaleDateString(loc(), { day: "numeric", month: "short", timeZone: "UTC" });
  return <section class="card trend"><header><h2>{t("Daily traffic")}</h2><span class="chipx">{t("30 days")}</span></header><div class="body"><small class="mute">{t("Average")}</small><div class="big"><bdi>{bytes(used ? sum / used : 0)}</bdi></div>
    <svg viewBox="0 0 300 100" preserveAspectRatio="none" aria-hidden="true">{p.length > 1 && <><path class="area" d={path + "L300 100L0 100Z"} /><path class="ln" d={path} /></>}</svg>
    {d && d.length > 1 && <div class="row ax"><span>{day(d[0])}</span><span>{day(d[d.length >> 1])}</span><span>{day(d[d.length - 1])}</span></div>}</div></section>;
}

export default function Dashboard({ s, go, openUser, Chart, states, where, LocState }) {
  const live = s.servers.reduce((a, v) => a + v.up + v.down, 0), all = Object.values(s.counts).reduce((a, b) => a + b, 0), on = s.servers.filter((v) => v.online).length;
  const down = s.servers.filter((v) => v.enabled && !v.online), conns = s.servers.reduce((a, v) => a + (v.connections || 0), 0), month = s.month.up + s.month.down, today = s.today.up + s.today.down;
  const st = states.filter(([k]) => s.counts[k]), pct = (a, b) => N(b ? Math.round((a / b) * 100) : 0) + "%";
  const alarms = [
    ...down.map((v) => ({ icon: "warn", text: t("{0} is offline", v.name), meta: [t("Location"), t("Critical")], to: "locations/" + v.id })),
    ...(s.expiring > 0 ? [{ icon: "clock", text: s.expiring === 1 ? t("1 user ends soon") : t("{0} users end soon", N(s.expiring)), meta: [t("Users"), t("In the next 3 days")], to: "users" }] : []),
    ...s.events.filter((e) => !down.some((v) => e.kind === "location" && e.text.startsWith(v.name))).map((e) => ({ icon: "bell", text: e.text, meta: [t("Event"), ago(e.at)], to: "activity" })),
  ].slice(0, 4);
  return <div class="view"><div class="col dash">
    <div class="hd"><div><h1>{s.serverName}</h1><p>{t("{0} users", N(all))} · {t("{0} of {1} locations online", N(on), N(s.servers.length))}</p></div>
      <span class={"health" + (down.length ? " bad" : "")}><i><I n={down.length ? "warn" : "check"} /></i><span><b>{down.length ? t("Needs a look") : t("All good")}</b><small>{down.length ? down.map((v) => v.name).join(", ") : t("Every location is working")}</small></span></span>
      <Btn icon="pin" onClick={() => go("locations/new")}><span>{t("Add location")}</span></Btn><Btn kind="main" icon="plus" onClick={() => go("users/new")}>{t("Add user")}</Btn></div>
    <div class="hero">
      <section class="now"><h2><I n="bolt" />{t("Right now")}</h2><small>{t("Status")}</small><p>{down.length ? (down.length === 1 ? t("{0} is offline", down[0].name) : t("{0} locations are offline", N(down.length))) : t("All locations are working")}</p>
        <div class="why"><b>{t("Today")}</b><span>{s.expiring > 0 ? (s.expiring === 1 ? t("1 user ends soon") : t("{0} users end soon", N(s.expiring))) + ". " + t("Renew before access stops.") : t("Nothing needs you right now.")}</span></div>
        <div class="two-n"><span><small>{t("Used today")}</small><b><bdi>{bytes(today)}</bdi></b></span><span><small>{t("Speed")}</small><b><bdi>{rate(live)}</bdi></b></span></div>
        <button type="button" class="btn main" onClick={() => go("users")}><I n="users" />{t("View users")}</button></section>
      <section class="scene"><div class="stage"><Art />
        <Tag x={2} y={9} label={t("Internet speed")} value={rate(live)} onClick={() => go("statistics")} />
        <Tag x={2} end y={4} label={t("Locations online")} value={N(on) + " / " + N(s.servers.length)} ok={!down.length} onClick={() => go("locations")} />
        <Tag x={2} y={84} label={t("Users online")} value={N(s.online)} onClick={() => go("users")} />
        <Tag x={6} end y={84} label={t("Connections")} value={N(conns)} onClick={() => go("connections")} />
        </div><div class="places">{s.servers.map((v) => <button type="button" key={v.id} class={v.online || !v.enabled ? "" : "bad"} onClick={() => go("locations/" + v.id)}><Flag c={v.country} /><span>{v.name}</span><bdi>{v.online ? rate(v.up + v.down) : <LocState v={v} />}</bdi></button>)}</div></section>
      <div class="sxs"><Stat icon="data" label={t("Used in 30 days")} value={bytes(month)} onClick={() => go("statistics")} /><Stat icon="users" label={t("Active users")} value={N(s.counts.active || 0)} onClick={() => go("users")} /><Stat icon="clock" label={t("Expire in 3 days")} value={N(s.expiring)} onClick={() => go("users")} /></div>
      <div class="right"><Grad c="g1" icon="data" label={t("Used today")} value={bytes(today)} pill={pct(s.today.down, today)} note={t("Download")} onClick={() => go("statistics")} /><Grad c="g2" icon="users" label={t("Users online")} value={N(s.online)} pill={pct(s.online, all)} note={t("of all users")} onClick={() => go("users")} /><Trend /></div>
    </div>
    <div class="lower">
      <section class="card traffic"><div class="body"><Chart /></div></section>
      <section class="card sum"><header><h2>{t("Summary")}</h2></header><div class="body">
        <div class="row ends"><span><b>{N(all)}</b><small>{t("Users")}</small></span><ul>{st.slice(0, 2).map(([k, c]) => <li><i style={{ background: c }} />{cap(t(k))}<b>{N(s.counts[k])}</b></li>)}</ul></div>
        <div class="total"><b><bdi>{bytes(today)}</bdi></b><small>{t("Used today")}</small></div>
        <div class="row ends small"><span><bdi>{bytes(s.today.down)}</bdi> · {pct(s.today.down, today)}<br /><span class="key" style="--c:var(--s1)">{t("Download")}</span></span><span style="text-align:end"><bdi>{bytes(s.today.up)}</bdi> · {pct(s.today.up, today)}<br /><span class="key" style="--c:var(--s2)">{t("Upload")}</span></span></div>
        <div class="split"><i style={{ background: "var(--s1)", flex: s.today.down || 1 }} /><i style={{ background: "var(--s2)", flex: s.today.up }} /></div></div></section>
      <section class="card alarm"><header><h2>{t("Needs attention")}</h2><Btn kind="quiet" onClick={() => go("activity")}>{t("See all")}</Btn></header><div class="body">{alarms.map((a) => <button type="button" onClick={() => go(a.to)}><span class="ic"><I n={a.icon} /></span><span class="grow"><b class="one"><bdi>{a.text}</bdi></b><small>{a.meta.join("  |  ")}</small></span></button>)}{!alarms.length && <p class="mute">{t("Nothing needs you right now.")}</p>}</div></section>
    </div>
    <div class="lower more">
      <section class="card"><header><h2>{t("Locations")}</h2><Btn kind="quiet" onClick={() => go("locations")}>{t("See all")}</Btn></header><div class="body tight"><ul class="list">{s.servers.map((v) => <li><button type="button" class="locrow" onClick={() => go("locations/" + v.id)}><Flag c={v.country} l /><span class="grow"><b class="one">{v.name}</b><span class="mute small one">{where(v)}</span></span><LocState v={v} /></button></li>)}</ul></div></section>
      {s.top.length > 0 && <section class="card"><header><h2>{t("Top users")}</h2></header><div class="body tight"><ul class="list">{s.top.map((u) => <li><button type="button" onClick={() => openUser(u.id)}><Ava name={u.name} /><span class="grow one"><bdi>{u.name}</bdi></span><b>{bytes(u.bytes)}</b></button></li>)}</ul></div></section>}
      <UseSum apps={s.apps} />
    </div>
  </div></div>;
}
