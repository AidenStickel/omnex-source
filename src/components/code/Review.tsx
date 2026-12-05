// 5.10 (N145, N146, N148): review a session's changes — the full diff against where it started, line
// comments collected and sent as one task, undo a file or a hunk, commit (AI-suggested message you
// edit), a draft pull request with checks and auto-fix, and Merge / Keep as branch / Discard.
import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { codeCall, type FileDiff, type Host, type Hunk, type Pr, type Session } from "../../lib/code";
import { errorText } from "../../lib/api";
import { ConfirmDialog } from "../ConfirmDialog";
import { Ico } from "./Ico";

interface Comment { path: string; line: number | null; code: string; text: string }
/** Diff text without the Windows line ending git keeps for exact undo. */
const txt = (s: string) => (s.endsWith(String.fromCharCode(13)) ? s.slice(0, -1) : s);
const openLink = (u: string) => void invoke("plugin:opener|open_url", { url: u }).catch(() => window.open(u, "_blank"));

function SideBySide({ h, onLine }: { h: Hunk; onLine: (line: number | null, code: string) => void }) {
  // Pair removed and added lines so changes sit side by side.
  const rows: { l?: Hunk["lines"][number]; r?: Hunk["lines"][number] }[] = [];
  let dels: Hunk["lines"] = [];
  let adds: Hunk["lines"] = [];
  const flush = () => {
    const n = Math.max(dels.length, adds.length);
    for (let i = 0; i < n; i++) rows.push({ l: dels[i], r: adds[i] });
    dels = [];
    adds = [];
  };
  for (const l of h.lines) {
    if (l.t === "-") dels.push(l);
    else if (l.t === "+") adds.push(l);
    else { flush(); rows.push({ l, r: l }); }
  }
  flush();
  return (
    <table className="cx-sbs">
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            <td className="cx-ln">{r.l?.old ?? ""}</td>
            <td className={"cx-code" + (r.l?.t === "-" ? " cx-d" : "")}>{r.l ? txt(r.l.s) : ""}</td>
            <td className="cx-ln">{r.r?.new ?? ""}</td>
            <td className={"cx-code" + (r.r?.t === "+" ? " cx-a" : "")} onClick={() => r.r && onLine(r.r.new ?? null, r.r.s)} title="Comment on this line">{r.r ? txt(r.r.s) : ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function FileView(props: { f: FileDiff; sbs: boolean; comments: Comment[]; onComment: (c: Comment) => void; onUndoFile: () => void; onUndoHunk: (i: number) => void }) {
  const [open, setOpen] = useState(props.f.adds + props.f.dels < 400);
  const [draft, setDraft] = useState<{ line: number | null; code: string; text: string } | null>(null);
  const f = props.f;
  const start = (line: number | null, code: string) => setDraft({ line, code, text: "" });
  return (
    <div className="cx-file">
      <div className="cx-file-h">
        <button className="cx-file-n" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <Ico n={open ? "chevD" : "chevR"} s={13} />
          <code>{f.oldPath && f.oldPath !== f.path ? `${f.oldPath} → ${f.path}` : f.path}</code>
          <span className={"cx-fstat cx-" + f.status}>{f.status}</span>
          <span className="cx-ok">+{f.adds}</span><span className="cx-del">−{f.dels}</span>
        </button>
        <button className="cx-ib cx-sm" onClick={() => start(null, "")} title="Comment on this file"><Ico n="comment" s={14} /></button>
        <button className="cx-ib cx-sm" onClick={props.onUndoFile} title="Undo every change to this file"><Ico n="undo" s={14} /></button>
      </div>
      {open && !f.binary && f.hunks.map((h, hi) => (
        <div className="cx-hunk" key={hi}>
          <div className="cx-hunk-h"><code>{h.header}</code><button className="cx-link" onClick={() => props.onUndoHunk(hi)} title="Undo this change only">Undo</button></div>
          {props.sbs ? (
            <SideBySide h={h} onLine={start} />
          ) : (
            <table className="cx-uni">
              <tbody>
                {h.lines.map((l, i) => (
                  <tr key={i} className={l.t === "+" ? "cx-a" : l.t === "-" ? "cx-d" : ""} onClick={() => start(l.new ?? l.old ?? null, l.s)} title="Comment on this line">
                    <td className="cx-ln">{l.old ?? ""}</td>
                    <td className="cx-ln">{l.new ?? ""}</td>
                    <td className="cx-sign">{l.t === " " ? "" : l.t === "-" ? "−" : l.t === "+" ? "+" : "\\"}</td>
                    <td className={"cx-code" + (l.t === "\\" ? " cx-noeol" : "")}>{txt(l.s)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ))}
      {open && f.binary && <p className="cx-m cx-pad">Binary file (not shown).</p>}
      {props.comments.map((c, i) => <div className="cx-cmt" key={i}><Ico n="comment" s={12} /> {c.line ? `Line ${c.line}: ` : ""}{c.text}</div>)}
      {draft && (
        <div className="cx-cmt-edit">
          {draft.code && <code className="cx-cmt-code">{draft.line ? `${draft.line}  ` : ""}{draft.code.trim()}</code>}
          <textarea className="cx-in cx-ta" autoFocus rows={2} placeholder={draft.line ? `Comment on line ${draft.line}` : "Comment on this file"} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && draft.text.trim()) { props.onComment({ path: f.path, line: draft.line, code: draft.code, text: draft.text.trim() }); setDraft(null); } }} />
          <div className="cx-ap-b"><button className="cx-btn cx-sm" onClick={() => setDraft(null)}>Cancel</button><button className="cx-btn cx-sm cx-pri" disabled={!draft.text.trim()} onClick={() => { props.onComment({ path: f.path, line: draft.line, code: draft.code, text: draft.text.trim() }); setDraft(null); }}>Add comment</button></div>
        </div>
      )}
    </div>
  );
}

export function ReviewPanel(props: { session: Session; host: Host; onClose: () => void; onFinished?: () => void }) {
  const s = props.session;
  const [files, setFiles] = useState<FileDiff[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sbs, setSbs] = useState(() => { try { return localStorage.getItem("omnex.diffSbs") === "1"; } catch { return false; } });
  const [comments, setComments] = useState<Comment[]>([]);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [commitMsg, setCommitMsg] = useState<string | null>(null);
  const [finish, setFinish] = useState<"merge" | "keep" | "discard" | "cleanup" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // 5.12: undo asks first (it can't be undone itself).
  const [undo, setUndo] = useState<{ path: string; hunk?: Hunk; index?: number } | null>(null);
  const load = useCallback(() => {
    setErr(null);
    void codeCall<{ files: FileDiff[] }>({ type: "diff", id: s.id }, props.host).then((r) => setFiles(r.files)).catch((e) => setErr(errorText(e)));
  }, [s.id, props.host]);
  // 5.12: reloads after every agent turn too (its change counts update when a turn ends).
  useEffect(() => { if (!s.finished) load(); }, [load, s.status, s.finished, s.filesChanged, s.adds, s.dels]);
  const call = (a: Record<string, unknown>, done?: string) => void codeCall({ ...a, id: s.id }, props.host).then(() => { if (done) setNotice(done); load(); }).catch((e) => { setErr(errorText(e)); load(); });
  const adds = files?.reduce((a, f) => a + f.adds, 0) ?? 0;
  const dels = files?.reduce((a, f) => a + f.dels, 0) ?? 0;
  const canFinish = !!s.worktree && !s.shared && !s.finished;
  const prMerged = s.pr?.state === "MERGED";
  const prOpen = s.pr?.state === "OPEN";
  const doUndo = () => {
    const u = undo;
    setUndo(null);
    if (!u) return;
    if (u.hunk) call({ type: "revertHunk", path: u.path, hunk: u.index, header: u.hunk.header, sig: u.hunk.lines.map((l) => l.t + l.s).join("\n") }, `Undid one change in ${u.path}`);
    else call({ type: "revertFile", path: u.path }, `Undid ${u.path}`);
  };
  return (
    <div className="cx-pane cx-review">
      <div className="cx-pane-h">
        <b>Changes</b>
        <span className="cx-m cx-sm">{files ? `${files.length} file${files.length === 1 ? "" : "s"} · ` : ""}<span className="cx-ok">+{adds}</span> <span className="cx-del">−{dels}</span>{s.branch ? ` · ${s.branch}` : ""}</span>
        <span className="cx-sp" />
        <div className="cx-seg2" role="radiogroup" aria-label="Diff view">
          <button role="radio" aria-checked={!sbs} className={!sbs ? "cx-on" : ""} onClick={() => { setSbs(false); try { localStorage.setItem("omnex.diffSbs", "0"); } catch { /* ignore */ } }}>Unified</button>
          <button role="radio" aria-checked={sbs} className={sbs ? "cx-on" : ""} onClick={() => { setSbs(true); try { localStorage.setItem("omnex.diffSbs", "1"); } catch { /* ignore */ } }}>Side by side</button>
        </div>
        <button className="cx-ib" onClick={load} title="Refresh"><Ico n="refresh" s={15} /></button>
        <button className="cx-ib" onClick={props.onClose} aria-label="Close"><Ico n="x" s={15} /></button>
      </div>
      <div className="cx-pane-b">
        {err && <p className="cx-err">{err}</p>}
        {notice && <p className="cx-okmsg" onClick={() => setNotice(null)}>{notice}</p>}
        {s.finished && <p className="cx-m cx-pad">This session is finished ({s.finished === "handedOff" ? "it continues in another session" : s.finished}). Its worktree is gone, so there is nothing left to review.</p>}
        {!s.finished && files && !files.length && <p className="cx-m cx-pad">No changes yet.</p>}
        {!s.finished && files?.map((f) => (
          <FileView key={f.path} f={f} sbs={sbs} comments={comments.filter((c) => c.path === f.path)} onComment={(c) => setComments((x) => [...x, c])}
            onUndoFile={() => setUndo({ path: f.path })}
            onUndoHunk={(i) => setUndo({ path: f.path, hunk: f.hunks[i], index: i })} />
        ))}
      </div>
      <div className="cx-pane-f">
        {(comments.length > 0 || note) && (
          <div className="cx-sendall">
            <input className="cx-in" placeholder="Overall note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
            <button className="cx-btn cx-sm" onClick={() => setComments([])}>Clear</button>
            <button className="cx-btn cx-sm cx-pri" onClick={() => void codeCall({ type: "comments", id: s.id, comments, note: note || null }, props.host).then(() => { setComments([]); setNote(""); setNotice("Sent to the agent as one task."); }).catch((e) => setErr(errorText(e)))}>Send all ({comments.length})</button>
          </div>
        )}
        {commitMsg !== null && (
          <div className="cx-sendall">
            <input className="cx-in" value={commitMsg} onChange={(e) => setCommitMsg(e.target.value)} aria-label="Commit message" autoFocus />
            <button className="cx-btn cx-sm" onClick={() => setCommitMsg(null)}>Cancel</button>
            <button className="cx-btn cx-sm cx-pri" disabled={!commitMsg.trim()} onClick={() => { call({ type: "commit", message: commitMsg }, "Committed."); setCommitMsg(null); }}>Commit</button>
          </div>
        )}
        <div className="cx-finish">
          <button className="cx-btn cx-sm" disabled={!files?.length || !!msg} onClick={() => { setMsg("…"); void codeCall<{ message: string }>({ type: "commitSuggest", id: s.id }, props.host).then((r) => setCommitMsg(r.message)).catch((e) => setErr(errorText(e))).finally(() => setMsg(null)); }} title="The AI suggests a message; you edit it">{msg ? "Suggesting…" : "Commit…"}</button>
          {canFinish && prMerged && (
            <>
              <span className="cx-sp" />
              <button className="cx-btn cx-sm cx-pri" onClick={() => setFinish("cleanup")} title="The pull request is merged on GitHub; remove the local worktree and branch">Clean up</button>
            </>
          )}
          {canFinish && !prMerged && (
            <>
              <span className="cx-sp" />
              <button className="cx-btn cx-sm" onClick={() => setFinish("discard")}>Discard</button>
              <button className="cx-btn cx-sm" onClick={() => setFinish("keep")}>Keep as branch</button>
              <button className="cx-btn cx-sm cx-pri" onClick={() => setFinish("merge")}>Merge</button>
            </>
          )}
        </div>
      </div>
      {undo && (
        <ConfirmDialog
          title={undo.hunk ? "Undo this change?" : `Undo every change to ${undo.path}?`}
          body={undo.hunk ? `Puts this part of ${undo.path} back the way it was when the session started. This can't be undone.` : `Puts ${undo.path} back the way it was when the session started (a new file is deleted). This can't be undone.`}
          confirmLabel="Undo"
          danger
          onCancel={() => setUndo(null)}
          onConfirm={doUndo}
        />
      )}
      {finish && (
        <ConfirmDialog
          title={finish === "merge" ? `Merge ${s.branch}?` : finish === "keep" ? "Keep as a branch?" : finish === "cleanup" ? "Clean up the local copy?" : "Discard this work?"}
          body={finish === "merge"
            ? `Commits what's left, merges ${s.branch} into ${s.baseBranch ?? "the branch the main folder is on"} in ${s.repo}, then removes the worktree and the branch.${s.baseBranch ? ` The main folder must be on ${s.baseBranch}; Omnex stops if it is on another branch.` : ""}`
            : finish === "keep" ? `Commits what's left and removes the worktree. The branch ${s.branch} stays, so you can open it later.`
            : finish === "cleanup" ? `Pull request #${s.pr?.number} is merged on GitHub. Removes the worktree and the local branch ${s.branch} without merging again; pull ${s.baseBranch ?? "the base branch"} to get the merge.`
            : `Removes the worktree and the branch ${s.branch}. Every change in this session is lost. This cannot be undone.${prOpen ? ` Pull request #${s.pr?.number} is also closed and its branch deleted on GitHub.` : ""}`}
          confirmLabel={finish === "merge" ? "Merge" : finish === "keep" ? "Keep as branch" : finish === "cleanup" ? "Clean up" : "Discard"}
          danger={finish === "discard"}
          onCancel={() => setFinish(null)}
          onConfirm={() => { const how = finish; setFinish(null); void codeCall<{ summary: string }>({ type: "finish", id: s.id, how, closePr: how === "discard" && prOpen }, props.host).then((r) => { setNotice(r.summary); props.onFinished?.(); }).catch((e) => setErr(errorText(e))); }}
        />
      )}
    </div>
  );
}

/** Pull request: AI-drafted title and description you edit, draft until checks pass, auto-fix, merge. */
export function PrPanel(props: { session: Session; host: Host; onClose: () => void }) {
  const s = props.session;
  const [draft, setDraft] = useState<{ title: string; body: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [autoMerge, setAutoMerge] = useState(false);
  const [cms, setCms] = useState<{ comment: { id: number; author: string; body: string; path?: string; line?: number; url: string }; seen: boolean }[] | null>(null);
  const [pickC, setPickC] = useState<number[]>([]);
  const [confirmMerge, setConfirmMerge] = useState(false);
  const pr: Pr | null | undefined = s.pr;
  useEffect(() => {
    if (pr) void codeCall<typeof cms>({ type: "prComments", id: s.id }, props.host).then(setCms).catch(() => setCms([]));
  }, [pr?.number, pr?.newComments, s.id, props.host]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = (label: string, p: Promise<unknown>) => { setBusy(label); setErr(null); void p.catch((e) => setErr(errorText(e))).finally(() => setBusy(null)); };
  return (
    <div className="cx-pane cx-prp">
      <div className="cx-pane-h"><b>Pull request</b><span className="cx-sp" /><button className="cx-ib" onClick={props.onClose} aria-label="Close"><Ico n="x" s={15} /></button></div>
      <div className="cx-pane-b">
        {err && <p className="cx-err">{err}</p>}
        {!s.branch && <p className="cx-m cx-pad">Pull requests need a worktree session (its own branch) in a GitHub repository.</p>}
        {s.branch && !pr && !draft && (
          <div className="cx-pad">
            <p className="cx-m">Omnex commits what's left, pushes <code>{s.branch}</code> and opens a draft pull request. It becomes ready for review when every check passes; a failing check goes back to this session to fix (three tries).</p>
            <button className="cx-btn cx-pri" disabled={!!busy} onClick={() => run("draft", codeCall<{ title: string; body: string }>({ type: "prDraft", id: s.id }, props.host).then(setDraft))}>{busy ? "Drafting…" : "Draft the pull request…"}</button>
          </div>
        )}
        {draft && !pr && (
          <div className="cx-pad cx-prform">
            <label className="cx-lab" htmlFor="cx-pr-t">Title</label>
            <input id="cx-pr-t" className="cx-in" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
            <label className="cx-lab" htmlFor="cx-pr-b">Description</label>
            <textarea id="cx-pr-b" className="cx-in cx-ta" rows={10} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
            <label className="cx-tgl"><input type="checkbox" checked={autoMerge} onChange={(e) => setAutoMerge(e.target.checked)} /><span><b>Merge when every check passes</b><small>Optional. Otherwise Omnex asks you first.</small></span></label>
            <div className="cx-ap-b"><button className="cx-btn" onClick={() => setDraft(null)}>Cancel</button><button className="cx-btn cx-pri" disabled={!!busy || !draft.title.trim()} onClick={() => run("create", codeCall({ type: "prCreate", id: s.id, title: draft.title, body: draft.body, autoMerge }, props.host).then(() => setDraft(null)))}>{busy ? "Opening…" : "Push and open draft"}</button></div>
          </div>
        )}
        {pr && (
          <div className="cx-pad">
            <p><a role="link" tabIndex={0} onClick={() => openLink(pr.url)}>#{pr.number}</a> · {pr.state.toLowerCase()}{pr.draft ? " · draft" : ""}</p>
            <div className="cx-checks">
              <span className="cx-ok">{pr.pass} passed</span>
              <span className="cx-del">{pr.fail} failed</span>
              <span className="cx-m">{pr.pending} running</span>
            </div>
            {pr.fixing && <p className="cx-m">Fixing “{pr.fixing}” (auto-fix try {pr.fixes[pr.fixing] ?? 1} of 3)…</p>}
            {Object.entries(pr.fixes).filter(([, n]) => n >= 3).map(([k]) => <p key={k} className="cx-err">“{k}” still fails after 3 fixes. It needs you.</p>)}
            <div className="cx-ap-b">
              <button className="cx-btn cx-sm" disabled={!!busy} onClick={() => run("refresh", codeCall({ type: "prStatus", id: s.id }, props.host))}><Ico n="refresh" s={13} /> Check now</button>
              <span className="cx-sp" />
              {pr.state === "OPEN" && !pr.autoMerge && <button className="cx-btn cx-sm" disabled={!!busy} onClick={() => run("auto", codeCall({ type: "prMerge", id: s.id, auto: true }, props.host))}>Merge when checks pass</button>}
              {pr.state === "OPEN" && <button className="cx-btn cx-sm cx-pri" disabled={!!busy || pr.fail > 0} onClick={() => setConfirmMerge(true)}>Merge now</button>}
            </div>
            {pr.autoMerge && pr.state === "OPEN" && <p className="cx-m cx-sm">Merges by itself when every check passes.</p>}
            {cms && cms.length > 0 && (
              <>
                <div className="cx-cap">Review comments</div>
                {cms.map(({ comment: c, seen }) => (
                  <label key={c.id} className="cx-det">
                    <input type="checkbox" checked={pickC.includes(c.id)} onChange={() => setPickC((p) => (p.includes(c.id) ? p.filter((x) => x !== c.id) : [...p, c.id]))} />
                    <span><b>{c.author}{seen ? " · sent" : ""}</b>{c.path && <code>{c.path}{c.line ? `:${c.line}` : ""}</code>}<small className="cx-m">{c.body}</small></span>
                  </label>
                ))}
                <button className="cx-btn cx-sm cx-pri" disabled={!pickC.length} onClick={() => run("send", codeCall({ type: "prCommentsSend", id: s.id, ids: pickC }, props.host).then(() => setPickC([])))}>Send {pickC.length || ""} to the agent</button>
              </>
            )}
          </div>
        )}
      </div>
      {confirmMerge && pr && (
        <ConfirmDialog
          title={`Merge pull request #${pr.number}?`}
          body={`Squash-merges #${pr.number} into ${s.baseBranch ?? "its base branch"} on GitHub and deletes the branch ${s.branch} there. Afterwards, use Clean up in Changes to remove the local copy.`}
          confirmLabel="Merge now"
          onCancel={() => setConfirmMerge(false)}
          onConfirm={() => { setConfirmMerge(false); run("merge", codeCall({ type: "prMerge", id: s.id, auto: false }, props.host)); }}
        />
      )}
    </div>
  );
}
