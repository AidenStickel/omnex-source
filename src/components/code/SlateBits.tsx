// Pill Tabs (Clean Slate A, phase 2): the Code hub's soft transcript panel parts. The status line under the
// session title, the Transcript / Changes / Terminal tabs, the latest change as a small diff and the summary chips
// (docs/overhaul-looks/preview/r2-cs-a.js, code). Drawn only in the Clean Slate look; the classic looks are unchanged.
import { useEffect, useState } from "react";
import { codeCall, sessionAgent, sessionAgentTitle, stateOf, type FileDiff, type Host, type Session } from "../../lib/code";
import { boardLabel, proofLabel } from "../../lib/proof";
import { placeName, placeOf } from "../../lib/homeAi";
import { Ico } from "./Ico";

const STATUS: Record<string, string> = { need: "Needs you", run: "Running", done: "Done", fail: "Failed", idle: "Paused" };

/** "● Running · Claude Code · Opus · Cloud · worktree omnex/x · $0.42 · ctx 31%" under the session title. */
export function SessionLine({ s }: { s: Session }) {
  const st = stateOf(s);
  const label = s.finished ? { merged: "Merged", kept: "Kept as branch", discarded: "Discarded", handedOff: "Moved" }[s.finished] ?? s.finished : s.status === "idle" ? boardLabel(s) : s.status === "limited" ? "Out of usage" : STATUS[st];
  const cost = [s.costUsd > 0 ? `$${s.costUsd.toFixed(2)}` : "", s.planPct != null ? `plan ${Math.round(s.planPct)}%` : "", s.tokensOut ? `${s.tokensOut < 1000 ? s.tokensOut : (s.tokensOut / 1000).toFixed(1) + "k"} out` : "", s.contextPct != null ? `ctx ${Math.round(s.contextPct)}%` : ""].filter(Boolean).join(" · ");
  return (
    <small className="pc-line">
      <i className={"pc-st " + (st === "idle" ? (s.finished ? "done" : "pause") : st)} />
      <span>{label}</span>
      <span>· <span title={s.place === "home" ? sessionAgentTitle(s) : s.accountLabel ?? "This computer's sign-in"}>{sessionAgent(s)}</span>{s.place !== "home" && s.model && s.model !== "smart" ? ` · ${s.model[0].toUpperCase()}${s.model.slice(1)}` : ""}</span>
      <span>· {placeName(placeOf(s))}</span>
      {s.branch && <span title={s.worktree ?? undefined}>· {s.worktree ? "worktree" : "branch"} <code>{s.branch}</code></span>}
      {cost && <span title="Cost, plan used and context in use">· {cost}</span>}
    </small>
  );
}

/** The panel's tabs: Transcript (the log), Changes and Terminal. Other panels keep their icon buttons. */
export function PanelSeg(props: { panel: string | null; onPick: (p: "changes" | "terminal" | null) => void; changes?: number; hasSession: boolean }) {
  const tab = (id: "changes" | "terminal" | null, label: string, n?: number) => (
    <button role="tab" aria-selected={props.panel === id} className={props.panel === id ? "on" : ""} onClick={() => props.onPick(id)}>
      {label}{n ? <em>{n}</em> : null}
    </button>
  );
  return (
    <div className="pc-tabs" role="tablist" aria-label="Session view">
      {tab(null, props.hasSession ? "Transcript" : "Start")}
      {tab("changes", "Changes", props.changes)}
      {tab("terminal", "Terminal")}
    </div>
  );
}

/** The latest change as a few diff lines (the first hunk of the first changed file). Click opens Changes. */
export function MiniDiff(props: { session: Session; host: Host; onOpen: () => void }) {
  const s = props.session;
  const [file, setFile] = useState<FileDiff | null>(null);
  const busy = s.status === "running" || s.status === "starting";
  useEffect(() => {
    if (!s.filesChanged || s.finished || busy) return;
    let live = true;
    void codeCall<{ files: FileDiff[] }>({ type: "diff", id: s.id }, props.host).then((r) => { if (live) setFile(r.files.find((f) => !f.binary && f.hunks.length) ?? null); }).catch(() => live && setFile(null));
    return () => { live = false; };
  }, [s.id, s.filesChanged, s.adds, s.dels, s.finished, busy, props.host]);
  if (!file || !s.filesChanged || s.finished) return null;
  const lines = file.hunks[0].lines.filter((l) => l.t !== "\\");
  const first = Math.max(0, lines.findIndex((l) => l.t !== " ") - 1);
  return (
    <button className="pc-diff" onClick={props.onOpen} title="Open Changes to review every file">
      <span className="pc-diff-h"><Ico n="docs" s={13} /><code>{file.path}</code><span className="cx-sp" /><small><span className="cx-ok">+{file.adds}</span> <span className="cx-del">−{file.dels}</span></small></span>
      {lines.slice(first, first + 5).map((l, i) => (
        <span key={i} className={"pc-dl" + (l.t === "+" ? " add" : l.t === "-" ? " del" : "")}><span>{l.t === "-" ? l.old ?? "" : l.new ?? ""}</span><code>{l.t === " " ? " " : l.t} {l.s}</code></span>
      ))}
    </button>
  );
}

/** "3 files changed · +65 −11 · Check passed · Ready to commit" with Review, Pull request and Merge. */
export function SummaryRow(props: { session: Session; onPanel: (p: "changes" | "pr") => void }) {
  const s = props.session;
  if (!s.filesChanged) return null;
  const pr = proofLabel(s.proof);
  const canFinish = !!s.worktree && !s.shared && !s.finished && ["idle", "stopped"].includes(s.status);
  const state = s.finished ? null : stateOf(s) === "done" && canFinish ? "Ready to commit" : stateOf(s) === "need" ? "Needs you" : null;
  return (
    <div className="pc-sum">
      <span className="chip">{s.filesChanged} file{s.filesChanged === 1 ? "" : "s"} changed</span>
      <span className="chip"><span className="cx-ok">+{s.adds}</span> <span className="cx-del">−{s.dels}</span></span>
      {s.proof && <span className="chip"><i className={"pc-dot " + pr.tone} />{pr.label}</span>}
      {state && <span className="chip pc-acc">{state}</span>}
      {canFinish && (
        <>
          <span className="cx-sp" />
          <button className="cx-btn cx-sm" onClick={() => props.onPanel("changes")}>Review</button>
          <button className="cx-btn cx-sm" onClick={() => props.onPanel("pr")}>Pull request</button>
          <button className="cx-btn cx-sm cx-pri" onClick={() => props.onPanel("changes")}>Merge…</button>
        </>
      )}
    </div>
  );
}
