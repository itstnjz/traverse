// The extension's background: it keeps the link and the choice, sets the browser's proxy, and answers its sign-in.
// Chrome runs it as a service worker that sleeps and wakes, Firefox as a page. All it knows is in storage.local.
const api = globalThis.browser || globalThis.chrome, FIREFOX = !!api.proxy.onRequest;
const SWITCH = "http://switch.acclinevpn.invalid/", PROBE = "https://www.gstatic.com/generate_204";
const LOCAL = ["localhost", "127.0.0.1", "[::1]", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16"];
let S = { link: "", data: null, user: "", on: false, direct: true, lang: "", error: "" }, busy = "";

const save = (p) => { Object.assign(S, p); return api.storage.local.set(p); };
const ready = api.storage.local.get(null).then((x) => { Object.assign(S, x); paint(); });

const cleanLink = (text) => (String(text).match(/https?:\/\/[^\s"'<>]+/)?.[0] || "").replace(/[?#].*$/, "").replace(/\/+$/, "").replace(/\/ext\.json$/, "");
const hostname = (u) => { try { return new URL(u).hostname; } catch { return ""; } };
const servers = () => S.data?.servers || [];
const usable = () => !!(S.data?.ready && S.data.pass && servers().length);
const chosen = () => servers().find((s) => s.user === S.user) || servers()[0];
const why = (d) => (!d?.ready ? "notready" : d.status === "limited" ? "limited" : d.status === "expired" ? "expired" : "paused");
/** Sites that are opened without the proxy: this computer, the home network, the panel itself and, if wanted, Iran. */
const skipped = () => [...new Set([...LOCAL, hostname(S.link), hostname(S.data?.link), ...(S.direct ? ["ir"] : [])].filter(Boolean))];
const isSkipped = (host) => {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!h.includes(".") && !h.includes(":")) return true; // a name on the home network
  if (/^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || h === "::1") return true;
  return skipped().some((x) => h === x || (x === "ir" && h.endsWith(".ir")));
};

async function download(link) {
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), 12000);
  try {
    const r = await fetch(link + "/ext.json", { cache: "no-store", credentials: "omit", signal: stop.signal });
    const d = r.ok ? await r.json() : null;
    if (d?.v !== 1) throw Error("bad");
    return d;
  } finally { clearTimeout(t); }
}
/** Asks the panel again, at the link given and at the permanent one. */
async function refresh() {
  let last;
  for (const link of [...new Set([S.data?.link, S.link].filter(Boolean))]) {
    try { await save({ data: await download(link) }); return true; } catch (e) { last = e; }
  }
  if (last) console.log("AcclineVPN:", String(last));
  return false;
}

// ---- the browser's proxy ----
const value = () => ({ mode: "fixed_servers", rules: { singleProxy: { scheme: "https", host: S.data.host, port: S.data.port }, bypassList: ["<local>", ...skipped().map((h) => (h === "ir" ? "*.ir" : h))] } });
async function control() {
  if (FIREFOX) return "";
  const x = await api.proxy.settings.get({});
  return x.levelOfControl === "controlled_by_other_extensions" ? "other" : x.levelOfControl === "not_controllable" ? "policy" : "";
}
async function apply() {
  // WebRTC would reach other people around the proxy and show the real address.
  try { await api.privacy.network.webRTCIPHandlingPolicy.set({ value: FIREFOX ? "proxy_only" : "disable_non_proxied_udp" }); } catch { /* not allowed here */ }
  if (!FIREFOX) await api.proxy.settings.set({ value: value(), scope: "regular" });
}
async function clear() {
  try { await api.privacy.network.webRTCIPHandlingPolicy.clear({}); } catch { /* not allowed here */ }
  if (!FIREFOX) await api.proxy.settings.clear({ scope: "regular" });
}

if (FIREFOX) {
  api.proxy.onRequest.addListener(async (q) => {
    await ready;
    const host = hostname(q.url);
    if (!S.on || !S.data?.host || (isSkipped(host) && !q.url.startsWith(SWITCH))) return { type: "direct" };
    const s = chosen();
    if (!s) return { type: "direct" };
    const way = { type: "https", host: S.data.host, port: S.data.port, proxyAuthorizationHeader: "Basic " + btoa(s.user + ":" + S.data.pass), connectionIsolationKey: s.user };
    // The second entry leads nowhere: without it, a proxy that does not answer would be passed by.
    return [way, { type: "http", host: "127.0.0.1", port: 9 }];
  }, { urls: ["<all_urls>"] });
}

const asked = new Map(); // request -> how often it asked for the password
async function answer(q) {
  await ready;
  const s = chosen();
  if (!q.isProxy || !S.on || !s || q.challenger.host !== S.data.host || q.challenger.port !== S.data.port) return {};
  const n = (asked.get(q.requestId) || 0) + 1;
  asked.set(q.requestId, n);
  if (n > 2) { refresh().then(settle); return { cancel: true }; } // wrong password: the plan has changed
  return { authCredentials: { username: s.user, password: S.data.pass } };
}
if (FIREFOX) api.webRequest.onAuthRequired.addListener(answer, { urls: ["<all_urls>"] }, ["blocking"]);
else api.webRequest.onAuthRequired.addListener((q, done) => { answer(q).then(done, () => done({})); }, { urls: ["<all_urls>"] }, ["asyncBlocking"]);
for (const e of [api.webRequest.onCompleted, api.webRequest.onErrorOccurred]) e.addListener((q) => asked.delete(q.requestId), { urls: ["<all_urls>"] });

// ---- connecting ----
async function reach(url, want, ms) {
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), ms);
  try {
    const r = await fetch(url, { cache: "no-store", credentials: "omit", signal: stop.signal });
    return r.status === want;
  } catch { return false; } finally { clearTimeout(t); }
}
/** Puts the chosen location into use, and checks that pages really come through it. */
async function engage() {
  const other = await control();
  if (other) return other;
  await clear(); // drops the connections that still lead to the old place
  await apply();
  const s = chosen();
  if (!(await reach(SWITCH + s.user, 204, 12000))) return "blocked";
  const { probe } = await api.storage.local.get("probe");
  return (await reach(probe || PROBE, 204, 15000)) ? "" : "noway";
}
async function connect() {
  busy = "connecting"; await save({ error: "" }); paint();
  await refresh();
  let error = !S.data ? "offline" : !usable() ? why(S.data) : "";
  if (!error) {
    await save({ user: chosen().user, on: true });
    error = await engage();
  }
  if (!error) await save({ since: Date.now() });
  busy = "";
  if (error) await off(error);
  paint();
}
async function off(error = "") {
  await save({ on: false, error });
  await clear();
  paint();
}
/** After the plan was read again: stop when it has ended, and follow a location or an address that moved. */
async function settle() {
  if (!S.on) return paint();
  if (!usable()) return off(why(S.data));
  if (!chosen() || chosen().user !== S.user) { await save({ user: chosen().user }); await engage(); } else await apply();
  paint();
}

