// 5.10 (N143, N147, N152, N153): one agent session — the live log, permission prompts, the plan you
// edit and approve, questions, the composer with @-mentions, and "keep going on another AI".
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { agentName, codeCall, EFFORTS, sessionAgent, sessionAgentTitle, isLiveOutside, MODES, modeLabel, useSessionLog, type CodeEvent, type Host, type Mode, type Question, type Session, type Snapshot } from "../../lib/code";
import { RunProgress } from "./RunProgress";
import { isAcp } from "../../lib/acp";
import { MiniMarkdown } from "../../lib/miniMarkdown";
import { api, errorText } from "../../lib/api";
import { Ico } from "./Ico";
import { loadHomeAi, placeName, placeOf, type HomeAi, type HomeCheck, type Place } from "../../lib/homeAi";

const openLink = (u: string) => void invoke("plugin:opener|open_url", { url: u }).catch(() => window.open(u, "_blank"));
const md = (t: string) => <MiniMarkdown text={t} onLink={openLink} />;

/** Mode chip: each option shows its description before you choose (owner's choice). */
export function ModeChip(props: { mode: Mode; onPick: (m: Mode) => void; worktree: boolean; up?: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const c = () => setOpen(false);
    window.addEventListener("click", c);
    return () => window.removeEventListener("click", c);
  }, [open]);
  return (
    <span className="cx-mode-anchor" onClick={(e) => e.stopPropagation()}>
      <button className="cx-chip" onClick={() => setOpen((o) => !o)} aria-expanded={open} title="How much the agent may do"><Ico n="check" s={13} /><span>{modeLabel(props.mode)}</span><Ico n="chevD" s={13} /></button>
      {open && (
        <div className={"cx-modepop" + (props.up === false ? " cx-down" : "")} role="menu">
          {MODES.map((m) => {
            const off = m.id === "auto" && !props.worktree;
            return (
              <button key={m.id} className={props.mode === m.id ? "cx-on" : ""} disabled={off} onClick={() => { props.onPick(m.id); setOpen(false); }} title={off ? "Auto runs only inside a worktree" : undefined}>
                <b>{m.label}{props.mode === m.id && <Ico n="check" s={14} />}</b>
                <small>{off ? "Needs a worktree (git folder with worktrees on)." : m.desc}</small>
              </button>
            );
          })}
        </div>
      )}
    </span>
  );
}

