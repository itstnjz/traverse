import { h, Fragment } from "preact";
import { useState, useEffect, useRef } from "preact/hooks";
import { t, N, ago, api, look, toast, fail, lang } from "./base.js";
import { I, Btn, St, Switch, Field, Seg, Dialog, ask, Menu, Flag } from "./ui.jsx";

const problemText = (p) => t(p.f, ...p.a.map((x) => (p.f === "{0}: {1}" ? x : /^\d+$/.test(x) ? N(+x) : t(x))));
const MODES = [["ask", "Ask before every fix", "It explains the problem and you press Apply."], ["safe", "Fix safe things by itself", "Restarts, tests and repairs run alone. Changes to settings and users wait for you."], ["auto", "Do everything by itself", "Also changes settings and users. A wrong guess can cut off customers. Deleting, and anything that changes how you reach the panel, still waits for you."]];

function AiSettings({ d, close, done }) {
  const [f, set] = useState({ provider: d.provider, model: d.model, base: d.base, mode: d.mode, watch: d.watch, ghRepo: d.ghRepo, key: "", ghToken: "", lang }), [busy, setB] = useState(false), p = (k) => (e) => set({ ...f, [k]: e.target.value });
  const moved = f.provider !== d.provider || f.base.replace(/\/+$/, "") !== d.base, saved = d.hasKey && !moved;
  const save = async (more = {}) => { setB(true); try { await api("PUT", "/ai", { ...f, ...more }); toast(t("Saved")); done(); } catch (e) { fail(e); } setB(false); };
  return <Dialog wide title={t("Assistant settings")} close={close} submit={() => save()} foot={<>{(d.hasKey || d.hasGhToken) && <Btn kind="danger" onClick={() => save({ forget: true })}>{t("Remove keys")}</Btn>}<span class="grow" /><Btn onClick={close}>{t("Cancel")}</Btn><Btn kind="main" type="submit" busy={busy}>{t("Save changes")}</Btn></>}>
    <Seg list={[["claude", "Claude"], ["openai", "OpenAI compatible"]]} on={f.provider} set={(x) => set({ ...f, provider: x, model: "", base: "" })} />
    <Field label={t("API key")} hint={saved ? t("Saved. Leave empty to keep it.") : f.provider === "claude" ? t("Make one at console.anthropic.com. Using it costs money there.") : t("From your AI service. Using it costs money there.")}><input class="ltr" type="password" autocomplete="off" required={!saved} value={f.key} onInput={p("key")} /></Field>
    <div class="two"><Field label={t("Model")} hint={f.provider === "claude" ? t("Empty uses {0}", d.defaultModel) : t("The model's name at your service")}><input class="ltr" required={f.provider === "openai"} value={f.model} onInput={p("model")} placeholder={f.provider === "claude" ? d.defaultModel : ""} /></Field>
      <Field label={t("Service address")} hint={t("Only for a different or compatible service. Otherwise leave it empty.")}><input class="ltr" value={f.base} onInput={p("base")} placeholder={f.provider === "claude" ? "https://api.anthropic.com" : "https://api.openai.com/v1"} /></Field></div>
    <div class="stack" style="gap:8px"><h3>{t("What it may do by itself")}</h3><div class="pick">{MODES.map(([k, a, b]) => <label><input type="radio" name="mode" checked={f.mode === k} onChange={() => set({ ...f, mode: k })} /><span><b>{t(a)}</b><div class="hint">{t(b)}</div></span></label>)}</div></div>
    <Switch label={t("Watch the servers by itself")} hint={t("It asks the AI only when something new is wrong, and once a day for a check of the logs.")} value={f.watch} set={(v) => set({ ...f, watch: v })} />
    <details><summary style="cursor:pointer;font-weight:530">{t("Changes to the program itself")}</summary><div class="stack" style="margin-top:12px"><p class="hint">{t("With a GitHub token it can write new features or fixes as a pull request. You see each one first. A change reaches your servers only after a new version is published. The repository is public, so anyone can read what is proposed.")}</p><Field label={t("Repository")}><input class="ltr" value={f.ghRepo} onInput={p("ghRepo")} /></Field><Field label={t("GitHub token")} hint={d.hasGhToken ? t("Saved. Leave empty to keep it.") : t("A fine-grained token for this repository only, with Contents and Pull requests set to read and write.")}><input class="ltr" type="password" autocomplete="off" value={f.ghToken} onInput={p("ghToken")} /></Field></div></details>
    <p class="hint">{t("The AI service receives server states and logs. User names, IP addresses, links and keys are hidden before they are sent. Keys stay on this server and are not part of backups.")}</p></Dialog>;
}

