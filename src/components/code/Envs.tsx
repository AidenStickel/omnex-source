// 5.10 (N154, N155): environments — the sidebar list (five styles), the environment menu, the
// Choose environment picker, New environment (local folders only: pick or create one, name it,
// choose where on the PC) and bringing environments in from Claude Code / Codex and out again.
import { useEffect, useState } from "react";
import { PlaceTag } from "./HomeAi";
import { placeOf } from "../../lib/homeAi";
import { ago, codeCall, isLiveOutside, stateOf, type Environment, type ExternalSession, type Host, type Session, type Snapshot } from "../../lib/code";
import "../../livesync.css";
import type { DialogStyle, EnvStyle, PickerPlace } from "../../lib/looks";
import { errorText } from "../../lib/api";
import { Ico } from "./Ico";

const dotOf = (s: Session) => {
  const st = stateOf(s);
  return st === "need" ? "need" : st === "run" ? "run" : st === "fail" ? "fail" : "idle";
};
export const Dot = ({ s }: { s: Session }) => <i className={"cx-dot cx-" + dotOf(s)} title={{ need: "Needs you", run: "Running", fail: "Failed", idle: "Idle" }[dotOf(s)]} />;
const envDot = (ss: Session[]) => (ss.some((s) => stateOf(s) === "need") ? "need" : ss.some((s) => stateOf(s) === "run") ? "run" : "idle");
export const SrcBadge = ({ e }: { e: Environment }) =>
  e.source === "claude" || e.source === "codex" ? <span className="cx-src" title={`Synced from ${e.source === "codex" ? "Codex" : "Claude Code"}`}>{e.source === "codex" ? "Codex" : "Claude Code"}</span> : null;

export interface EnvActions {
  pick: (envId: string) => void;
  open: (sessionId: string) => void;
  menu: (e: Environment, action: string) => void;
  adopt: (e: Environment, x: ExternalSession) => void;
}

function EnvMenuButton(props: { e: Environment; act: EnvActions; host: Host }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const c = () => setOpen(false);
    window.addEventListener("click", c);
    return () => window.removeEventListener("click", c);
  }, [open]);
  const local = props.host === "local";
  const items: [string, string, string, boolean][] = [
    ["folder", "Open folder", "open", local],
    ["edit", "Edit environment…", "edit", true],
    ["play", "Run and test settings…", "commands", true],
    ["docs", "Instructions (CLAUDE.md and AGENTS.md)…", "instructions", true],
    ["plug", "Skills and connectors…", "tools", true],
    ["exp", "Export environment file…", "export", local],
    ["code", "Use in Claude Code", "useclaude", local],
    ["code", "Use in Codex", "usecodex", local],
    ["pin", props.e.pinned ? "Unpin" : "Pin", "pin", true],
    ["x", "Delete finished sessions…", "deleteFinished", true],
    ["x", "Remove from Omnex", "remove", true],
  ];
  return (
    <span className="cx-envmenu" onClick={(ev) => ev.stopPropagation()}>
      <button className="cx-ib cx-sm" onClick={() => setOpen((o) => !o)} title="More" aria-label={`More for ${props.e.name}`} aria-expanded={open}><Ico n="more" s={15} /></button>
      {open && (
        <div className="cx-pop cx-envpop" role="menu">
          {items.filter((i) => i[3]).map(([ic, t, a]) => (
            <button key={a} role="menuitem" onClick={() => { setOpen(false); props.act.menu(props.e, a); }}><Ico n={ic} s={14} />{t}</button>
          ))}
        </div>
      )}
    </span>
  );
}

