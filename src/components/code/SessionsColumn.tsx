// Pill Tabs (Clean Slate A, phase 2): the Code hub's sessions column. A New session pill, then every session as
// a soft card grouped Running / Needs you / Failed / Done / Paused (docs/overhaul-looks/preview/r2-cs-a.js, code).
// "Projects" shows the classic environment list with its menus, so nothing from the side panel is lost.
import { useState, type ReactNode } from "react";
import { ago, sessionAgent, stateOf, type Session, type Snapshot } from "../../lib/code";
import { Ico } from "./Ico";

export type ColGroup = "run" | "need" | "fail" | "done" | "pause";
export const COL_GROUPS: { id: ColGroup; label: string }[] = [
  { id: "run", label: "Running" }, { id: "need", label: "Needs you" }, { id: "fail", label: "Failed" }, { id: "done", label: "Done" }, { id: "pause", label: "Paused" },
];
/** Finished sessions (merged, kept, discarded, moved) count as Done; a stopped one is Paused. */
export function colGroup(s: Session): ColGroup {
  const b = stateOf(s);
  if (b === "idle") return s.finished ? "done" : "pause";
  return b;
}
/** Sessions per group, newest first. */
export function groupSessions(list: Session[]): Record<ColGroup, Session[]> {
  const out: Record<ColGroup, Session[]> = { run: [], need: [], fail: [], done: [], pause: [] };
  for (const s of [...list].sort((a, b) => b.updatedAt - a.updatedAt)) out[colGroup(s)].push(s);
  return out;
}
const when = (ms: number) => { const a = ago(ms); return a === "now" ? "now" : `${a} ago`; };
const FINISHED: Record<string, string> = { merged: "Merged", kept: "Kept as branch", discarded: "Discarded", handedOff: "Moved" };
const DONE_SHOWN = 6;
const VIEW_KEY = "omnex.codeColumn";

export function SessionsColumn(props: {
  snap: Snapshot | null; sessionId: string | null; onOpen: (id: string) => void; onNew: () => void;
  top?: ReactNode; projects: ReactNode; footer?: ReactNode;
}) {
  const [view, setViewRaw] = useState<"status" | "projects">(() => { try { return localStorage.getItem(VIEW_KEY) === "projects" ? "projects" : "status"; } catch { return "status"; } });
  const setView = (v: "status" | "projects") => { setViewRaw(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* storage unavailable */ } };
  const [allDone, setAllDone] = useState(false);
  const snap = props.snap;
  const groups = snap ? groupSessions(snap.sessions) : null;
  const envName = (id: string) => snap?.envs.find((e) => e.id === id)?.name;
  const card = (s: Session, g: ColGroup) => (
    <button key={s.id} className={"pc-sc" + (s.id === props.sessionId ? " on" : "")} onClick={() => props.onOpen(s.id)} aria-current={s.id === props.sessionId ? "true" : undefined} title={s.waiting ?? s.title}>
      <i className={"pc-st " + g} />
      <span>
        <b>{s.title}</b>
        <small>{[sessionAgent(s), envName(s.envId), s.finished ? FINISHED[s.finished] ?? s.finished : g === "need" && s.waiting ? s.waiting : when(s.updatedAt)].filter(Boolean).join(" · ")}</small>
      </span>
    </button>
  );
  return (
    <aside className="pc-sess" aria-label="Sessions">
      <button className="pc-new" onClick={props.onNew} title="New session (Ctrl+N)"><Ico n="plus" s={15} /><span>New session</span></button>
      <div className="pc-view" role="tablist" aria-label="Show sessions by">
        <button role="tab" aria-selected={view === "status"} className={view === "status" ? "on" : ""} onClick={() => setView("status")}>By status</button>
        <button role="tab" aria-selected={view === "projects"} className={view === "projects" ? "on" : ""} onClick={() => setView("projects")}>By project</button>
      </div>
      {props.top}
      <div className="pc-list">
        {view === "projects" ? props.projects : groups && (
          snap!.sessions.length === 0 ? <p className="pc-none">No sessions yet. Press New session, pick a folder and describe the task.</p> :
          COL_GROUPS.map(({ id, label }) => {
            const list = groups[id];
            if (!list.length) return null;
            const shown = id === "done" && !allDone ? list.slice(0, DONE_SHOWN) : list;
            return (
              <div key={id} className="pc-g" role="group" aria-label={label}>
                <div className="pc-grp">{label}<em>{list.length}</em></div>
                {shown.map((s) => card(s, id))}
                {shown.length < list.length && <button className="pc-more" onClick={() => setAllDone(true)}>Show {list.length - shown.length} more</button>}
              </div>
            );
          })
        )}
        {!snap && <p className="pc-none">Loading…</p>}
      </div>
      {props.footer}
    </aside>
  );
}