function Action({ a, waiting, act }) {
  const [busy, setB] = useState(false), go = async (apply) => { setB(true); await act(a.id, apply); setB(false); };
  return <div class={"act" + (waiting ? " wait" : "")}>
    <div class="row"><I n={waiting ? "clock" : a.failed ? "x" : "check"} /><b class="grow" dir="auto">{a.what}</b></div>
    {a.why && <p class="mute small" dir="auto">{a.why}</p>}
    {a.path && <code class="ltr">{a.method} {a.path} {a.body}</code>}
    {a.code && <details><summary>{t("See the change")}</summary>{(a.code.edits || []).map((e) => <><code class="ltr">{e.path}</code><pre class="log diff"><del>{e.old}</del><ins>{e.new}</ins></pre></>)}{(a.code.files || []).map((f) => <><code class="ltr">{f.path}</code><pre class="log diff"><ins>{f.content}</ins></pre></>)}</details>}
    {!waiting && a.failed && a.result && a.result !== "dismissed" && <p class="bad small" dir="auto">{a.result}</p>}
    {!waiting && a.result === "dismissed" && <p class="mute small">{t("Dismissed")}</p>}
    {!waiting && !a.failed && a.code && a.result && <a class="small" href={a.result} target="_blank" rel="noreferrer">{t("Open the pull request")}</a>}
    {waiting && <div class="row"><Btn kind="main" busy={busy} onClick={() => go(true)}>{a.code ? t("Open pull request") : t("Apply")}</Btn><Btn disabled={busy} onClick={() => go(false)}>{t("Dismiss")}</Btn></div>}
  </div>;
}

const ASKS = ["Why can't some users connect?", "Check the logs for errors", "Which users need attention?", "Add 30 days to users who expire this week"];

export default function Assistant({ reload }) {
  const [d, set] = useState(null), [msg, setMsg] = useState(""), [edit, setE] = useState(false), end = useRef(), seen = useRef(0);
  const load = () => look("/ai").then(set).catch(fail);
  useEffect(() => { load(); const i = setInterval(() => { if (!document.hidden) load(); }, d?.busy ? 2000 : 8000); return () => clearInterval(i); }, [d?.busy]);
  useEffect(() => { const n = d?.entries?.length || 0; if (n !== seen.current && end.current) { end.current.scrollTop = end.current.scrollHeight; seen.current = n; } }, [d]);
  if (!d) return <div class="view" />;
  const send = async (text) => { if (!d.ready) return setE(true); try { await api("POST", "/ai/chat", { message: text }); setMsg(""); await load(); } catch (e) { fail(e); } };
  const act = async (id, apply) => { try { await api("POST", "/ai/actions/" + id, { apply }); apply && toast(t("Done")); } catch (e) { fail(e); } await load(); reload(); };
  const check = async () => { if (!d.ready) return setE(true); try { await api("POST", "/ai/check"); await load(); } catch (e) { fail(e); } };
  const entries = d.entries || [], pending = d.pending || [], waiting = new Set(pending.map((p) => p.id));
  return <div class="view"><div class="col"><div class="top"><h1>{t("Assistant")}</h1><Btn icon="reset" busy={d.busy} onClick={check}>{t("Check now")}</Btn><Btn icon="gear" aria-label={t("Assistant settings")} onClick={() => setE(true)} />{entries.length > 0 && <Menu items={[[t("Clear the conversation"), async () => { if (await ask(t("Clear the conversation?"), t("Waiting actions are dropped too."), t("Clear"))) api("POST", "/ai/clear").then(load).catch(fail); }, 1]]} />}</div>
    <div class="aig">
      <section class="card chat"><div class="msgs" ref={end} aria-live="polite">
        {!entries.length && <div class="hello"><span class="orb"><I n="spark" /></span><h2>{d.ready ? t("What should I look at?") : t("Connect an AI service to start")}</h2><p class="mute">{d.ready ? t("It reads your servers, logs and users, finds what is wrong and fixes what you allow.") : t("The problems beside this are found without it. The assistant needs your own API key from Claude or an OpenAI compatible service.")}</p>
          {d.ready ? <div class="chips">{ASKS.map((a) => <button type="button" class="pill" onClick={() => send(t(a))}>{t(a)}</button>)}</div> : <Btn kind="main" onClick={() => setE(true)}>{t("Add API key")}</Btn>}</div>}
        {entries.map((e) => <article key={e.id} class={"msg " + e.from}>{e.from !== "you" && <header class="mute small"><I n={e.from === "error" ? "warn" : "spark"} />{e.from === "watch" ? t("Automatic check") : e.from === "error" ? t("It did not work") : t("Assistant")}, {ago(e.at)}</header>}
          <div class="text" dir="auto">{e.text}</div>{(e.actions || []).filter((a) => !waiting.has(a.id)).map((a) => <Action a={a} waiting={false} act={act} />)}</article>)}
        {d.busy && <article class="msg ai"><div class="typing" role="status" aria-label={t("Working")}><i /><i /><i /></div></article>}
      </div>
        <form class="ask" onSubmit={(e) => { e.preventDefault(); msg.trim() && !d.busy && send(msg); }}><textarea rows="1" dir="auto" maxLength="8000" aria-label={t("Message")} placeholder={t("Ask, or say what to change")} value={msg} onInput={(e) => setMsg(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.target.form.requestSubmit(); } }} /><Btn kind="main" type="submit" icon="send" aria-label={t("Send")} disabled={d.busy || !msg.trim()} /></form></section>
      <aside class="stack">
        {pending.length > 0 && <section class="card"><header><h2>{t("Waiting for you")}</h2><span class="count">{N(pending.length)}</span></header><div class="body stack">{pending.map((a) => <Action key={a.id} a={a} waiting act={act} />)}</div></section>}
        <section class="card"><header><h2>{t("Problems now")}</h2></header><div class="body stack" style="gap:10px">{d.problems.length ? d.problems.map((p) => <div class={"prob" + (p.bad ? " bad" : "")}><I n={p.bad ? "warn" : "bell"} /><span dir="auto">{problemText(p)}</span></div>) : <St k="ok" n="check">{t("Everything is running")}</St>}</div></section>
        <section class="card"><div class="body stack" style="gap:6px;padding-top:18px"><span class="mute small">{t("What it may do by itself")}</span><button type="button" class="linkish" onClick={() => setE(true)}>{t(MODES.find((m) => m[0] === d.mode)[1])}</button><span class="mute small">{d.ready && d.watch ? t("Watching your servers") : t("Not watching")}</span></div></section>
      </aside></div></div>
    {edit && <AiSettings d={d} close={() => setE(false)} done={() => { setE(false); load(); }} />}</div>;
}