function SessRow(props: { s: Session; on: boolean; cls?: string; open: (id: string) => void }) {
  const s = props.s;
  return (
    <button className={"cx-sess" + (props.cls ? " " + props.cls : "") + (props.on ? " cx-on" : "")} onClick={() => props.open(s.id)} title={`${s.title} · ${s.agent === "codex" ? "Codex" : "Claude Code"}${s.waiting ? " · " + s.waiting : ""}`}>
      <Dot s={s} />
      <span className="cx-st">{s.title}</span>
      {isLiveOutside(s) && <span className="cx-live" title={`Being written in ${s.origin === "codex" ? "Codex" : "Claude Code"} right now; it updates here live`}>Live</span>}
      {s.pr && <Ico n="pr" s={13} />}
      <PlaceTag place={placeOf(s)} model={s.homeAi?.model} />
      <span className="cx-ago">{s.finished ? s.finished === "handedOff" ? "moved" : s.finished : ago(s.updatedAt)}</span>
    </button>
  );
}

/** Claude Code / Codex sessions in this environment that aren't in Omnex yet (kept in sync). */
function External(props: { e: Environment; host: Host; act: EnvActions }) {
  const [list, setList] = useState<ExternalSession[] | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setList(null);
    if (!props.e.keepSync) return;
    const load = () => void codeCall<ExternalSession[]>({ type: "external", envId: props.e.id }, props.host).then(setList).catch(() => setList([]));
    load();
    // 5.11: sessions being written right now are followed in by themselves; the rest refresh here.
    const t = window.setInterval(load, 30_000);
    return () => window.clearInterval(t);
  }, [props.e.id, props.e.keepSync, props.host]);
  if (!list?.length) return null;
  return (
    <div className="cx-ext">
      <button className="cx-cap cx-row cx-ext-h" onClick={() => setOpen((o) => !o)}>
        Also in Claude Code and Codex <span className="cx-cnt">{list.length}</span><Ico n={open ? "chevD" : "chevR"} s={12} />
      </button>
      {open && list.slice(0, 15).map((x) => (
        <button key={x.sessionId} className="cx-sess cx-ext-row" onClick={() => props.act.adopt(props.e, x)} title="Bring it into Omnex and continue it here">
          <span className="cx-src">{x.tool === "codex" ? "Codex" : "Claude"}</span>
          <span className="cx-st">{x.title}</span>
          {x.live && <span className="cx-live" title="Being written right now">Live</span>}
          <span className="cx-ago">{ago(x.at)}</span>
        </button>
      ))}
    </div>
  );
}

interface EnvListProps { style: EnvStyle; dense?: boolean; snap: Snapshot; envId: string | null; sessionId: string | null; act: EnvActions; host: Host }

/** The environment list, plus (5.12) sessions whose environment was removed, under "Other". */
export function EnvList(props: EnvListProps) {
  const ids = new Set(props.snap.envs.map((e) => e.id));
  const other = props.snap.sessions.filter((s) => !ids.has(s.envId));
  return (
    <>
      <EnvListBody {...props} />
      {other.length > 0 && (
        <div className="cx-eg">
          <div className="cx-cap cx-row" title="Sessions whose environment was removed from Omnex">Other</div>
          {other.map((s) => <SessRow key={s.id} s={s} on={s.id === props.sessionId} open={props.act.open} />)}
        </div>
      )}
    </>
  );
}