function paint() {
  const k = busy || !S.on ? "off" : "on";
  const button = api.action || api.browserAction;
  button.setIcon({ path: { 16: `icons/${k}16.png`, 32: `icons/${k}32.png` } });
  button.setBadgeText({ text: S.error && !S.on && S.link ? "!" : "" });
  button.setBadgeBackgroundColor({ color: "#d6304a" });
}

const view = () => ({ link: S.link, data: S.data && { ...S.data, pass: undefined }, user: chosen()?.user || "", on: S.on && !busy, busy, since: S.since, direct: S.direct, error: S.error });
let turn = Promise.resolve();
const inTurn = (f) => (turn = turn.then(f, f));
const DO = {
  state: async () => {},
  refresh: () => inTurn(async () => { if (S.link && !(await refresh())) return; await settle(); }),
  add: ({ text }) => inTurn(async () => {
    const link = cleanLink(text);
    if (!link) return save({ error: "badlink" });
    let data;
    try { data = await download(link); } catch { return save({ error: "badlink" }); }
    await save({ link, data, user: "", error: "" });
  }),
  connect: () => inTurn(connect),
  disconnect: () => inTurn(() => off()),
  place: ({ user }) => inTurn(async () => { await save({ user }); if (S.on) await connect(); }),
  direct: ({ on }) => inTurn(async () => { await save({ direct: !!on }); if (S.on) await apply(); }),
  remove: () => inTurn(async () => { await off(); await save({ link: "", data: null, user: "", error: "" }); paint(); }),
};
api.runtime.onMessage.addListener((m, _, reply) => {
  ready.then(() => DO[m.do]?.(m)).catch((e) => console.log("AcclineVPN:", String(e))).finally(() => reply(view()));
  return true;
});
api.alarms.create("plan", { periodInMinutes: 10 });
api.alarms.onAlarm.addListener(() => DO.refresh());
api.runtime.onStartup.addListener(() => ready.then(async () => { if (S.on) { await apply(); DO.refresh(); } paint(); }));
if (FIREFOX) ready.then(async () => { if (S.on) { await apply(); DO.refresh(); } });