/* ---------- software updates ---------- */
export function Updates({ close }) {
  const [d, set] = useState(null), [busy, setB] = useState(""), [down, setDown] = useState(false);
  const load = () => api("GET", "/update").then((x) => { set(x); setDown(false); }).catch(() => setDown(true));
  useEffect(() => { load(); const i = setInterval(load, 4000); return () => clearInterval(i); }, []);
  const check = async () => { setB("check"); try { set(await api("POST", "/update/check")); } catch (e) { fail(e); } setB(""); };
  const update = async (list) => {
    if (!(await ask(t("Update now?"), t("Each server restarts, so connections drop for a few seconds. Users and settings stay. If the new version does not start, the old one comes back."), t("Update")))) return;
    setB("update");
    for (const v of [...list].sort((a, b) => (a.id === 0) - (b.id === 0))) { try { await api("POST", `/servers/${v.id}/update`); toast(t("Updating {0}", v.name)); } catch (e) { fail(e); } } // the panel's own server last
    setB(""); load();
  };
  const old = d ? d.servers.filter((v) => v.old) : [];
  return <Dialog title={t("Updates")} close={close} foot={<><Btn busy={busy === "check"} onClick={check}>{t("Check now")}</Btn><span class="grow" />{old.length > 0 ? <Btn kind="main" busy={busy === "update"} disabled={d.running} onClick={() => update(old)}>{t("Update all")}</Btn> : <Btn onClick={close}>{t("Close")}</Btn>}</>}>
    {!d ? <p class="mute">{down ? t("The server did not answer. Check your connection.") : "…"}</p> : <>
      {down && <p class="note">{t("The panel is restarting. This page comes back by itself.")}</p>}
      {d.error && <p class="note err">{t(d.error)}</p>}
      <p>{d.latest ? (old.length ? t("Version {0} is ready.", d.latest) : t("Everything is on the latest version, {0}.", d.latest)) : ""}</p>
      {d.servers.map((v) => <div class="row upd"><Flag c={v.country} /><span class="grow one">{v.name}{v.id === 0 && <span class="mute small"> {t("panel")}</span>}</span><bdi class="ltr mute">{v.version || "–"}</bdi>{d.running && v.id === 0 ? <St k="warn" n="clock">{t("Updating")}</St> : !v.online ? <St k="err" n="x">{t("Offline")}</St> : v.old ? <Btn disabled={busy === "update"} onClick={() => update([v])}>{t("Update")}</Btn> : <St k="ok" n="check">{t("Up to date")}</St>}</div>)}
      {!d.installed && <p class="note">{t("This panel was not set up with the installer, so it cannot update itself.")}</p>}
      {d.log.length > 0 && <details open={d.running}><summary style="cursor:pointer">{t("Last update log")}</summary><pre class="log">{d.log.join("\n")}</pre></details>}</>}
  </Dialog>;
}
