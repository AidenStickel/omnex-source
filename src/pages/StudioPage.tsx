import { useEffect, useRef, useState } from "react";
import { HubActions } from "../components/pills/PillShell";
import { useShown } from "../components/code/useShown";
import { invoke } from "@tauri-apps/api/core";
import { errorText, type Conversation } from "../lib/api";
import { lineDiff, withContext } from "../lib/lineDiff";
import { askYes } from "../lib/ask";

type Entry = { path: string; directory: boolean; bytes: number };
type Review = { id: string; kind: string; preview: { before?: string; after?: string; [key: string]: unknown } };
type Output = { stdout?: string; stderr?: string; code?: number; success?: boolean; truncated?: boolean; saved?: boolean; sha?: string };
const panels = ["Files", "Git", "Terminal & tests", "Search", "AI review", "Preview", "Debugging"] as const;
export function StudioPage() {
  // Pill Tabs: the "Review every write" badge sits on the hub title row while this kept page is on screen.
  const root = useRef<HTMLDivElement>(null), shown = useShown(root);
  const [folders, setFolders] = useState<string[]>([]), [folder, setFolder] = useState("");
  const [entries, setEntries] = useState<Entry[]>([]), [directory, setDirectory] = useState("");
  const [path, setPath] = useState(""), [text, setText] = useState(""), [original, setOriginal] = useState(""), [sha, setSha] = useState("");
  const [panel, setPanel] = useState<typeof panels[number]>("Files"), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [review, setReview] = useState<Review | null>(null), [output, setOutput] = useState<Output | null>(null);
  const [gitText, setGitText] = useState(""), [commit, setCommit] = useState("");
  const [command, setCommand] = useState(""), [testCommand, setTestCommand] = useState("");
  const [query, setQuery] = useState(""), [hits, setHits] = useState<{ path: string; line: number; text: string }[]>([]), [searchInfo, setSearchInfo] = useState("");
  const [chats, setChats] = useState<Conversation[]>([]), [chat, setChat] = useState(""), [ai, setAi] = useState("");
  const [preview, setPreview] = useState("http://localhost:5173"), [diagnostics, setDiagnostics] = useState("");
  const dirty = text !== original;
  const run = async (f: () => Promise<void>) => { setBusy(true); setError(""); try { await f(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); } };
  const list = async (dir = directory, root = folder) => { setEntries(await invoke("studio_files", { folder: root, relative: dir })); setDirectory(dir); };
  useEffect(() => { void invoke<string[]>("action_grants").then(setFolders).catch(e => setError(errorText(e))); void invoke<Conversation[]>("conversation_list").then(setChats).catch(() => {}); }, []);
  const open = async (relative: string) => {
    if (dirty && !(await askYes("Discard unsaved editor changes?"))) return;
    const f = await invoke<{ text: string; sha: string }>("studio_read", { folder, relative });
    setPath(relative); setText(f.text); setOriginal(f.text); setSha(f.sha); setPanel("Files");
  };
  const propose = async (kind: string, content = "", relative = path) => {
    const r = await invoke<Omit<Review, "kind">>("studio_propose", { change: { kind, folder, relative, content, expectedSha: sha } });
    setReview({ ...r, kind });
  };
  const decide = async (approve: boolean) => {
    const r = review; if (!r) return; setReview(null); const kind = r.kind;
    const result = await invoke<Output>("studio_decide", { id: r.id, approve });
    if (!approve) return;
    setOutput(result);
    if (result.saved) { setOriginal(text); setSha(result.sha ?? ""); await list(); }
    if (result.stdout || result.stderr) setDiagnostics(`${result.stdout ?? ""}\n${result.stderr ?? ""}`);
    if (kind === "stage" || kind === "commit") await showGit(kind === "commit" ? "log" : "status");
    if (kind === "commit" && result.success) setCommit("");
  };
  const showGit = async (view: string) => {
    const r = await invoke<Output>("studio_git", { folder, view });
    setGitText(`${r.stdout ?? ""}${r.stderr ?? ""}${r.truncated ? "\n[Output truncated]" : ""}`);
  };
  const askAI = async (mode: string) => {
    const result = await invoke<{ text: string; costUsd: number | null }>("studio_review", { conversationId: chat, text: mode === "debug" ? diagnostics : text, mode });
    setAi(`${result.text}\n\n${result.costUsd === null ? "Cost unavailable" : `Cost: $${result.costUsd.toFixed(6)}`}`);
  };
  const selectedChat = chats.find(c => c.id === chat);
  return <div className="page integration-page studio-page pc-page" ref={root}>
    <div className="row"><h1 className="grow">Developer Studio</h1>{shown && <HubActions><span className="badge">Review every write</span></HubActions>}</div>
    <p className="muted">Edit an approved repository, inspect changes, run commands and ask AI to review code.</p>
    {error && <div className="alert alert-error" role="alert">{error}</div>}
    <div className="card"><div className="row"><label className="grow">Approved folder<select disabled={busy || !!review || dirty} value={folder} onChange={e => { const next = e.target.value; setFolder(next); setPath(""); setText(""); setOriginal(""); setSha(""); setGitText(""); setHits([]); if (next) void run(() => list("", next)); }}><option value="">Choose a folder</option>{folders.map(f => <option key={f}>{f}</option>)}</select></label><button className="btn" disabled={busy || !!review} onClick={() => void run(async () => { setFolders(await invoke("action_grant_add")); })}>Grant folder access</button></div><p className="small muted">For Git operations, select the repository root. Folder access does not approve edits or commands.</p></div>
    <div className="row studio-tabs" role="tablist" aria-label="Studio tools">{panels.map(p => <button role="tab" aria-selected={panel === p} className={`btn ${panel === p ? "btn-primary" : ""}`} key={p} onClick={() => setPanel(p)}>{p}</button>)}</div>
    {busy && <p role="status">Working… Commands have a 90-second limit; AI reviews have a three-minute limit.</p>}
    {review && <section className="card studio-review" role="dialog" aria-modal="true" aria-label="Review operation"><h2>Review before applying</h2><p>Folder: <code>{folder}</code></p>
      {typeof review.preview.before === "string" ? <WriteDiff before={review.preview.before} after={String(review.preview.after ?? "")} path={String(review.preview.path ?? path)} /> : <pre className="studio-output">{JSON.stringify(review.preview, null, 2)}</pre>}
      <div className="row"><button className="btn btn-primary" disabled={busy} onClick={() => void run(() => decide(true))}>Approve this operation</button><button className="btn" disabled={busy} onClick={() => void run(() => decide(false))}>Cancel operation</button></div></section>}
    <fieldset disabled={busy || !!review || !folder} className="studio-tools">
      {panel === "Files" && <div className="studio-workspace"><section className="card"><h2>Files</h2><div className="row"><button className="btn btn-sm" onClick={() => void run(() => list(directory.split("/").slice(0, -1).join("/")))}>Up</button><button className="btn btn-sm" onClick={() => void run(() => list())}>Refresh</button></div><p className="mono small wrap">{directory || "/"}</p><div className="studio-file-list">{entries.map(e => <button className="btn studio-file" key={e.path} onClick={() => void run(() => e.directory ? list(e.path) : open(e.path))}>{e.directory ? "▸" : "▤"} {e.path.split("/").pop()}</button>)}</div></section>
        <section className="card"><div className="row"><h2 className="grow">Editor {dirty && "• unsaved"}</h2><button className="btn btn-sm" disabled={!dirty || !path} onClick={() => void run(() => propose("write", text))}>Review save</button><button className="btn btn-sm" disabled={!path} onClick={() => void run(() => open(path))}>Reload</button></div><label>Relative file path<input value={path} disabled={!!sha || dirty} onChange={e => setPath(e.target.value)} placeholder="src/new-file.ts" /></label><p className="small muted">{text.split("\n").length} lines · UTF-8 text, up to 512 KiB. New files need an existing parent folder.</p><textarea className="studio-editor mono" aria-label="Code editor" spellCheck={false} value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === "Tab") { e.preventDefault(); const target = e.currentTarget; const start = target.selectionStart, end = target.selectionEnd; setText(text.slice(0, start) + "  " + text.slice(end)); requestAnimationFrame(() => { target.selectionStart = target.selectionEnd = start + 2; }); } }} /><button className="btn btn-sm" onClick={() => void (async () => { if (!dirty || (await askYes("Discard unsaved editor changes?"))) { setPath(""); setSha(""); setText(""); setOriginal(""); } })()}>New file</button></section></div>}
      {panel === "Git" && <section className="card"><h2>Git changes and checkpoints</h2><div className="row">{["status", "diff", "staged", "log"].map(view => <button className="btn" key={view} onClick={() => void run(async () => { const r = await invoke<Output>("studio_git", { folder, view }); setGitText(`${r.stdout ?? ""}${r.stderr ?? ""}${r.truncated ? "\n[Output truncated]" : ""}`); })}>{view}</button>)}</div><pre className="studio-output studio-git-diff">{gitText || "Select a Git view."}</pre><p>Selected file: <code>{path || "None"}</code></p><button className="btn" disabled={!path || dirty} onClick={() => void run(() => propose("stage"))}>Review staging selected file</button><label>Checkpoint commit message<input value={commit} onChange={e => setCommit(e.target.value)} /></label><button className="btn" disabled={!commit.trim()} onClick={() => void run(() => propose("commit", commit))}>Review staged commit</button><p className="small muted">Commits include only staged changes. Review shows the full staged diff; changes after review require a new approval. Commit hooks and signing are disabled for this operation.</p></section>}
      {panel === "Terminal & tests" && <section className="card"><h2>Command console</h2><p className="muted">Commands run in the selected folder using PowerShell on Windows or sh on Mac. Each run requires approval. Commands can access anything your OS account can access and may start background processes; this is not a sandbox or interactive terminal.</p><label>Command<textarea className="mono" value={command} onChange={e => setCommand(e.target.value)} placeholder="git status" /></label><button className="btn" disabled={!command.trim()} onClick={() => void run(() => propose("command", command))}>Review command</button><h3>Test runner</h3><label>Test command<input className="mono" value={testCommand} onChange={e => setTestCommand(e.target.value)} placeholder="npm test" /></label><button className="btn" disabled={!testCommand.trim()} onClick={() => void run(() => propose("test", testCommand))}>Review test run</button><p className="small muted">Output and exit status appear below and are available in Debugging.</p></section>}
      {panel === "Search" && <section className="card"><h2>Codebase search</h2><form className="row" onSubmit={e => { e.preventDefault(); void run(async () => { const r = await invoke<{ results: typeof hits; truncated: boolean; scanned: number }>("studio_search", { folder, query }); setHits(r.results); setSearchInfo(`${r.scanned} entries scanned${r.truncated ? "; result or scan limit reached" : ""}.`); }); }}><input aria-label="Search code" className="grow" value={query} onChange={e => setQuery(e.target.value)} /><button className="btn" disabled={!query.trim()}>Search repository</button></form><p className="muted small">Searches current text files without uploading them. Skips dependency, build and Git folders. Maximum 5,000 entries and 200 matches.</p><p role="status">{searchInfo}</p>{hits.map((h, i) => <button className="btn studio-hit" key={i} onClick={() => void run(() => open(h.path))}><strong>{h.path}:{h.line}</strong><code>{h.text}</code></button>)}</section>}
      {(panel === "AI review" || panel === "Debugging") && <section className="card"><h2>{panel === "Debugging" ? "Debugging center" : "AI code review"}</h2><label>Use model and privacy policy from conversation<select value={chat} onChange={e => setChat(e.target.value)}><option value="">Choose an existing conversation</option>{chats.map(c => <option key={c.id} value={c.id}>{c.title} · {c.providerId} / {c.model}</option>)}</select></label><p className="muted">This sends the displayed code or diagnostic text to {selectedChat ? `${selectedChat.providerId} / ${selectedChat.model}` : "the selected model"}. Project offline settings, privacy checks and budgets apply. Suggestions do not execute.</p>
        {panel === "Debugging" ? <label>Logs, test output or stack trace<textarea className="studio-editor mono" value={diagnostics} onChange={e => setDiagnostics(e.target.value)} /></label> : <><p>Current editor: <code>{path || "No file selected"}</code></p><pre className="studio-output">{text || "Open a file in Files first."}</pre></>}
        <button className="btn btn-primary" disabled={!chat || !(panel === "Debugging" ? diagnostics : text).trim()} onClick={() => void run(() => askAI(panel === "Debugging" ? "debug" : "review"))}>Send displayed text for {panel === "Debugging" ? "diagnosis" : "review"}</button><pre className="studio-output">{ai}</pre></section>}
      {panel === "Preview" && <section className="card"><h2>App preview</h2><p>Start your web app with your existing development tools, then open its localhost URL in your browser. The preview stays outside Omnex's privileged app window.</p><label>Local preview URL<input value={preview} onChange={e => setPreview(e.target.value)} /></label><button className="btn" onClick={() => void run(async () => { await invoke("studio_preview", { url: preview }); })}>Open local preview</button></section>}
    </fieldset>
    {output && <section className="card"><h2>Last operation</h2>{output.code !== undefined && <p>Exit code: {output.code ?? "terminated"} · {output.success ? "Passed" : "Failed"}</p>}{output.saved && <p role="status">File saved.</p>}<pre className="studio-output">{output.stdout}{output.stderr}</pre>{output.truncated && <p>Output was truncated at 256 KiB per stream.</p>}</section>}
  </div>;
}

function WriteDiff({ before, after, path }: { before: string; after: string; path: string }) {
  const lines = lineDiff(before, after);
  if (!lines) return <><p className="small muted">Change is too large for a line diff; showing both versions.</p><div className="studio-diff"><div><h3>Before</h3><pre>{before || "(new file)"}</pre></div><div><h3>After</h3><pre>{after}</pre></div></div></>;
  const added = lines.filter(l => l.kind === "add").length, removed = lines.filter(l => l.kind === "del").length;
  return <div><p><code>{path}</code> · {before === "" ? "new file · " : ""}<span className="studio-add-count">+{added}</span> <span className="studio-del-count">−{removed}</span></p>
    {added + removed === 0 ? <p className="muted">No line changes.</p> :
      <pre className="studio-output studio-line-diff" aria-label="Line changes">{withContext(lines).map((l, i) => l === null
        ? <div key={i} className="studio-gap">…</div>
        : <div key={i} className={`studio-${l.kind}`}><span className="studio-ln">{l.oldNo ?? ""}</span><span className="studio-ln">{l.newNo ?? ""}</span>{l.kind === "add" ? "+ " : l.kind === "del" ? "− " : "  "}{l.text}</div>)}</pre>}</div>;
}