/** A simple popover chip with a list of choices. */
export function PickChip<T extends string>(props: { icon?: string; label: string; value: T; options: { id: T; label: string; desc?: string }[]; onPick: (v: T) => void; title?: string; up?: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const c = () => setOpen(false);
    window.addEventListener("click", c);
    return () => window.removeEventListener("click", c);
  }, [open]);
  return (
    <span className="cx-mode-anchor" onClick={(e) => e.stopPropagation()}>
      <button className="cx-chip" onClick={() => setOpen((o) => !o)} aria-expanded={open} title={props.title}>{props.icon && <Ico n={props.icon} s={13} />}<span>{props.label}</span><Ico n="chevD" s={13} /></button>
      {open && (
        <div className={"cx-modepop cx-short" + (props.up === false ? " cx-down" : "")} role="menu">
          {props.options.map((o) => (
            <button key={o.id} className={props.value === o.id ? "cx-on" : ""} onClick={() => { props.onPick(o.id); setOpen(false); }}>
              <b>{o.label}{props.value === o.id && <Ico n="check" s={14} />}</b>
              {o.desc && <small>{o.desc}</small>}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

interface Mention { kind: "file" | "folder" | "note" | "chat" | "web"; label: string; ref: string }

/** @-mentions: files and folders in the environment, notes, chats and web pages (N152). */
function MentionPop(props: { q: string; host: Host; envId?: string; sessionId?: string; onPick: (m: Mention) => void }) {
  const [items, setItems] = useState<Mention[]>([]);
  useEffect(() => {
    let alive = true;
    const q = props.q;
    const t = window.setTimeout(async () => {
      const out: Mention[] = [];
      if (/^https?:\/\//i.test(q)) out.push({ kind: "web", label: q, ref: q });
      try {
        const r = await codeCall<{ items: { path: string; dir: boolean }[] }>({ type: "files", envId: props.envId, sessionId: props.sessionId, q }, props.host);
        out.push(...r.items.slice(0, 12).map((i) => ({ kind: i.dir ? ("folder" as const) : ("file" as const), label: i.path, ref: i.path })));
      } catch { /* no folder */ }
      if (props.host === "local") {
        try {
          const notes = await invoke<{ id: string; title: string }[]>("notes_list");
          out.push(...notes.filter((n) => !q || n.title.toLowerCase().includes(q.toLowerCase())).slice(0, 4).map((n) => ({ kind: "note" as const, label: n.title || "Untitled note", ref: n.id })));
        } catch { /* notes unavailable */ }
        try {
          const chats = await api.conversations();
          out.push(...chats.filter((c) => !q || c.title.toLowerCase().includes(q.toLowerCase())).slice(0, 4).map((c) => ({ kind: "chat" as const, label: c.title, ref: c.id })));
        } catch { /* chats unavailable */ }
      }
      if (alive) setItems(out);
    }, 120);
    return () => { alive = false; window.clearTimeout(t); };
  }, [props.q, props.host, props.envId, props.sessionId]);
  const icon = { file: "docs", folder: "folder", note: "edit", chat: "chat", web: "globe" };
  return (
    <div className="cx-mention" role="listbox" onMouseDown={(e) => e.preventDefault()}>
      <div className="cx-cap">Files, folders, notes, chats and web pages <span className="cx-m">· type a web address for a page</span></div>
      {items.map((m, i) => (
        <button key={m.kind + m.ref + i} className="cx-pk-r" role="option" aria-selected={i === 0} onClick={() => props.onPick(m)}>
          <Ico n={icon[m.kind]} s={14} /><span>{m.label}</span><small className="cx-m">{m.kind}</small>
        </button>
      ))}
      {!items.length && <p className="cx-m cx-pad">Nothing matches “{props.q}”.</p>}
    </div>
  );
}

/** Builds the message: your text, plus the context the mentions point at. */
async function withMentions(text: string, ms: Mention[], host: Host): Promise<string> {
  if (!ms.length) return text;
  const files = ms.filter((m) => m.kind === "file" || m.kind === "folder").map((m) => m.ref);
  const parts: string[] = [text];
  if (files.length) parts.push(`\nLook at: ${files.join(", ")}`);
  for (const m of ms) {
    try {
      if (m.kind === "web") {
        const r = await codeCall<{ title: string; text: string }>({ type: "fetchPage", url: m.ref }, host);
        parts.push(`\n<web_page url="${m.ref}" title="${r.title.replace(/"/g, "'")}">\n${r.text.slice(0, 15000)}\n</web_page>`);
      } else if (m.kind === "note") {
        const notes = await invoke<{ id: string; title: string; body?: string; text?: string }[]>("notes_list");
        const n = notes.find((x) => x.id === m.ref);
        if (n) parts.push(`\n<note title="${m.label.replace(/"/g, "'")}">\n${(n.body ?? n.text ?? "").slice(0, 15000)}\n</note>`);
      } else if (m.kind === "chat") {
        const msgs = await api.messages(m.ref);
        const t = msgs.slice(-12).map((x) => `${x.role === "user" ? "You" : "AI"}: ${x.content}`).join("\n\n");
        parts.push(`\n<chat title="${m.label.replace(/"/g, "'")}">\n${t.slice(0, 15000)}\n</chat>`);
      }
    } catch {
      /* skip what can't be read */
    }
  }
  return parts.join("\n");
}

/** The message box. `extra` holds chips (picker, agent, model…); Enter sends, Shift+Enter is a new line. */
export function Composer(props: { placeholder: string; host: Host; envId?: string; sessionId?: string; busy?: boolean; onSend: (text: string) => Promise<void> | void; extra?: ReactNode; onStop?: () => void; autoFocus?: boolean }) {
  const [text, setText] = useState("");
  const [mentions, setMentions] = useState<Mention[]>([]);
  const [at, setAt] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const send = async () => {
    const t = text.trim();
    if (!t || sending) return;
    setSending(true);
    try {
      await props.onSend(await withMentions(t, mentions, props.host));
      setText("");
      setMentions([]);
    } finally {
      setSending(false);
    }
  };
  const onChange = (v: string) => {
    setText(v);
    const pos = ta.current?.selectionStart ?? v.length;
    const m = /(^|\s)@([^\s@]*)$/.exec(v.slice(0, pos));
    setAt(m ? m[2] : null);
  };
  const pick = (m: Mention) => {
    const pos = ta.current?.selectionStart ?? text.length;
    const before = text.slice(0, pos).replace(/@([^\s@]*)$/, `@${m.kind === "web" ? "page" : m.label.split("/").pop()} `);
    setText(before + text.slice(pos));
    setMentions((x) => [...x, m]);
    setAt(null);
    ta.current?.focus();
  };
  return (
    <div className="cx-composer">
      {at !== null && <MentionPop q={at} host={props.host} envId={props.envId} sessionId={props.sessionId} onPick={pick} />}
      {mentions.length > 0 && (
        <div className="cx-mchips">
          {mentions.map((m, i) => (
            <span key={i} className="cx-mchip"><Ico n={m.kind === "web" ? "globe" : m.kind === "folder" ? "folder" : m.kind === "note" ? "edit" : m.kind === "chat" ? "chat" : "docs"} s={12} />{m.label.length > 40 ? "…" + m.label.slice(-38) : m.label}<button onClick={() => setMentions((x) => x.filter((_, j) => j !== i))} aria-label={`Remove ${m.label}`}><Ico n="x" s={11} /></button></span>
          ))}
        </div>
      )}
      <textarea
        ref={ta}
        autoFocus={props.autoFocus}
        value={text}
        placeholder={props.placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && at === null) { e.preventDefault(); void send(); }
          if (e.key === "Escape") setAt(null);
        }}
        aria-label="Message"
      />
      <div className="cx-cbar">
        {props.extra}
        <button className="cx-chip cx-ghost" onClick={() => { setText((t) => t + (t && !t.endsWith(" ") ? " @" : "@")); setAt(""); ta.current?.focus(); }} title="Mention a file, folder, note, chat or web page (@)"><Ico n="at" s={13} /></button>
        <span className="cx-sp" />
        {props.busy && props.onStop && <button className="cx-chip" onClick={props.onStop} title="Stop this turn"><Ico n="stop" s={13} /><span>Stop</span></button>}
        <button className="cx-send" onClick={() => void send()} disabled={!text.trim() || sending} aria-label="Send" title="Send (Enter)"><Ico n="up" s={16} /></button>
      </div>
    </div>
  );
}

function planLines(plan: string): string[] {
  const lines = plan.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const steps = lines.filter((l) => /^(\d+[.)]|[-*]|\[[ x]\])\s+/.test(l)).map((l) => l.replace(/^(\d+[.)]|[-*]|\[[ x]\])\s+/, ""));
  return steps.length >= 2 ? steps : lines;
}

/** Plan mode: an editable checklist you approve (then pick Ask or Accept edits) or send back. */
function PlanCard(props: { ev: CodeEvent; session: Session; host: Host; live: boolean; codexPlan?: boolean }) {
  const original = props.ev.plan ?? props.ev.text ?? "";
  const [items, setItems] = useState<string[]>(() => planLines(original));
  const [edited, setEdited] = useState(false);
  const [full, setFull] = useState(false);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  // Unchanged steps send the plan exactly as written (with its code and details).
  const plan = edited ? items.filter((x) => x.trim()).map((x, i) => `${i + 1}. ${x.trim()}`).join("\n") : original;
  const approve = (mode: Mode) => void codeCall({ type: "planApprove", id: props.session.id, rid: props.codexPlan ? null : props.ev.rid, plan, mode }, props.host).then(() => setDone(true)).catch((e) => setErr(errorText(e)));
  const back = () => {
    const msg = note.trim() || "Keep planning: the plan needs changes.";
    const p = props.codexPlan ? codeCall({ type: "send", id: props.session.id, text: msg }, props.host) : codeCall({ type: "decide", id: props.session.id, rid: props.ev.rid, allow: false, message: msg }, props.host);
    void p.then(() => setDone(true)).catch((e) => setErr(errorText(e)));
  };
  if (!props.live || done) {
    return <div className="cx-plan cx-plan-done"><b><Ico n="check" s={14} /> Plan</b><ol>{items.map((x, i) => <li key={i}>{x}</li>)}</ol></div>;
  }
  return (
    <div className="cx-plan" role="group" aria-label="Plan for your approval">
      <b><Ico n="docs" s={14} /> Plan for your approval <span className="cx-m">· edit, add or remove steps</span><span className="cx-sp" /><button className="cx-link" onClick={() => setFull((f) => !f)}>{full ? "Hide the full plan" : "Show the full plan"}</button></b>
      {full && <div className="cx-planfull">{md(original)}</div>}
      <ol>
        {items.map((x, i) => (
          <li key={i}>
            <input className="cx-in" value={x} onChange={(e) => { setEdited(true); setItems((it) => it.map((y, j) => (j === i ? e.target.value : y))); }} aria-label={`Step ${i + 1}`} />
            <button className="cx-ib cx-sm" onClick={() => { setEdited(true); setItems((it) => it.filter((_, j) => j !== i)); }} aria-label={`Remove step ${i + 1}`}><Ico n="x" s={13} /></button>
          </li>
        ))}
      </ol>
      <button className="cx-btn cx-sm" onClick={() => { setEdited(true); setItems((it) => [...it, ""]); }}><Ico n="plus" s={13} /> Add a step</button>
      <input className="cx-in cx-plan-note" placeholder="Or tell it what to change, then Keep planning" value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="cx-ap-b">
        <button className="cx-btn" onClick={back}>Keep planning</button>
        <span className="cx-sp" />
        <button className="cx-btn" onClick={() => approve("ask")} title={MODES[0].desc}>Approve · Ask</button>
        <button className="cx-btn cx-pri" onClick={() => approve("acceptEdits")} title={MODES[1].desc}>Approve · Accept edits</button>
      </div>
      {err && <p className="cx-err">{err}</p>}
    </div>
  );
}

function QuestionCard(props: { ev: CodeEvent; session: Session; host: Host; live: boolean }) {
  const qs: Question[] = props.ev.questions ?? [];
  const [ans, setAns] = useState<Record<string, string[]>>({});
  const [err, setErr] = useState<string | null>(null);
  const send = () => {
    const answers: Record<string, string> = {};
    qs.forEach((q) => (answers[q.question] = (ans[q.question] ?? []).join(", ")));
    void codeCall({ type: "decide", id: props.session.id, rid: props.ev.rid, allow: true, input: { questions: qs, answers } }, props.host).catch((e) => setErr(errorText(e)));
  };
  return (
    <div className="cx-approve cx-q">
      <div>
        {qs.map((q) => (
          <div key={q.question} className="cx-qq">
            <b>{q.question}</b>
            <div className="cx-qopts">
              {q.options.map((o) => {
                const on = (ans[q.question] ?? []).includes(o.label);
                return (
                  <button key={o.label} disabled={!props.live} className={"cx-chip" + (on ? " cx-on" : "")} title={o.description} onClick={() => setAns((a) => ({ ...a, [q.question]: q.multiSelect ? (on ? (a[q.question] ?? []).filter((x) => x !== o.label) : [...(a[q.question] ?? []), o.label]) : [o.label] }))}>{o.label}</button>
                );
              })}
            </div>
          </div>
        ))}
        {err && <p className="cx-err">{err}</p>}
      </div>
      {props.live && <div className="cx-ap-b"><button className="cx-btn cx-pri" disabled={qs.some((q) => !(ans[q.question] ?? []).length)} onClick={send}>Answer</button></div>}
    </div>
  );
}

function AskCard(props: { ev: CodeEvent; session: Session; host: Host; live: boolean; answered?: boolean | null }) {
  const [err, setErr] = useState<string | null>(null);
  const decide = (allow: boolean) => void codeCall({ type: "decide", id: props.session.id, rid: props.ev.rid, allow }, props.host).catch((e) => setErr(errorText(e)));
  const name = sessionAgent(props.session);
  const summary = rel(props.ev.summary ?? "", props.session.cwd);
  if (!props.live) {
    return <div className="cx-tool"><Ico n={props.answered ? "check" : "x"} s={13} /><span>{props.answered === null ? "Asked" : props.answered ? "Allowed" : "Denied"}: <code>{summary}</code></span></div>;
  }
  return (
    <div className="cx-approve" role="group" aria-label={`${name} wants permission`}>
      <div>
        <b>{name} wants to {props.ev.tool === "Bash" ? "run a command" : props.ev.tool === "Edit" || props.ev.tool === "Write" || props.ev.tool === "MultiEdit" ? "change a file" : `use ${props.ev.tool}`}</b>
        <code>{summary}</code>
        {props.ev.reason && <small className="cx-m">{props.ev.reason}</small>}
        {err && <p className="cx-err">{err}</p>}
      </div>
      <div className="cx-ap-b">
        <button className="cx-btn" onClick={() => decide(false)}>Deny</button>
        <button className="cx-btn cx-pri" onClick={() => decide(true)} autoFocus>Allow</button>
      </div>
    </div>
  );
}

/** Keep going on another AI or account, in the same worktree, with a summary (asks first). */
export function KeepGoingDialog(props: { session: Session; snap: Snapshot; host: Host; place?: Place; onClose: () => void; onStarted: (s: Session) => void }) {
  const from = placeOf(props.session);
  // 5.14 (N181): a move between Cloud and Home carries a short written handoff, never the whole chat.
  const [place, setPlace] = useState<Place>(props.place ?? from);
  const moved = place !== from;
  const other = props.session.agent === "codex" ? "claude" : "codex";
  // N182: an ACP session (acp:pi) can keep going on Claude Code or Codex; Home is Claude Code only.
  const [agentPick, setAgent] = useState<string>(props.place && props.place !== from ? "claude" : props.snap.agents[other] ? other : props.session.agent);
  const agent = place === "home" ? "claude" : agentPick;
  const [account, setAccount] = useState<string>("");
  const [kind, setKind] = useState<"omnex" | "ai">("omnex");
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [homeAi] = useState<HomeAi>(() => props.session.homeAi ?? loadHomeAi());
  const [warned, setWarned] = useState(false);
  useEffect(() => {
    void codeCall<{ summary: string }>({ type: "summary", id: props.session.id, handoff: moved }, props.host).then((r) => setText(r.summary)).catch(() => {});
  }, [props.session.id, props.host, moved]);
  const accounts = props.snap.accounts.filter((a) => a.agent === agent);
  const go = async () => {
    setBusy(true);
    setErr(null);
    try {
      let force = false;
      if (place === "home") {
        const c = await codeCall<HomeCheck>({ type: "homeCheck", url: homeAi.baseUrl, model: homeAi.model }, props.host);
        if (c.go === "stop") throw new Error(c.warning || c.message);
        if (c.go === "warn" && !warned) { setWarned(true); throw new Error(`${c.warning || c.message} Press Continue again to start anyway.`); }
        force = c.go === "warn";
      }
      const s = await codeCall<Session>({ type: "keepGoing", id: props.session.id, agent, account: place === "home" ? null : account || null, summary: kind, text: kind === "omnex" ? text : null, place, homeAi: place === "home" ? homeAi : null, force }, props.host);
      props.onStarted(s);
    } catch (e) {
      setErr(e instanceof Error ? e.message : errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="cx-scrim" onClick={props.onClose} />
      <div className="cx-dlg cx-modal" role="dialog" aria-label="Keep going on another AI">
        <div className="cx-dlg-hd"><b>{moved ? `Move to ${placeName(place)}` : "Keep going on another AI"}</b><button className="cx-ib" onClick={props.onClose} aria-label="Close"><Ico n="x" /></button></div>
        <div className="cx-dlg-b">
          <p className="cx-m">{moved ? `This task runs on ${placeName(from)} now.` : props.session.limit ?? `${agentName(props.session.agent)} ran out of usage.`} The new session works in the same {props.session.worktree ? "worktree and branch" : "folder"} and starts with {moved ? "a short written handoff: goal, files touched, current state and next step" : "a summary of what was done"}.</p>
          <label className="cx-lab">Runs on</label>
          <div className="cx-qopts">
            {(["cloud", "home"] as const).map((p) => (
              <button key={p} className={"cx-chip" + (place === p ? " cx-on" : "")} onClick={() => { setPlace(p); setWarned(false); }}>{placeName(p)}</button>
            ))}
          </div>
          {place === "home" ? (
            <p className="cx-m cx-sm">Claude Code on your home AI: {homeAi.model || "the model the server lists"} at {homeAi.baseUrl}. Change it under Home on the start screen.</p>
          ) : (
            <>
              <label className="cx-lab">Continue with</label>
              <div className="cx-qopts">
                {(["claude", "codex"] as const).map((a) => (
                  <button key={a} className={"cx-chip" + (agent === a ? " cx-on" : "")} disabled={!props.snap.agents[a]} onClick={() => { setAgent(a); setAccount(""); }}>{agentName(a)}{a === props.session.agent && !moved ? " (another account)" : ""}</button>
                ))}
              </div>
              <label className="cx-lab">Account</label>
              <select className="cx-in" value={account} onChange={(e) => setAccount(e.target.value)} aria-label="Account">
                <option value="">This computer's sign-in</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              </select>
            </>
          )}
          <label className="cx-lab">Summary</label>
          <div className="cx-qopts">
            <button className={"cx-chip" + (kind === "omnex" ? " cx-on" : "")} onClick={() => setKind("omnex")}>Built by Omnex (no AI, editable)</button>
            <button className={"cx-chip" + (kind === "ai" ? " cx-on" : "")} onClick={() => setKind("ai")}>Written by AI</button>
          </div>
          {kind === "omnex" ? <textarea className="cx-in cx-ta" value={text} onChange={(e) => setText(e.target.value)} rows={9} aria-label="Summary" /> : <p className="cx-m cx-sm">A short AI-written summary is made from Omnex's summary when you continue.</p>}
          {err && <p className="cx-err">{err}</p>}
        </div>
        <div className="cx-dlg-f"><button className="cx-btn" onClick={props.onClose}>Not now</button><button className="cx-btn cx-pri" disabled={busy} onClick={() => void go()}>{busy ? "Starting…" : "Continue"}</button></div>
      </div>
    </>
  );
}

/** Paths inside the session's folder are shown relative to it. */
function rel(text: string, cwd: string) {
  if (!cwd) return text;
  const c = cwd.replace(/[\\/]+$/, "");
  const i = text.toLowerCase().indexOf(c.toLowerCase());
  return i < 0 ? text : text.slice(0, i) + text.slice(i + c.length).replace(/^[\\/]/, "");
}

function ToolRow({ ev, result, cwd }: { ev: CodeEvent; result?: CodeEvent; cwd: string }) {
  const [open, setOpen] = useState(false);
  const [name, ...rest] = rel(ev.summary ?? ev.name ?? "", cwd).split(": ");
  const icon = ev.name === "Bash" ? "terminal" : ["Edit", "Write", "MultiEdit", "NotebookEdit"].includes(ev.name ?? "") ? "diff" : ev.name === "Read" ? "docs" : ev.name === "WebSearch" || ev.name === "WebFetch" ? "globe" : "spark";
  if (ev.todos?.length) {
    return (
      <div className="cx-todos">
        {ev.todos.map((t, i) => <div key={i} className={"cx-todo cx-" + t.status}><Ico n={t.status === "completed" ? "check" : t.status === "in_progress" ? "play" : "more"} s={12} /><span>{t.content}</span></div>)}
      </div>
    );
  }
  return (
    <div className="cx-toolw">
      <button className="cx-tool" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Ico n={icon} s={13} />
        <span>{rest.length ? <>{name} <code>{rest.join(": ")}</code></> : <code>{name}</code>}</span>
        {result && (result.ok ? <span className="cx-ok">done</span> : <span className="cx-del">failed</span>)}
      </button>
      {open && result?.text && <pre className="cx-out">{result.text}</pre>}
    </div>
  );
}

/** The session's log, newest at the bottom. */
export function Transcript(props: { session: Session; host: Host; snap: Snapshot; onKeepGoing: () => void }) {
  const { events, live, thinking } = useSessionLog(props.session.id, props.host);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const pending = new Set(props.session.pending.map((p) => p.rid));
  useEffect(() => {
    const b = box.current;
    if (!b) return;
    if (b.scrollHeight - b.scrollTop - b.clientHeight < 240) end.current?.scrollIntoView({ block: "end" });
  }, [events.length, live]);
  const results = useMemo(() => {
    const m = new Map<string, CodeEvent>();
    for (const e of events) if (e.t === "toolResult" && e.id) m.set(String(e.id), e);
    return m;
  }, [events]);
  const answers = useMemo(() => {
    const m = new Map<string, boolean>();
    for (const e of events) if (e.t === "answer" && e.rid) m.set(e.rid, !!e.allow);
    return m;
  }, [events]);
  const s = props.session;
  // N182: ACP agents, like Codex, answer Plan mode with the plan as text.
  const lastCodexPlan = (s.agent === "codex" || isAcp(s.agent)) && s.mode === "plan" && s.status === "idle" ? [...events].reverse().find((e) => e.t === "text") : undefined;
  return (
    <div className="cx-tx" ref={box}>
      {(s.origin === "claude" || s.origin === "codex") && (
        <div className="cx-extbar" role="note">
          <Ico n="code" s={13} />
          <span><b>{isLiveOutside(s) ? `Live in ${agentName(s.origin)}` : `From ${agentName(s.origin)}`}</b> · activity outside Omnex shows here as it happens. Send a message to continue it in Omnex with its full history.</span>
        </div>
      )}
      {events.map((e, i) => {
        switch (e.t) {
          case "user":
            return <div className="cx-msg cx-u" key={i}><span>{e.ext && <small className="cx-from">in {agentName(e.ext)}</small>}{e.text}</span></div>;
          case "text":
            return (
              <div className="cx-msg cx-a" key={i}>
                {e.ext && <small className="cx-from">{agentName(e.ext)}, outside Omnex</small>}
                {md(e.text ?? "")}
                {e === lastCodexPlan && <PlanCard ev={e} session={s} host={props.host} live codexPlan />}
              </div>
            );
          case "tool":
            return <div className="cx-msg cx-a" key={i}><ToolRow ev={e} cwd={s.cwd} result={e.id ? results.get(String(e.id)) : undefined} /></div>;
          case "ask":
            return (
              <div className="cx-msg cx-a" key={i}>
                {e.kind === "plan" ? <PlanCard ev={e} session={s} host={props.host} live={pending.has(e.rid)} /> : e.kind === "question" ? <QuestionCard ev={e} session={s} host={props.host} live={pending.has(e.rid)} /> : <AskCard ev={e} session={s} host={props.host} live={pending.has(e.rid)} answered={e.rid && answers.has(e.rid) ? answers.get(e.rid)! : null} />}
              </div>
            );
          case "result":
            return <div className="cx-turn" key={i}>{e.ok ? <>Done{e.ms ? ` in ${Math.round(e.ms / 1000)}s` : ""}{typeof e.cost === "number" ? ` · $${e.cost.toFixed(2)}` : ""}</> : <span className="cx-del">Stopped with an error{e.error ? `: ${e.error}` : ""}</span>}</div>;
          case "error":
            return <div className="cx-msg cx-a" key={i}><p className="cx-err">{e.text}</p></div>;
          case "limit":
            return (
              <div className="cx-msg cx-a" key={i}>
                <div className="cx-approve cx-limit"><div><b>{agentName(s.agent)} ran out of usage</b><small className="cx-m">{e.text}</small></div><div className="cx-ap-b"><button className="cx-btn cx-pri" onClick={props.onKeepGoing}>Keep going…</button></div></div>
              </div>
            );
          case "pr":
            return <div className="cx-note" key={i}><Ico n="pr" s={13} /> {e.text}{e.url && <> · <a onClick={() => openLink(e.url!)} role="link" tabIndex={0}>open</a></>}</div>;
          case "test":
            return <div className="cx-note" key={i}><Ico n="test" s={13} /> Tests: <span className={e.ok ? "cx-ok" : "cx-del"}>{e.summary}</span></div>;
          case "check":
            // N183: each check's result, kept in the log.
            return <div className="cx-note" key={i}><Ico n="test" s={13} /> <span className={e.ok ? "cx-ok" : e.state === "none" ? undefined : "cx-del"}>{e.summary}</span></div>;
          case "note":
            return <div className="cx-note" key={i}>{e.text}</div>;
          default:
            return null;
        }
      })}
      {live && (s.status === "running" || s.status === "starting") && <div className="cx-msg cx-a cx-live-text">{md(live)}</div>}
      {(s.status === "running" || s.status === "starting" || (events.length > 0 && events[events.length - 1].t === "result")) && (
        <RunProgress events={events} live={live} thinking={thinking} status={s.status} home={s.place === "home"} model={sessionAgent(s)} filesChanged={s.filesChanged} adds={s.adds} dels={s.dels} />
      )}
      {s.status === "queued" && <div className="cx-note">Queued until another session finishes.</div>}
      {s.error && s.status === "failed" && <div className="cx-msg cx-a"><p className="cx-err">{s.error}</p></div>}
      <div ref={end} />
    </div>
  );
}

export function SessionComposer(props: { session: Session; host: Host; onModeChange?: (m: Mode) => void; onOpenSession?: (id: string) => void }) {
  const s = props.session;
  const [err, setErr] = useState<string | null>(null);
  // 5.12: a message to a session still live in the CLI waits for your choice (a second writer on the
  // same session interleaves both histories); the text stays in the box until then.
  const [held, setHeld] = useState<string | null>(null);
  const [ck, setCk] = useState(0);
  const busy = s.status === "running" || s.status === "starting";
  const sendHeld = async (side: boolean) => {
    const t = held;
    if (!t) return;
    setErr(null);
    try {
      if (side) {
        const f = await codeCall<Session>({ type: "fork", id: s.id }, props.host);
        await codeCall({ type: "send", id: f.id, text: t }, props.host);
        props.onOpenSession?.(f.id);
      } else {
        await codeCall({ type: "send", id: s.id, text: t }, props.host);
      }
      setHeld(null);
      setCk((k) => k + 1);
    } catch (e) {
      setErr(errorText(e));
    }
  };
  return (
    <>
      {err && <p className="cx-err cx-center">{err}</p>}
      {held !== null && (
        <div className="cx-finbar" role="alert">
          <span><b>Still live in {agentName(s.origin ?? s.agent)}.</b> Continuing it here too means two programs write the same session and edit the same folder.</span>
          <span className="cx-sp" />
          <button className="cx-btn cx-sm" onClick={() => setHeld(null)}>Cancel</button>
          {s.agentSession && <button className="cx-btn cx-sm cx-pri" onClick={() => void sendHeld(true)}>Side chat instead</button>}
          <button className="cx-btn cx-sm" onClick={() => void sendHeld(false)}>Send here anyway</button>
        </div>
      )}
      <Composer
        key={ck}
        host={props.host}
        sessionId={s.id}
        busy={busy}
        placeholder={s.finished ? "This session is finished." : `Message ${sessionAgent(s)}…  Type @ for files, folders, notes, chats or web pages`}
        onStop={() => void codeCall({ type: "stop", id: s.id }, props.host).catch((e) => setErr(errorText(e)))}
        onSend={async (t) => {
          setErr(null);
          if (isLiveOutside(s)) {
            setHeld(t);
            throw new Error("held until you choose");
          }
          await codeCall({ type: "send", id: s.id, text: t }, props.host).catch((e) => { setErr(errorText(e)); throw e; });
        }}
        extra={
          <>
            <ModeChip mode={s.mode} worktree={!!s.worktree} onPick={(m) => void codeCall({ type: "setMode", id: s.id, mode: m }, props.host).catch((e) => setErr(errorText(e)))} />
            <span className="cx-chip cx-ghost" title={sessionAgentTitle(s)}><Ico n="code" s={12} />{sessionAgent(s)}{s.accountLabel ? ` · ${s.accountLabel}` : ""}</span>
            {s.model && <span className="cx-chip cx-ghost">{s.model}</span>}
            <span className="cx-chip cx-ghost" title="Effort">{s.effort}</span>
          </>
        }
      />
    </>
  );
}

export { EFFORTS };