function EnvListBody(props: EnvListProps) {
  const { envs, sessions } = props.snap;
  const [closed, setClosed] = useState<string[]>([]);
  const of = (e: Environment) => sessions.filter((s) => s.envId === e.id);
  const toggle = (id: string) => setClosed((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  if (!envs.length) {
    return <p className="cx-empty cx-pad">No environments yet. Add a folder with New environment, or import what Claude Code and Codex already use.</p>;
  }
  const cur = envs.find((e) => e.id === props.envId) ?? envs[0];
  const sess = (e: Environment, cls?: string) => {
    const ss = of(e);
    return ss.length ? ss.map((s) => <SessRow key={s.id} s={s} on={s.id === props.sessionId} cls={cls} open={props.act.open} />) : <p className="cx-empty">No sessions yet</p>;
  };
  switch (props.style) {
    case "groups": {
      const pinned = envs.filter((e) => e.pinned);
      return (
        <>
          {pinned.length > 0 && <div className="cx-cap cx-row">Pinned</div>}
          {pinned.map((e) => (
            <button key={"p" + e.id} className="cx-pinrow" onClick={() => props.act.pick(e.id)}><Ico n="code" s={15} /><span>{e.name}</span><Ico n="chevR" s={13} /></button>
          ))}
          {envs.map((e) => {
            const c = closed.includes(e.id);
            return (
              <div className="cx-eg" key={e.id}>
                <div className="cx-eg-h">
                  <button className="cx-eg-n" onClick={() => { toggle(e.id); props.act.pick(e.id); }}><span>{e.name}</span><Ico n={c ? "chevR" : "chevD"} s={13} /></button>
                  <SrcBadge e={e} />
                  <EnvMenuButton e={e} act={props.act} host={props.host} />
                </div>
                {!c && sess(e)}
                {!c && e.id === props.envId && <External e={e} host={props.host} act={props.act} />}
              </div>
            );
          })}
        </>
      );
    }
    case "cards":
      return (
        <>
          {envs.map((e) => {
            const open = e.id === cur.id;
            const ss = of(e);
            return (
              <div className={"cx-ecard" + (open ? " cx-on" : "")} key={e.id}>
                <button className="cx-ec-h" onClick={() => props.act.pick(e.id)}>
                  <span className="cx-ec-ic"><Ico n="laptop" /></span>
                  <span className="cx-ec-t"><b>{e.name}</b><small>{e.folders[0] ?? "No folder"}</small></span>
                  {e.pinned && <Ico n="pin" s={13} />}
                </button>
                <div className="cx-ec-m">
                  <span>{ss.length} session{ss.length === 1 ? "" : "s"}</span>
                  <SrcBadge e={e} />
                  <EnvMenuButton e={e} act={props.act} host={props.host} />
                </div>
                {open && sess(e)}
                {open && <External e={e} host={props.host} act={props.act} />}
              </div>
            );
          })}
        </>
      );
    case "dots":
      return (
        <>
          {envs.map((e) => {
            const open = e.id === cur.id;
            const ss = of(e);
            return (
              <div key={e.id}>
                <div className="cx-drow-w">
                  <button className={"cx-drow" + (open ? " cx-on" : "")} onClick={() => props.act.pick(e.id)}>
                    <i className={"cx-dot cx-" + envDot(ss)} />
                    <span className="cx-dn">{e.name}{props.dense && <small>{e.folders[0]}</small>}</span>
                    {e.pinned && <Ico n="pin" s={12} />}
                    <span className="cx-cnt">{ss.length}</span>
                  </button>
                  <EnvMenuButton e={e} act={props.act} host={props.host} />
                </div>
                {open && <div className="cx-subl">{sess(e, "cx-ind")}<External e={e} host={props.host} act={props.act} /></div>}
              </div>
            );
          })}
        </>
      );
    case "tree":
      return (
        <>
          {envs.map((e) => {
            const c = closed.includes(e.id);
            return (
              <div className="cx-tr" key={e.id}>
                <div className="cx-tr-h">
                  <button className="cx-tr-n" onClick={() => { toggle(e.id); props.act.pick(e.id); }}><Ico n={c ? "chevR" : "chevD"} s={12} /><Ico n="folder" s={15} /><span>{e.name}</span></button>
                  <SrcBadge e={e} />
                  <EnvMenuButton e={e} act={props.act} host={props.host} />
                </div>
                {!c && <div className="cx-tr-k">{sess(e, "cx-leaf")}{e.id === props.envId && <External e={e} host={props.host} act={props.act} />}</div>}
              </div>
            );
          })}
        </>
      );
    default:
      return (
        <>
          <div className="cx-split-top">
            <div className="cx-cap">Environments</div>
            {envs.map((e) => (
              <div className="cx-srow-w" key={e.id}>
                <button className={"cx-srow" + (e.id === cur.id ? " cx-on" : "")} onClick={() => props.act.pick(e.id)} title={e.folders.join("\n")}>
                  <i className={"cx-dot cx-" + envDot(of(e))} />
                  <span>{e.name}</span>
                  {e.pinned && <Ico n="pin" s={12} />}
                  <span className="cx-cnt">{of(e).length}</span>
                </button>
                <EnvMenuButton e={e} act={props.act} host={props.host} />
              </div>
            ))}
          </div>
          <div className="cx-split-div" />
          <div className="cx-split-bot">
            <div className="cx-cap cx-row">Sessions in {cur.name}<SrcBadge e={cur} /></div>
            {of(cur).length ? sess(cur) : <p className="cx-empty">No sessions yet. Start one with New session.</p>}
            <External e={cur} host={props.host} act={props.act} />
          </div>
        </>
      );
  }
}

/** "Synced from Claude Code": what Omnex added by itself, with Review and Undo. */
export function SyncBanner(props: { snap: Snapshot; host: Host; onReview: () => void; reload: () => void }) {
  const a = props.snap.added;
  if (!a.length) return null;
  const from = a.every((x) => x.source === "codex") ? "Codex" : a.every((x) => x.source === "claude") ? "Claude Code" : "Claude Code and Codex";
  return (
    <div className="cx-banner" role="status">
      <Ico n="imp" s={15} />
      <div>
        <b>Synced from {from}</b>
        <span>{a.length === 1 ? `${a[0].name} and its sessions were added.` : `${a.map((x) => x.name).slice(0, 3).join(", ")}${a.length > 3 ? ` and ${a.length - 3} more` : ""} were added.`} Omnex keeps them in step.</span>
        <div className="cx-bn-a">
          <button onClick={props.onReview}>Review</button>
          <button onClick={() => void Promise.all(a.map((x) => codeCall({ type: "undoAdded", id: x.id }, props.host))).then(() => codeCall({ type: "dismissAdded" }, props.host)).finally(props.reload)}>Undo</button>
        </div>
      </div>
      <button className="cx-ib cx-sm" onClick={() => void codeCall({ type: "dismissAdded" }, props.host).finally(props.reload)} title="Dismiss" aria-label="Dismiss"><Ico n="x" s={13} /></button>
    </div>
  );
}

/** Choose environment: recent ones with a check, then search, This computer, Import and New. */
export function EnvPicker(props: { place: PickerPlace; snap: Snapshot; envId: string | null; onPick: (id: string) => void; onNew: () => void; onImport: () => void; big?: boolean }) {
  const [stage, setStage] = useState(0);
  const [q, setQ] = useState("");
  const cur = props.snap.envs.find((e) => e.id === props.envId);
  useEffect(() => {
    if (!stage) return;
    const c = () => setStage(0);
    window.addEventListener("click", c);
    return () => window.removeEventListener("click", c);
  }, [stage]);
  const recent = [...props.snap.envs].sort((a, b) => b.lastUsed - a.lastUsed).slice(0, 3);
  const list = props.snap.envs.filter((e) => !q || e.name.toLowerCase().includes(q.toLowerCase()) || e.folders.some((f) => f.toLowerCase().includes(q.toLowerCase())));
  const pick = (id: string) => { props.onPick(id); setStage(0); };
  return (
    <span className={"cx-pk-anchor cx-pa-" + props.place} onClick={(e) => e.stopPropagation()}>
      <button className={"cx-chip cx-envchip" + (props.big ? " cx-big" : "") + (stage ? " cx-on" : "")} onClick={() => { setStage(stage ? 0 : 1); setQ(""); }} aria-expanded={!!stage} title="Choose environment">
        <Ico n="laptop" s={props.big ? 17 : 14} />
        <span>{cur?.name ?? "Choose environment"}</span>
        <Ico n="chevD" s={13} />
      </button>
      {stage > 0 && (
        <div className="cx-pk-wrap">
          <div className="cx-pk">
            {recent.map((e) => (
              <button key={e.id} className="cx-pk-r" onClick={() => pick(e.id)}><Ico n="laptop" s={15} /><span>{e.name}</span>{e.id === props.envId && <Ico n="check" s={15} />}</button>
            ))}
            <button className="cx-pk-choose" onClick={() => setStage(stage === 2 ? 1 : 2)}>Choose environment <Ico n={stage === 2 ? "chevU" : "chevD"} s={13} /></button>
          </div>
          {stage === 2 && (
            <div className="cx-pk2">
              <input autoFocus placeholder="Search environments" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search environments" />
              <div className="cx-cap">Local</div>
              {list.map((e) => (
                <button key={e.id} className="cx-pk-r" onClick={() => pick(e.id)}><span>{e.name}<small>{e.folders[0] ?? "No folder"}</small></span><SrcBadge e={e} />{e.id === props.envId && <Ico n="check" s={15} />}</button>
              ))}
              {!list.length && <p className="cx-m cx-pad">No environment matches.</p>}
              <hr />
              <button className="cx-pk-r cx-add" onClick={() => { setStage(0); props.onImport(); }}><Ico n="imp" s={15} /><span>Import from Claude Code or Codex</span></button>
              <button className="cx-pk-r cx-add" onClick={() => { setStage(0); props.onNew(); }}><Ico n="plus" s={15} /><span>New environment</span></button>
            </div>
          )}
        </div>
      )}
    </span>
  );
}

const PARENT_KEY = "omnex.envParent";

/** New / edit environment. Local folders only: add existing folders or create one (name + where). */
export function EnvDialog(props: { style: DialogStyle; dense?: boolean; host: Host; edit?: Environment | null; onClose: () => void; onSaved: (e: Environment) => void }) {
  const ed = props.edit;
  const [name, setName] = useState(ed?.name ?? "");
  const [folders, setFolders] = useState<string[]>(ed?.folders ?? []);
  const [vars, setVars] = useState(ed?.vars ?? []);
  const [worktrees, setWorktrees] = useState(ed?.worktrees ?? true);
  const [adding, setAdding] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [loc, setLoc] = useState(() => { try { return localStorage.getItem(PARENT_KEY) ?? ""; } catch { return ""; } });
  const [varsOpen, setVarsOpen] = useState(!!ed?.vars.length);
  const [step, setStep] = useState(1);
  const [err, setErr] = useState<string | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const local = props.host === "local";
  useEffect(() => {
    void codeCall<Snapshot>({ type: "state" }, props.host).then((s) => {
      const fs = [...s.envs.flatMap((e) => e.folders), ...s.detected.map((d) => d.path)];
      setRecent([...new Set(fs)].slice(0, 6));
      if (!loc && fs[0]) setLoc(fs[0].replace(/[\\/][^\\/]+[\\/]?$/, ""));
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const addFolder = (f: string) => {
    setFolders((x) => (x.includes(f) ? x : [...x, f]));
    setAdding(false);
    if (!name.trim()) setName(f.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "");
  };
  const choose = (purpose: "folder" | "location") =>
    void codeCall<{ path: string | null }>({ type: "folderPick", purpose }).then((r) => {
      if (!r.path) return;
      if (purpose === "folder") addFolder(r.path);
      else setLoc(r.path);
    }).catch((e) => setErr(errorText(e)));
  const make = () => {
    setErr(null);
    void codeCall<{ path: string }>({ type: "folderCreate", parent: loc, name: newName || name || "My app" }, props.host)
      .then((r) => {
        addFolder(r.path);
        setCreating(false);
        try { localStorage.setItem(PARENT_KEY, loc); } catch { /* storage unavailable */ }
      })
      .catch((e) => setErr(errorText(e)));
  };
  const save = () => {
    setErr(null);
    const env = { ...(ed ?? {}), id: ed?.id ?? "", name, folders, vars, worktrees, pinned: ed?.pinned ?? false, source: ed?.source ?? "omnex", keepSync: ed?.keepSync ?? true };
    void codeCall<Environment>({ type: "envSave", env }, props.host).then(props.onSaved).catch((e) => setErr(errorText(e)));
  };
  const ok = name.trim().length > 0;
  const nameBlock = (
    <>
      <label className="cx-lab" htmlFor="cx-env-name">Name</label>
      <div className="cx-inp"><Ico n="laptop" s={15} /><input id="cx-env-name" autoFocus placeholder="My app" value={name} onChange={(e) => { setName(e.target.value); if (!creating) setNewName(e.target.value); }} /></div>
    </>
  );
  const folderBlock = (
    <>
      <div className="cx-fl-h">
        <label className="cx-lab">Folders <span className="cx-m">(optional)</span></label>
        <span className="cx-add-anchor">
          <button className="cx-btn cx-sm" onClick={() => setAdding((a) => !a)} aria-expanded={adding}><Ico n="plus" s={13} /> Add</button>
          {adding && (
            <div className="cx-pop cx-addpop" role="menu">
              {recent.filter((f) => !folders.includes(f)).map((f) => (
                <button key={f} onClick={() => addFolder(f)}>{f.split(/[\\/]/).pop()}<small>{f}</small></button>
              ))}
              {recent.length > 0 && <hr />}
              {local && <button onClick={() => { setAdding(false); choose("folder"); }}><Ico n="folder" s={14} /> Choose…</button>}
            </div>
          )}
        </span>
      </div>
      {folders.map((f, i) => (
        <div className="cx-frow" key={f}><Ico n="folder" s={14} /><code>{f}</code><button className="cx-ib cx-sm" onClick={() => setFolders((x) => x.filter((_, j) => j !== i))} aria-label={`Remove ${f}`}><Ico n="x" s={13} /></button></div>
      ))}
      {creating ? (
        <div className="cx-mk">
          <div className="cx-mk-h"><b>Create a new folder</b><button className="cx-ib cx-sm" onClick={() => setCreating(false)} aria-label="Close"><Ico n="x" s={13} /></button></div>
          <label className="cx-lab cx-sm" htmlFor="cx-new-folder">Folder name</label>
          <input id="cx-new-folder" className="cx-in" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="My app" />
          <label className="cx-lab cx-sm" htmlFor="cx-new-loc">Where on your PC</label>
          <div className="cx-loc">
            <input id="cx-new-loc" className="cx-in cx-mono" value={loc} onChange={(e) => setLoc(e.target.value)} placeholder="C:\Users\you\Projects" />
            {local && <button className="cx-btn cx-sm" onClick={() => choose("location")}>Browse…</button>}
          </div>
          <p className="cx-m cx-sm">Creates <code>{(loc || "…").replace(/[\\/]$/, "") + (loc.includes("/") && !loc.includes("\\") ? "/" : "\\") + (newName || name || "My app")}</code></p>
          <button className="cx-btn cx-sm cx-pri" disabled={!loc.trim()} onClick={make}>Create folder</button>
        </div>
      ) : (
        <div className="cx-drop">Add a folder, or <a role="button" tabIndex={0} onClick={() => { setCreating(true); setNewName(newName || name); }} onKeyDown={(e) => { if (e.key === "Enter") setCreating(true); }}>create one</a>.</div>
      )}
      <label className="cx-tgl"><input type="checkbox" checked={worktrees} onChange={(e) => setWorktrees(e.target.checked)} /><span><b>A worktree for every session</b><small>Each session works on its own branch in .omnex/worktrees, so parallel agents never clash (git folders only). You can turn it off per session.</small></span></label>
    </>
  );
  const varsBlock = (
    <>
      <button className="cx-varrow" onClick={() => setVarsOpen((o) => !o)} aria-expanded={varsOpen}>
        <span><b>Environment variables</b><small>{vars.length ? vars.map((v) => v.key).filter(Boolean).join(", ") : "None for this environment"}</small></span>
        <Ico n={varsOpen ? "chevD" : "chevR"} s={15} />
      </button>
      {varsOpen && !local && <p className="cx-m cx-sm cx-pad">5.12: variables and their values stay on the server PC; edit them there.</p>}
      {varsOpen && local && (
        <div className="cx-vars">
          {vars.map((v, i) => (
            <div className="cx-var" key={i}>
              <input className="cx-in cx-mono" value={v.key} placeholder="NAME" aria-label="Variable name" onChange={(e) => setVars((x) => x.map((y, j) => (j === i ? { ...y, key: e.target.value } : y)))} />
              <span>=</span>
              <input className="cx-in cx-mono" value={v.value} placeholder="value" aria-label="Variable value" onChange={(e) => setVars((x) => x.map((y, j) => (j === i ? { ...y, value: e.target.value } : y)))} />
              <button className="cx-ib cx-sm" onClick={() => setVars((x) => x.filter((_, j) => j !== i))} aria-label="Remove variable"><Ico n="x" s={13} /></button>
            </div>
          ))}
          <button className="cx-btn cx-sm" onClick={() => setVars((x) => [...x, { key: "", value: "" }])}><Ico n="plus" s={13} /> Add variable</button>
          <p className="cx-m cx-sm">Stored on this PC only. Values never sync and are left out of exported files.</p>
        </div>
      )}
    </>
  );
  const head = (
    <>
      <div className="cx-dlg-hd"><b>{ed ? "Edit environment" : "New environment"}</b><button className="cx-ib" onClick={props.onClose} aria-label="Close"><Ico n="x" /></button></div>
      <div className="cx-tabs"><span className="cx-on">Local</span></div>
    </>
  );
  const wizard = props.style === "wizard";
  return (
    <>
      <div className="cx-scrim" onClick={props.onClose} />
      <div className={`cx-dlg cx-${props.style}${props.dense ? " cx-compact" : ""}`} role="dialog" aria-label={ed ? "Edit environment" : "New environment"}>
        {head}
        {wizard && (
          <div className="cx-steps">
            {["Name", "Folders", "Variables"].map((s, i) => (
              <span key={s} className={i + 1 === step ? "cx-on" : i + 1 < step ? "cx-done" : ""}><i>{i + 1 < step ? <Ico n="check" s={11} /> : i + 1}</i>{s}</span>
            ))}
          </div>
        )}
        <div className="cx-dlg-b">
          {(!wizard || step === 1) && nameBlock}
          {wizard && step === 1 && <p className="cx-m cx-sm">A local environment is one or more folders on this PC that agents work in.</p>}
          {(!wizard || step === 2) && folderBlock}
          {(!wizard || step === 3) && varsBlock}
          {err && <p className="cx-err" role="alert">{err}</p>}
        </div>
        <div className="cx-dlg-f">
          {wizard ? (
            <>
              <span className="cx-m cx-sm">Step {step} of 3</span>
              <span className="cx-sp" />
              {step > 1 ? <button className="cx-btn" onClick={() => setStep(step - 1)}>Back</button> : <button className="cx-btn" onClick={props.onClose}>Cancel</button>}
              {step < 3 ? <button className="cx-btn cx-pri" disabled={!ok} onClick={() => setStep(step + 1)}>Next</button> : <button className="cx-btn cx-pri" disabled={!ok} onClick={save}>{ed ? "Save" : "Create environment"}</button>}
            </>
          ) : (
            <>
              <button className="cx-btn" onClick={props.onClose}>Cancel</button>
              <button className="cx-btn cx-pri" disabled={!ok} onClick={save}>{ed ? "Save" : "Create environment"}</button>
            </>
          )}
        </div>
      </div>
    </>
  );
}

/** Bring environments in from Claude Code / Codex (with Keep in sync), or out to a file / the CLIs. */
export function ImportDialog(props: { style: DialogStyle; host: Host; snap: Snapshot; onClose: () => void; onDone: (msg: string) => void }) {
  const det = props.snap.detected;
  const [pick, setPick] = useState<string[]>(() => det.slice(0, 3).map((d) => d.path));
  const [keep, setKeep] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const local = props.host === "local";
  const style = props.style === "sheet" || props.style === "drawer" ? props.style : "modal";
  return (
    <>
      <div className="cx-scrim" onClick={props.onClose} />
      <div className={`cx-dlg cx-${style} cx-imp`} role="dialog" aria-label="Bring environments into Omnex">
        <div className="cx-dlg-hd"><b>Bring environments into Omnex</b><button className="cx-ib" onClick={props.onClose} aria-label="Close"><Ico n="x" /></button></div>
        <div className="cx-dlg-b">
          {det.length ? (
            <p className="cx-m">Omnex found these folders in Claude Code and Codex. Imported environments keep their sessions, and new ones sync in by themselves.</p>
          ) : (
            <p className="cx-m">Every folder Claude Code and Codex use is already in Omnex.</p>
          )}
          {det.map((d) => (
            <label className="cx-det" key={d.path}>
              <input type="checkbox" checked={pick.includes(d.path)} onChange={() => setPick((p) => (p.includes(d.path) ? p.filter((x) => x !== d.path) : [...p, d.path]))} />
              <span><b>{d.name}</b><code>{d.path}</code><small className="cx-m">Last used {ago(d.lastUsed)} ago</small></span>
              <span className="cx-src">{d.from}</span>
              <span className="cx-cnt">{d.sessions} session{d.sessions === 1 ? "" : "s"}</span>
            </label>
          ))}
          {det.length > 0 && (
            <label className="cx-tgl"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /><span><b>Keep in sync</b><small>New sessions from Claude Code or Codex in these folders appear here by themselves.</small></span></label>
          )}
          {local && (
            <>
              <div className="cx-cap">From a file</div>
              <button className="cx-btn cx-sm" onClick={() => void codeCall<{ env: Environment | null }>({ type: "envImportFile" }).then((r) => { if (r.env) props.onDone(`Imported ${r.env.name}`); }).catch((e) => setErr(errorText(e)))}><Ico n="imp" s={13} /> Open an environment file…</button>
              <div className="cx-cap">Export</div>
              <p className="cx-m cx-sm">Use an Omnex environment in Claude Code or Codex: Omnex writes CLAUDE.md and AGENTS.md from its instructions and opens the CLI there, or saves an environment file you can import on another PC.</p>
              <div className="cx-exrow">
                {props.snap.envs.slice(0, 6).map((e) => (
                  <button key={e.id} className="cx-btn cx-sm" onClick={() => void codeCall<{ path: string | null }>({ type: "envExport", id: e.id }).then((r) => { if (r.path) props.onDone(`Saved ${r.path}`); }).catch((x) => setErr(errorText(x)))}><Ico n="exp" s={13} /> {e.name}</button>
                ))}
              </div>
            </>
          )}
          {err && <p className="cx-err" role="alert">{err}</p>}
        </div>
        <div className="cx-dlg-f">
          <button className="cx-btn" onClick={props.onClose}>Close</button>
          {det.length > 0 && (
            <button className="cx-btn cx-pri" disabled={!pick.length} onClick={() => void codeCall<{ added: string[] }>({ type: "import", paths: pick, keepSync: keep }, props.host).then((r) => props.onDone(`Imported ${r.added.length} environment${r.added.length === 1 ? "" : "s"}${keep ? ", kept in sync" : ""}`)).catch((e) => setErr(errorText(e)))}>
              Import {pick.length}
            </button>
          )}
        </div>
      </div>
    </>
  );
}
