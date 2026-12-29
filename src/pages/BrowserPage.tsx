// 5.11 Omnex in Chrome (N157–N167): browser tasks, shortcuts, schedules and page watching, and the
// extension's setup. Claude or ChatGPT does the work in your own browser through the Omnex extension;
// risky steps wait for you here, in the extension's side panel, in the Inbox and on your phone.
import { useCallback, useEffect, useState } from "react";
import { errorText } from "../lib/api";
import {
  ago, BROWSER_AIS, chromeCall, learnedSummary, onBrowserChanged, siteHost, STATUS_LABEL,
  type BrowserSettings, type BrowserState, type BrowserTask, type LearnedPage, type Schedule, type Shortcut, type Watch, type When,
} from "../lib/chrome";
import { askYes } from "../lib/ask";

type Tab = "tasks" | "shortcuts" | "schedules" | "setup";
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const whenText = (w: When) => (w.every === "weekly" ? `${DAYS[w.weekday] ?? "Monday"}s` : w.every === "weekdays" ? "Weekdays" : "Every day") + ` at ${w.at}`;
// 5.12 (BRW-18): hourly and one-time schedules (from the side panel) say so.
const scheduleText = (x: Schedule) => (x.repeat === "hourly" ? "Every hour" : x.repeat === "once" ? (x.onceAt ? `Once, ${new Date(x.onceAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : "Once") : whenText(x.when));

function Shot(props: { task: string; name: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [big, setBig] = useState(false);
  useEffect(() => {
    let live = true;
    void chromeCall<{ url: string }>({ type: "shot", task: props.task, name: props.name }).then((r) => live && setUrl(r.url)).catch(() => {});
    return () => { live = false; };
  }, [props.task, props.name]);
  if (!url) return null;
  return <img className={"br-shot" + (big ? " br-shot-big" : "")} src={url} alt="Screenshot of the page" onClick={() => setBig(!big)} title={big ? "Smaller" : "Bigger"} />;
}

function PendingCard(props: { t: BrowserTask; onMsg: (m: string) => void }) {
  const p = props.t.pending;
  const [answer, setAnswer] = useState("");
  if (!p) return null;
  const decide = (allow: boolean, text?: string) => void chromeCall({ type: "taskDecide", id: props.t.id, allow, text }).catch((e) => props.onMsg(errorText(e)));
  return (
    <div className={"br-pending br-" + p.kind}>
      {p.kind === "buy" ? (
        <>
          <b>Buy this?</b>
          <div className="br-buy">
            <span><span className="muted small">Item</span><br />{p.item || "(not shown)"}</span>
            <span><span className="muted small">Total</span><br /><b>{p.total || "(not shown)"}</b></span>
            <span><span className="muted small">Card</span><br />•••• {p.card || "????"}</span>
          </div>
          <div className="row"><button className="btn btn-primary btn-sm" onClick={() => decide(true)}>Buy</button><button className="btn btn-sm" onClick={() => decide(false)}>Don't buy</button></div>
        </>
      ) : p.kind === "ask" ? (
        <>
          <b>{p.text}</b>
          <div className="row"><input className="input grow" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Your answer" aria-label="Your answer" onKeyDown={(e) => e.key === "Enter" && decide(true, answer)} /><button className="btn btn-primary btn-sm" onClick={() => decide(true, answer)}>Send</button><button className="btn btn-sm btn-ghost" onClick={() => decide(false)}>Stop</button></div>
        </>
      ) : (
        <>
          <b>{p.kind === "signin" ? "Sign in needed" : p.kind === "blocked" ? "Blocked site" : "OK to do this?"}</b>
          <p className="small">{p.text}</p>
          <div className="row">
            <button className="btn btn-primary btn-sm" onClick={() => decide(true)}>{p.kind === "signin" ? "Continue" : p.kind === "blocked" ? `Allow ${p.host}` : "Allow"}</button>
            <button className="btn btn-sm" onClick={() => decide(false)}>{p.kind === "risky" ? "Deny" : "Stop"}</button>
          </div>
        </>
      )}
    </div>
  );
}

export function TaskCard(props: { t: BrowserTask; onMsg: (m: string) => void }) {
  const t = props.t;
  const [open, setOpen] = useState(t.status === "running" || t.status === "waiting");
  const live = t.status === "running" || t.status === "waiting" || t.status === "queued";
  const last = t.steps[t.steps.length - 1];
  return (
    <div className={"card br-task br-" + t.status}>
      <div className="row">
        <span className={"br-pill br-pill-" + t.status}>{STATUS_LABEL[t.status]}</span>
        <b className="grow br-goal">{t.goal}</b>
        <span className="muted small">{t.source} · {ago(t.updated)}</span>
        {live && <button className="btn btn-sm btn-ghost" onClick={() => void chromeCall({ type: "taskStop", id: t.id })}>Stop</button>}
        <button className="btn btn-sm btn-ghost" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? "Hide steps" : `${t.steps.length} steps`}</button>
      </div>
      <PendingCard t={t} onMsg={props.onMsg} />
      {!open && last && live && <p className="small muted br-last">{last.action}: {last.detail || last.msg}</p>}
      {(t.status === "done" || t.status === "failed") && t.result && <p className={"br-result" + (t.status === "failed" ? " br-bad" : "")}>{t.result}</p>}
      {open && (
        <ol className="br-steps">
          {t.steps.map((s, i) => (
            <li key={i} className={s.ok ? "" : "br-bad"}>
              <span className="br-act">{s.action}</span> <span>{s.detail}</span>
              {s.thought && <span className="muted small"> — {s.thought}</span>}
              {s.msg && <div className="small muted">{s.msg}</div>}
              {s.shot && <Shot task={t.id} name={s.shot} />}
            </li>
          ))}
          {t.steps.length === 0 && <li className="muted small">Starting…</li>}
        </ol>
      )}
    </div>
  );
}

function TasksTab(props: { st: BrowserState; onMsg: (m: string) => void; go: (t: Tab) => void }) {
  const [goal, setGoal] = useState("");
  const [sc, setSc] = useState("");
  const run = () => void chromeCall({ type: "taskStart", goal, shortcutId: sc || undefined, source: "app" }).then(() => { setGoal(""); setSc(""); }).catch((e) => props.onMsg(errorText(e)));
  const { st } = props;
  return (
    <>
      <div className="card">
        <div className="row wrap">
          {st.browsers.length ? st.browsers.map((b, i) => <span key={i} className="br-pill br-pill-done">● {b.browser} · {b.mode === "ws" ? "WebSocket" : "native"}{b.version ? ` · ${b.version}` : ""}</span>) : <span className="br-pill br-pill-failed">Extension not connected</span>}
          <span className="grow" />
          {!st.browsers.length && <button className="btn btn-sm" onClick={() => props.go("setup")}>Set up the extension</button>}
        </div>
        <textarea className="input br-goal-in" rows={2} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="What should the AI do in your browser? For example: find a 2-bedroom rental under $2,000 near downtown and list the five best" aria-label="Browser task" onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && (goal.trim() || sc)) { e.preventDefault(); run(); } }} />
        <div className="row wrap">
          <select className="select" value={sc} onChange={(e) => setSc(e.target.value)} aria-label="Run a shortcut">
            <option value="">No shortcut</option>
            {st.shortcuts.map((s) => <option key={s.id} value={s.id}>/{s.name}</option>)}
          </select>
          <span className="muted small grow">{BROWSER_AIS.find((a) => a.provider === st.settings.provider)?.label ?? st.settings.provider} · {st.settings.maxTasks} at once · risky steps ask first</span>
          <button className="btn btn-primary" disabled={!goal.trim() && !sc} onClick={run}>Run in browser</button>
        </div>
      </div>
      <div className="row"><h3 className="grow">Tasks</h3>{st.tasks.some((t) => !["running", "waiting", "queued"].includes(t.status)) && <button className="btn btn-sm btn-ghost" onClick={() => void chromeCall({ type: "taskClear" })}>Clear finished</button>}</div>
      {st.tasks.length === 0 && <p className="muted">No browser tasks yet. Start one above, from AI Chat, from a schedule, from the phone, or in the extension's side panel.</p>}
      {st.tasks.map((t) => <TaskCard key={t.id} t={t} onMsg={props.onMsg} />)}
    </>
  );
}

function ShortcutsTab(props: { st: BrowserState; onMsg: (m: string) => void }) {
  const [edit, setEdit] = useState<Shortcut | null>(null);
  const save = (s: Shortcut) => void chromeCall({ type: "shortcutSave", shortcut: s }).then(() => setEdit(null)).catch((e) => props.onMsg(errorText(e)));
  return (
    <>
      <div className="card">
        <p className="muted small">Record a shortcut in the extension's side panel (Shortcuts → Record): do the task once and Omnex saves the steps. Edit them here, chain shortcuts into bigger jobs, and type its /word in any text box to run one (//word in apps with their own / commands, like Slack).</p>
        <button className="btn btn-sm" onClick={() => setEdit({ id: "", name: "", goal: "", steps: [], chain: [], created: 0, trigger: "" })}>New shortcut</button>
      </div>
      {edit && (
        <div className="card br-edit">
          <div className="row wrap">
            <input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Name" aria-label="Name" />
            <input className="input" value={edit.trigger ?? ""} onChange={(e) => setEdit({ ...edit, trigger: e.target.value })} placeholder="Slash word, e.g. invoice" aria-label="Slash word" />
          </div>
          <textarea className="input" rows={2} value={edit.goal} onChange={(e) => setEdit({ ...edit, goal: e.target.value })} placeholder="What it does, in plain words" aria-label="What it does" />
          {edit.steps.length > 0 && (
            <ol className="br-steps">
              {edit.steps.map((s, i) => (
                <li key={i} className="row">
                  <span className="br-act">{s.op ?? s.kind}</span>
                  <input className="input grow" value={s.label} onChange={(e) => setEdit({ ...edit, steps: edit.steps.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} aria-label={`Step ${i + 1}`} />
                  {s.url && <span className="muted small mono">{s.url}</span>}
                  <button className="btn btn-sm btn-ghost" onClick={() => setEdit({ ...edit, steps: edit.steps.filter((_, j) => j !== i) })}>Remove</button>
                </li>
              ))}
            </ol>
          )}
          <div className="row wrap">
            <span className="small muted">Run these first:</span>
            {props.st.shortcuts.filter((x) => x.id !== edit.id).map((x) => (
              <label key={x.id} className="small br-chip"><input type="checkbox" checked={edit.chain.includes(x.id)} onChange={(e) => setEdit({ ...edit, chain: e.target.checked ? [...edit.chain, x.id] : edit.chain.filter((c) => c !== x.id) })} /> /{x.name}</label>
            ))}
          </div>
          <div className="row"><button className="btn btn-primary btn-sm" disabled={!edit.name.trim()} onClick={() => save(edit)}>Save shortcut</button><button className="btn btn-sm btn-ghost" onClick={() => setEdit(null)}>Cancel</button></div>
        </div>
      )}
      {props.st.shortcuts.map((s) => (
        <div key={s.id} className="card row wrap">
          <span className="grow"><b>{s.name}</b>{s.trigger ? <code className="small"> /{s.trigger}</code> : null} <span className="muted small">{s.goal}{s.steps.length ? ` · ${s.steps.length} recorded steps` : ""}{s.chain.length ? ` · runs ${s.chain.length} first` : ""}</span></span>
          <button className="btn btn-sm" onClick={() => void chromeCall({ type: "taskStart", goal: "", shortcutId: s.id, source: "app" }).catch((e) => props.onMsg(errorText(e)))}>Run</button>
          <button className="btn btn-sm btn-ghost" onClick={() => setEdit(s)}>Edit</button>
          <button className="btn btn-sm btn-ghost" onClick={() => void chromeCall({ type: "shortcutDelete", id: s.id })}>Delete</button>
        </div>
      ))}
    </>
  );
}

function SchedulesTab(props: { st: BrowserState; onMsg: (m: string) => void }) {
  const blank: Schedule = { id: "", name: "", goal: "", shortcutId: null, when: { every: "daily", at: "09:00", weekday: 0 }, enabled: true, lastRun: 0 };
  const [d, setD] = useState<Schedule>(blank);
  const [w, setW] = useState<Watch>({ id: "", name: "", url: "", selector: "", everyMin: 60, enabled: true, lastCheck: 0, lastHash: "", lastText: "", lastChange: 0 });
  const err = (e: unknown) => props.onMsg(errorText(e));
  return (
    <>
      <div className="card">
        <h3>Scheduled browser tasks</h3>
        <p className="muted small">Omnex runs the task at the time you pick and opens your browser if it's closed. The result goes to the Inbox and your phone.</p>
        {props.st.schedules.map((x) => (
          <div key={x.id} className="row wrap br-row">
            <input type="checkbox" checked={x.enabled} onChange={(e) => void chromeCall({ type: "scheduleEnable", id: x.id, enabled: e.target.checked }).catch(err)} aria-label="On" />
            <span className="grow"><b>{x.name}</b> <span className="muted small">{scheduleText(x)}{x.lastRun ? ` · last ${ago(x.lastRun)}` : ""}</span></span>
            <button className="btn btn-sm" onClick={() => void chromeCall({ type: "taskStart", goal: x.goal, shortcutId: x.shortcutId ?? undefined, source: "schedule" }).catch(err)}>Run now</button>
            <button className="btn btn-sm btn-ghost" onClick={() => void chromeCall({ type: "scheduleDelete", id: x.id })}>Remove</button>
          </div>
        ))}
        <div className="row wrap">
          <input className="input" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="Name" aria-label="Schedule name" />
          <select className="select" value={d.shortcutId ?? ""} onChange={(e) => setD({ ...d, shortcutId: e.target.value || null })} aria-label="Shortcut">
            <option value="">No shortcut</option>
            {props.st.shortcuts.map((s) => <option key={s.id} value={s.id}>/{s.name}</option>)}
          </select>
          <select className="select" value={d.when.every} onChange={(e) => setD({ ...d, when: { ...d.when, every: e.target.value as When["every"] } })} aria-label="How often">
            <option value="daily">Every day</option><option value="weekdays">Weekdays</option><option value="weekly">Weekly</option>
          </select>
          {d.when.every === "weekly" && <select className="select" value={d.when.weekday} onChange={(e) => setD({ ...d, when: { ...d.when, weekday: Number(e.target.value) } })} aria-label="Day">{DAYS.map((x, i) => <option key={x} value={i}>{x}</option>)}</select>}
          <input className="input narrow" type="time" value={d.when.at} onChange={(e) => setD({ ...d, when: { ...d.when, at: e.target.value } })} aria-label="Time" />
        </div>
        <textarea className="input" rows={2} value={d.goal} onChange={(e) => setD({ ...d, goal: e.target.value })} placeholder="What to do, e.g. check my order status on the store and tell me what changed" aria-label="What to do" />
        <button className="btn btn-primary btn-sm" disabled={!d.goal.trim() && !d.shortcutId} onClick={() => void chromeCall({ type: "scheduleSave", schedule: d }).then(() => setD(blank)).catch(err)}>Add schedule</button>
      </div>
      <div className="card">
        <h3>Page watching</h3>
        <p className="muted small">Omnex checks a page in a background tab and tells you when it changes: a price drop, back in stock, a new post. Only while the browser is open.</p>
        {props.st.watches.map((x) => (
          <div key={x.id} className="row wrap br-row">
            <input type="checkbox" checked={x.enabled} onChange={(e) => void chromeCall({ type: "watchSave", watch: { ...x, enabled: e.target.checked } }).catch(err)} aria-label="On" />
            <span className="grow"><b>{x.name}</b> <span className="muted small mono">{x.url}</span><br /><span className="muted small">Every {x.everyMin} min · checked {ago(x.lastCheck)}{x.lastChange ? ` · changed ${ago(x.lastChange)}` : ""}{x.selector ? ` · only "${x.selector}"` : ""}</span></span>
            <button className="btn btn-sm btn-ghost" onClick={() => void chromeCall({ type: "watchDelete", id: x.id })}>Remove</button>
          </div>
        ))}
        <div className="row wrap">
          <input className="input" value={w.name} onChange={(e) => setW({ ...w, name: e.target.value })} placeholder="Name" aria-label="Watch name" />
          <input className="input grow" value={w.url} onChange={(e) => setW({ ...w, url: e.target.value })} placeholder="https://…" aria-label="Page address" />
          <input className="input" value={w.selector} onChange={(e) => setW({ ...w, selector: e.target.value })} placeholder="Only this part (CSS, optional)" aria-label="Part of the page" />
          <select className="select" value={w.everyMin} onChange={(e) => setW({ ...w, everyMin: Number(e.target.value) })} aria-label="How often">
            {[15, 30, 60, 180, 720, 1440].map((m) => <option key={m} value={m}>{m < 60 ? `Every ${m} min` : m === 1440 ? "Daily" : `Every ${m / 60} h`}</option>)}
          </select>
          <button className="btn btn-primary btn-sm" disabled={!w.url.trim()} onClick={() => void chromeCall({ type: "watchSave", watch: w }).then(() => setW({ ...w, id: "", name: "", url: "", selector: "" })).catch(err)}>Watch page</button>
        </div>
      </div>
    </>
  );
}

/** 5.14 (N189): Learn from pages I read. Pages stay on this PC; the home AI searches them in the project "Learned from my browsing". */
function LearnCard(props: { s: BrowserSettings; save: (next: BrowserSettings) => void; onMsg: (m: string) => void }) {
  const { s, save } = props;
  const [list, setList] = useState<LearnedPage[]>([]);
  const [site, setSite] = useState("");
  const load = useCallback(() => { void chromeCall<LearnedPage[]>({ type: "learned" }).then(setList).catch(() => {}); }, []);
  useEffect(() => {
    load();
    const un = onBrowserChanged((what) => { if (what === "learned") load(); });
    return () => { void un.then((f) => f()); };
  }, [load]);
  const forget = (what: Record<string, string>) => void chromeCall<{ removed: number }>({ type: "learnForget", ...what })
    .then((r) => { props.onMsg(r.removed ? `Forgot ${r.removed} page${r.removed === 1 ? "" : "s"}.` : "Nothing to forget."); load(); })
    .catch((e) => props.onMsg(errorText(e)));
  const sites = s.learnSites ?? [];
  const scope = s.learnScope === "all" ? "all" : "listed";
  const add = () => { const h = siteHost(site); if (h) save({ ...s, learnSites: [...sites.filter((x) => x !== h), h] }); setSite(""); };
  return (
    <div className="card">
      <h3>Learn from pages I read</h3>
      <label className="br-radio"><input type="checkbox" checked={!!s.learnPages} onChange={(e) => save({ ...s, learnPages: e.target.checked })} /> <b>Learn from pages I read</b> <span className="muted small">pages you read for 30 seconds become notes your home AI can search; they stay on this PC (off by default)</span></label>
      {s.learnPages && (
        <>
          <label className="br-radio"><input type="radio" checked={scope === "listed"} onChange={() => save({ ...s, learnScope: "listed" })} /> <b>Only sites I list</b></label>
          <label className="br-radio"><input type="radio" checked={scope === "all"} onChange={() => save({ ...s, learnScope: "all" })} /> <b>Every site except blocked ones</b></label>
          {scope === "listed" && (
            <div className="row wrap">
              {sites.map((h) => <span key={h} className="br-chip">{h} <button className="btn btn-sm btn-ghost" onClick={() => save({ ...s, learnSites: sites.filter((x) => x !== h) })} aria-label={`Stop learning from ${h}`}>×</button></span>)}
              <input className="input" value={site} onChange={(e) => setSite(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} placeholder="site.com" aria-label="Site to learn from" />
              <button className="btn btn-sm" disabled={!siteHost(site)} onClick={add}>Add</button>
            </div>
          )}
        </>
      )}
      <p className="muted small">Never private windows, pages with password or card fields, email, work, bank, health or government sites, or sites you blocked. Chat in the project "Learned from my browsing" with a home model to use them.</p>
      <div className="row"><b className="grow small">{learnedSummary(list)}</b>
        <button className="btn btn-sm btn-ghost" disabled={!list.length} onClick={() => forget({ what: "today" })}>Forget today</button>
        <button className="btn btn-sm btn-ghost" disabled={!list.length} onClick={() => void askYes("Forget every page Omnex learned from your browsing? This cannot be undone.").then((ok) => { if (ok) forget({ what: "all" }); })}>Forget everything</button>
      </div>
      {list.slice(0, 100).map((l) => (
        <div key={l.id} className="row">
          <span className="grow small" title={l.url}>{l.title || l.host} <span className="muted">· {l.host} · {ago(l.at)}</span></span>
          <button className="btn btn-sm btn-ghost" onClick={() => forget({ what: "page", url: l.url })}>Forget this page</button>
          <button className="btn btn-sm btn-ghost" onClick={() => forget({ what: "site", host: l.host })}>Forget this site</button>
        </div>
      ))}
    </div>
  );
}

function SetupTab(props: { st: BrowserState; onMsg: (m: string) => void }) {
  const { st } = props;
  const [s, setS] = useState<BrowserSettings>(st.settings);
  const [code, setCode] = useState<string | null>(null);
  const [site, setSite] = useState("");
  // 5.12 (BRW-45): while a text or number field has unsaved edits, a reload from Omnex doesn't wipe them.
  const [dirty, setDirty] = useState(false);
  useEffect(() => { if (!dirty) setS(st.settings); }, [st.settings, dirty]);
  const save = (next: BrowserSettings) => { setS(next); setDirty(false); void chromeCall({ type: "settingsSet", settings: next }).catch((e) => props.onMsg(errorText(e))); };
  const edit = (next: BrowserSettings) => { setS(next); setDirty(true); };
  const ai = BROWSER_AIS.find((a) => a.provider === s.provider) ?? BROWSER_AIS[0];
  const prof = (k: string, label: string) => (
    <label className="small br-field">{label}<input className="input" value={s.profile?.[k] ?? ""} onChange={(e) => edit({ ...s, profile: { ...s.profile, [k]: e.target.value } })} onBlur={() => dirty && save(s)} aria-label={label} /></label>
  );
  const [browser, setBrowser] = useState<"Chrome" | "Edge" | "Brave" | "Vivaldi" | "Opera">("Chrome");
  const [copied, setCopied] = useState("");
  const [done, setDone] = useState<{ folder: string; registered: string[] } | null>(null);
  const page = browser === "Edge" ? "edge://extensions" : browser === "Brave" ? "brave://extensions" : browser === "Vivaldi" ? "vivaldi://extensions" : browser === "Opera" ? "opera://extensions" : "chrome://extensions";
  const folder = done?.folder ?? st.install.folder ?? "";
  const copy = (what: string, text: string) => { void navigator.clipboard.writeText(text).then(() => { setCopied(what); window.setTimeout(() => setCopied(""), 2500); }).catch(() => props.onMsg("Couldn't copy; select the text and press Ctrl+C.")); };
  const install = () => void chromeCall<{ folder: string; registered: string[] }>({ type: "install", browser }).then((r) => setDone({ folder: r.folder, registered: r.registered })).catch((e) => props.onMsg(errorText(e)));
  const connected = st.browsers.length > 0;
  return (
    <>
      <div className="card">
        <div className="row"><h3 className="grow">Install the Omnex extension</h3>{connected ? <span className="br-pill br-pill-done">● Connected: {st.browsers.map((x) => x.browser).join(", ")}</span> : <span className="br-pill br-pill-waiting">Not connected yet</span>}</div>
        {st.install.serverError && <p className="br-bad small">{st.install.serverError}</p>}
        <p className="muted small">The extension isn't in a store, so the browser needs one manual step the first time. Omnex does the rest, and later updates arrive with Omnex by themselves.</p>
        <div className="row wrap">
          <span className="small">Browser:</span>
          {(["Chrome", "Edge", "Brave", "Vivaldi", "Opera"] as const).map((x) => <button key={x} className={"btn btn-sm" + (browser === x ? " btn-primary" : " btn-ghost")} onClick={() => setBrowser(x)}>{x}</button>)}
        </div>
        <ol className="br-steps br-guide">
          <li className={done || st.install.installed ? "br-ok" : ""}>
            <b>Copy the extension into place.</b> <button className="btn btn-sm btn-primary" onClick={install}>{done || st.install.installed ? "Install again" : "Install"}</button>
            {(done || st.install.installed) && <div className="small muted">Copied (version {st.install.version ?? st.install.shipped}){done ? ` and linked to ${done.registered.join(", ") || "no browser"}` : ""}. The folder is open in Explorer.</div>}
          </li>
          <li>
            <b>Open {browser}'s extensions page.</b> Paste this into {browser}'s address bar and press Enter (browsers only open it when you type or paste it):
            <div className="row wrap"><code className="br-copy">{page}</code><button className="btn btn-sm" onClick={() => copy("page", page)}>{copied === "page" ? "Copied ✓" : "Copy"}</button><button className="btn btn-sm btn-ghost" onClick={() => void chromeCall({ type: "openBrowser", browser }).catch((e) => props.onMsg(errorText(e)))}>Open {browser}</button></div>
          </li>
          <li><b>Turn on Developer mode</b> (the switch in the top right corner of that page).</li>
          <li>
            <b>Click Load unpacked and choose this folder</b> (paste the path into the folder box), or drag the folder from Explorer onto the page:
            <div className="row wrap"><code className="br-copy">{folder || "…"}</code><button className="btn btn-sm" disabled={!folder} onClick={() => copy("folder", folder)}>{copied === "folder" ? "Copied ✓" : "Copy path"}</button><button className="btn btn-sm btn-ghost" onClick={() => void chromeCall({ type: "openFolder" }).catch((e) => props.onMsg(errorText(e)))}>Show folder</button></div>
          </li>
          <li className={connected ? "br-ok" : ""}>
            <b>Pin Omnex</b> (the puzzle icon → pin) and open it. {connected ? <span className="br-ok-t">It's connected. You're done.</span> : <span className="muted">This turns green by itself when the extension connects.</span>}
          </li>
        </ol>
      </div>
      <div className="card">
        <h3>Connection</h3>
        {/* 5.12 (BRW-19): the extension picks its own mode, so the choice lives in its side panel. */}
        <p className="muted small">The extension connects by <b>native messaging</b> (the default: the browser starts a small Omnex helper that only the Omnex extension can use) or by a <b>local WebSocket</b> to 127.0.0.1:{st.port}. Switch in the extension's side panel → Settings → Connection. For WebSocket, get a code here and type it there within 5 minutes; five wrong tries end the code.</p>
        <div className="row wrap">
          <button className="btn btn-sm" onClick={() => void chromeCall<{ code: string }>({ type: "pairCode" }).then((r) => setCode(r.code)).catch((e) => props.onMsg(errorText(e)))}>Get a pairing code</button>
          {code && <span className="br-code mono">{code}</span>}
          {/* 5.12 (BRW-20): paired browsers keep a token for 90 days; this forgets all of them now. */}
          <button className="btn btn-sm btn-ghost" onClick={() => void chromeCall<{ removed: number }>({ type: "unpairAll" }).then((r) => props.onMsg(r.removed ? `Unpaired ${r.removed} browser${r.removed === 1 ? "" : "s"}. They need a new code to connect by WebSocket.` : "No browser was paired by WebSocket.")).catch((e) => props.onMsg(errorText(e)))}>Unpair all browsers</button>
        </div>
      </div>
      <div className="card">
        <h3>The AI that drives the browser</h3>
        <div className="row wrap">
          <select className="select" value={s.provider} onChange={(e) => { const a = BROWSER_AIS.find((x) => x.provider === e.target.value) ?? BROWSER_AIS[0]; save({ ...s, provider: a.provider, model: a.models[0].id }); }} aria-label="AI">
            {BROWSER_AIS.map((a) => <option key={a.provider} value={a.provider}>{a.label}</option>)}
          </select>
          <select className="select" value={s.model} onChange={(e) => save({ ...s, model: e.target.value })} aria-label="Model">
            {ai.models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
          <label className="small">Tasks at once <input className="input narrow" type="number" min={1} max={12} value={Number.isFinite(s.maxTasks) && s.maxTasks > 0 ? s.maxTasks : ""} onChange={(e) => edit({ ...s, maxTasks: e.target.value === "" ? 0 : Number(e.target.value) })} onBlur={() => dirty && save({ ...s, maxTasks: Math.min(12, Math.max(1, s.maxTasks || 1)) })} /></label>
        </div>
        <p className="muted small">Only Claude or ChatGPT drive the browser. Screenshots are sent only when text isn't enough. Tasks waiting for you don't count toward "at once", and they stop after 4 hours without an answer.</p>
        <div className="row wrap">
          <span className="small">Private details on pages (emails, phone numbers, ID numbers):</span>
          {/* 5.12 (BRW-01): the browser's own consent for the privacy firewall. */}
          <select className="select" value={s.privacy ?? "redact"} onChange={(e) => save({ ...s, privacy: e.target.value as BrowserSettings["privacy"] })} aria-label="Private details">
            <option value="redact">Hide them from the AI (placeholders; Omnex fills them back in)</option>
            <option value="allow">Send them as they are</option>
          </select>
        </div>
        <label className="br-radio"><input type="checkbox" checked={s.closeTabs ?? true} onChange={(e) => save({ ...s, closeTabs: e.target.checked })} /> <b>Close a task's tabs when it ends</b> <span className="muted small">tabs the task opened; never a tab you started it in</span></label>
      </div>
      <div className="card">
        <h3>Sign-ins</h3>
        {([["me", "I sign in", "The task waits; you sign in in the Omnex tab and press Continue."], ["chrome", "The browser fills it", "Omnex selects the field; you pick your saved login in the browser's list."], ["manager", "My password manager fills it", "1Password, Bitwarden or another manager fills the login when you ask it."]] as const).map(([id, label, note]) => (
          <label key={id} className="br-radio"><input type="radio" checked={s.signIn === id} onChange={() => save({ ...s, signIn: id })} /> <b>{label}</b> <span className="muted small">{note}</span></label>
        ))}
        {s.signIn === "manager" && (
          <label className="small br-field">Your password manager's fill shortcut (shown on the sign-in card)<input className="input" value={s.passwordManager ?? ""} onChange={(e) => edit({ ...s, passwordManager: e.target.value })} onBlur={() => dirty && save(s)} placeholder="e.g. Ctrl+Shift+L" aria-label="Password manager shortcut" /></label>
        )}
        <p className="muted small">The AI never sees or types a password, card number or one-time code.</p>
      </div>
      <div className="card">
        <h3>Blocked sites</h3>
        <p className="muted small">These stay off-limits until you allow a site one by one: {st.kinds.map((k) => k.label).join(", ")}. Purchases always show the item, total and card before you approve.</p>
        <div className="row wrap">
          {s.allowed.map((h) => <span key={h} className="br-chip">✓ {h} <button className="btn btn-sm btn-ghost" onClick={() => save({ ...s, allowed: s.allowed.filter((x) => x !== h) })} aria-label={`Remove ${h}`}>×</button></span>)}
          {s.blocked.map((h) => <span key={h} className="br-chip br-bad">⦸ {h} <button className="btn btn-sm btn-ghost" onClick={() => save({ ...s, blocked: s.blocked.filter((x) => x !== h) })} aria-label={`Remove ${h}`}>×</button></span>)}
        </div>
        <div className="row wrap">
          <input className="input" value={site} onChange={(e) => setSite(e.target.value)} placeholder="site.com" aria-label="Site" />
          <button className="btn btn-sm" disabled={!site.trim()} onClick={() => { save({ ...s, allowed: [...s.allowed, site.trim()] }); setSite(""); }}>Allow</button>
          <button className="btn btn-sm" disabled={!site.trim()} onClick={() => { save({ ...s, blocked: [...s.blocked, site.trim()] }); setSite(""); }}>Block</button>
        </div>
      </div>
      <LearnCard s={s} save={save} onMsg={props.onMsg} />
      <div className="card">
        <h3>More</h3>
        <label className="br-radio"><input type="checkbox" checked={s.codeTools} onChange={(e) => save({ ...s, codeTools: e.target.checked })} /> <b>Browser tools for Code sessions</b> <span className="muted small">Claude Code and Codex can open your app, click through it and read console and network logs</span></label>
        <label className="br-radio"><input type="checkbox" checked={s.memory} onChange={(e) => save({ ...s, memory: e.target.checked })} /> <b>Browsing memory</b> <span className="muted small">pages you read for 30 seconds are listed in Memory, one per page, switched off for chats until you turn one on; never blocked kinds of sites (off by default)</span></label>
        <div className="row wrap">
          <span className="small">Voice in the side panel:</span>
          {([["ptt", "Push-to-talk"], ["talk", "Talk and hear back"], ["off", "Typing only"]] as const).map(([id, label]) => <label key={id} className="br-radio small"><input type="radio" checked={s.voice === id} onChange={() => save({ ...s, voice: id })} /> {label}</label>)}
        </div>
        <h4>Form profile</h4>
        <p className="muted small">Fill form from my info uses these. Never passwords or card numbers.</p>
        <div className="br-grid">{prof("name", "Full name")}{prof("givenName", "First name")}{prof("familyName", "Last name")}{prof("email", "Email")}{prof("phone", "Phone")}{prof("organization", "Company")}{prof("jobTitle", "Job title")}{prof("address1", "Street address")}{prof("address2", "Apartment, suite")}{prof("city", "City")}{prof("state", "State")}{prof("postalCode", "ZIP / postal code")}{prof("country", "Country")}{prof("website", "Website")}</div>
      </div>
    </>
  );
}

export function BrowserPage() {
  const [tab, setTab] = useState<Tab>("tasks");
  const [st, setSt] = useState<BrowserState | null>(null);
  const [msg, setMsg] = useState("");
  const load = useCallback(() => { void chromeCall<BrowserState>({ type: "state" }).then(setSt).catch((e) => setMsg(errorText(e))); }, []);
  useEffect(() => {
    load();
    const un = onBrowserChanged((what, data) => {
      if (what === "task" && data) {
        const t = data as BrowserTask;
        setSt((cur) => (cur ? { ...cur, tasks: cur.tasks.some((x) => x.id === t.id) ? cur.tasks.map((x) => (x.id === t.id ? t : x)) : [t, ...cur.tasks] } : cur));
      } else load();
    });
    const refresh = () => load();
    window.addEventListener("omnex:refresh-all", refresh);
    return () => { void un.then((f) => f()); window.removeEventListener("omnex:refresh-all", refresh); };
  }, [load]);
  const waiting = st?.tasks.filter((t) => t.status === "waiting").length ?? 0;
  return (
    <div className="page browser-page pc-page">
      <div className="row br-head">
        <h2 className="grow">Browser</h2>
        <div className="br-tabs" role="tablist" aria-label="Browser">
        {(["tasks", "shortcuts", "schedules", "setup"] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={"btn btn-sm" + (tab === t ? " btn-primary on" : " btn-ghost")} onClick={() => setTab(t)}>
            {t === "tasks" ? `Tasks${waiting ? ` (${waiting} need you)` : ""}` : t === "shortcuts" ? "Shortcuts" : t === "schedules" ? "Schedules & watching" : "Setup"}
          </button>
        ))}
        </div>
      </div>
      {msg && <p className="small muted" role="status">{msg} <button className="btn btn-sm btn-ghost" onClick={() => setMsg("")}>×</button></p>}
      {!st ? <p className="muted">Loading…</p> : tab === "tasks" ? <TasksTab st={st} onMsg={setMsg} go={setTab} /> : tab === "shortcuts" ? <ShortcutsTab st={st} onMsg={setMsg} /> : tab === "schedules" ? <SchedulesTab st={st} onMsg={setMsg} /> : <SetupTab st={st} onMsg={setMsg} />}
    </div>
  );
}
