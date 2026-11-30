import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../lib/api";
import { ConnectionAccounts, ACCOUNTS_CHANGED } from "../components/ConnectionAccounts";

type Repo = { fullName: string; description: string | null; private: boolean; defaultBranch: string; canPush: boolean };
type Entry = { name: string; path: string; kind: string };
type File = { kind: "file"; path: string; sha: string; content: string };
type Directory = { kind: "directory"; entries: Entry[]; possiblyTruncated: boolean };
type Skill = { id: string; name: string; repo: string; path: string; sha: string; content: string; enabled: boolean; localOnly: boolean };
export function GitHubPage() {
  const [account, setAccount] = useState("");
  const [repos, setRepos] = useState<Repo[]>([]);
  const [nextPage, setNextPage] = useState(1);
  const [more, setMore] = useState(true);
  const [query, setQuery] = useState("");
  const [repo, setRepo] = useState<Repo | null>(null);
  const [branch, setBranch] = useState("");
  const [newBranch, setNewBranch] = useState("");
  const [path, setPath] = useState("");
  const [view, setView] = useState<File | Directory | null>(null);
  const [draft, setDraft] = useState("");
  const [message, setMessage] = useState("");
  const [review, setReview] = useState(false);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const generation = useRef(0);
  const dirty = view?.kind === "file" && draft !== view.content;
  const refreshSkills = () => invoke<Skill[]>("github_skills").then((s) => setSkills(Array.isArray(s) ? s : []));
  const reset = () => { generation.current++; setAccount(""); setRepos([]); setNextPage(1); setMore(true); setRepo(null); setView(null); setDraft(""); setReview(false); setNotice(""); };
  useEffect(() => {
    void refreshSkills().catch(e => setError(errorText(e)));
    const change = () => { reset(); setNotice("Account changed. Connect to load this account’s repositories."); };
    window.addEventListener(ACCOUNTS_CHANGED, change);
    return () => { generation.current++; window.removeEventListener(ACCOUNTS_CHANGED, change); };
  }, []);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setError(""); setNotice(""); try { await fn(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); } };
  const fetchRepos = async (page: number) => {
    const g = generation.current;
    const v = await invoke<{ repositories: Repo[]; hasMore: boolean }>("github_repositories", { page });
    if (g !== generation.current) return;
    setRepos(prev => page === 1 ? v.repositories : [...prev, ...v.repositories.filter(r => !prev.some(p => p.fullName === r.fullName))]);
    setMore(v.hasMore); setNextPage(page + 1);
  };
  const open = async (r: Repo, ref: string, p: string) => {
    const g = generation.current;
    const v = await invoke<File | Directory>("github_contents", { repo: r.fullName, reference: ref, path: p });
    if (g !== generation.current) return;
    setRepo(r); setBranch(ref); setPath(p); setView(v); setDraft(v.kind === "file" ? v.content : ""); setReview(false);
  };
  const skillSet = async (s: Skill, values: Partial<Skill>, remove = false) => {
    await invoke("github_skill_set", { id: s.id, enabled: values.enabled ?? s.enabled, localOnly: values.localOnly ?? s.localOnly, remove }); await refreshSkills();
  };
  return <div className="page integration-page">
    <h1>GitHub & skills</h1><p className="muted">Browse your connected repositories, review skills, and edit text files with a commit preview.</p>
    <ConnectionAccounts only="github" locked={busy || Boolean(dirty)} />
    <div className="card"><div className="row"><strong className="grow">{account ? `Connected as ${account}` : "GitHub connection"}</strong><button className="btn" disabled={busy || Boolean(dirty)} onClick={() => void run(async () => { reset(); const a = await invoke<{ login: string }>("github_account"); setAccount(a.login); await fetchRepos(1); })}>{account ? "Refresh repositories" : "Connect selected account"}</button></div>
      <p className="muted small">Choose an account above. Repository access and write permission come from its GitHub token. Protected branches still require GitHub’s normal rules.</p></div>
    {error && <div className="alert alert-error" role="alert">{error}</div>}{notice && <div className="alert" role="status">{notice}</div>}
    {busy && <p role="status">Working…</p>}
    {account && <div className="github-workspace">
      <aside className="card"><h3>Repositories ({repos.length})</h3><input aria-label="Search loaded repositories" placeholder="Search repositories…" value={query} onChange={e => setQuery(e.target.value)} />
        <p className="muted small">Search covers loaded repositories. {more ? "Load more to include the next 100." : "All accessible repositories loaded."}</p>
        <div className="repo-list">{repos.filter(r => `${r.fullName} ${r.description ?? ""}`.toLowerCase().includes(query.toLowerCase())).map(r => <button className={`repo-item ${repo?.fullName === r.fullName ? "selected" : ""}`} key={r.fullName} disabled={busy || Boolean(dirty)} onClick={() => void run(() => open(r, r.defaultBranch, ""))}><strong>{r.fullName}</strong><span className="muted small">{r.private ? "Private" : "Public"} · {r.description ?? "No description"}</span></button>)}</div>
        {more && <button className="btn" disabled={busy} onClick={() => void run(() => fetchRepos(nextPage))}>Load more repositories</button>}
      </aside>
      <section className="card github-browser">{repo ? <>
        <h3>{repo.fullName}</h3><form className="row" onSubmit={e => { e.preventDefault(); void run(() => open(repo, branch, "")); }}><label className="grow">Branch or commit<input value={branch} disabled={busy || Boolean(dirty)} onChange={e => { setBranch(e.target.value); setView(null); setPath(""); }} /></label><button className="btn" disabled={busy || Boolean(dirty)}>Open</button></form>
        <details><summary>Create a branch from {branch}</summary><form className="row" onSubmit={e => { e.preventDefault(); void run(async () => { await invoke("github_create_branch", { repo: repo.fullName, from: branch, branch: newBranch }); await open(repo, newBranch, path); setNewBranch(""); setNotice("Branch created."); }); }}><input aria-label="New branch name" value={newBranch} placeholder="feature/my-update" onChange={e => setNewBranch(e.target.value)} /><button className="btn" disabled={busy || Boolean(dirty) || !newBranch.trim()}>Create branch</button></form></details>
        <div className="row"><span className="mono grow wrap">/{path}</span><button className="btn btn-sm" disabled={busy || Boolean(dirty) || !path} onClick={() => void run(() => open(repo, branch, path.split("/").slice(0, -1).join("/")))}>Parent folder</button></div>
        {view?.kind === "directory" && <><div className="repo-list">{[...view.entries].sort((a,b) => (a.kind === "dir" ? 0 : 1) - (b.kind === "dir" ? 0 : 1) || a.name.localeCompare(b.name)).map(e => <button key={e.path} className="repo-item" disabled={busy || !["file", "dir"].includes(e.kind)} onClick={() => void run(() => open(repo, branch, e.path))}>{e.kind === "dir" ? "▸" : "▤"} {e.name}</button>)}</div>{view.possiblyTruncated && <p className="muted">GitHub limits directory listings to 1,000 entries; this folder may be incomplete.</p>}</>}
        {view?.kind === "file" && <>
          <label>File contents<textarea className="repo-editor mono" spellCheck={false} value={draft} disabled={busy || review} onChange={e => setDraft(e.target.value)} /></label>
          <p className="muted small">Original blob {view.sha.slice(0,12)} · UTF-8 text · {dirty ? "Unsaved edits — save or discard before navigating." : "Unchanged"}</p>
          {path.split("/").pop() === "SKILL.md" && <div className="skill-import"><p>Review these instructions before importing. Only this SKILL.md is imported; linked scripts, tools and dependencies are not installed. Skills guide Omnex chats and do not train model weights.</p><button className="btn" disabled={busy || Boolean(dirty)} onClick={() => void run(async () => { await invoke("github_import_skill", { repo: repo.fullName, reference: branch, path, sha: view.sha }); await refreshSkills(); setNotice("Skill imported disabled. Enable it below after review."); })}>Import reviewed skill</button></div>}
          {dirty && <><label>Commit message<input value={message} maxLength={500} placeholder="Describe this change" onChange={e => setMessage(e.target.value)} /></label><div className="row"><button className="btn btn-primary" disabled={busy || !message.trim()} onClick={() => setReview(true)}>Review commit</button><button className="btn" disabled={busy} onClick={() => { setDraft(view.content); setReview(false); }}>Discard edits</button></div></>}
          {review && <div className="commit-review"><h3>Review before committing</h3><p>Commit as <strong>{account}</strong> to <strong>{repo.fullName} → {branch}</strong></p><p>{message}</p><div className="diff-columns"><div><strong>Before</strong><pre>{view.content}</pre></div><div><strong>After</strong><pre>{draft}</pre></div></div><div className="row"><button className="btn btn-primary" disabled={busy} onClick={() => void run(async () => { const result = await invoke<{ commit: string }>("github_commit", { repo: repo.fullName, branch, path, sha: view.sha, content: draft, message, expectedLogin: account }); await open(repo, branch, path); setMessage(""); setNotice(`Committed ${result.commit.slice(0,12)}.`); })}>Confirm and commit to GitHub</button><button className="btn" disabled={busy} onClick={() => setReview(false)}>Keep editing</button></div></div>}
        </>}
      </> : <p className="muted">Select a repository to explore its files.</p>}</section>
    </div>}
    <section className="card"><h2>Installed skills</h2><p className="muted">Enabled skills are included in new Omnex chat requests. Local-only keeps their instructions out of cloud requests. This library stays on this computer and works offline after import.</p>
      {!skills.length && <p>No skills imported yet. Open a repository’s SKILL.md above to review and import it.</p>}
      {skills.map(s => <article key={s.id} className="skill-row"><div className="row"><strong className="grow">{s.name}</strong><label><input type="checkbox" disabled={busy} checked={s.enabled} onChange={e => void run(() => skillSet(s, { enabled: e.target.checked }))} /> Enabled</label><label><input type="checkbox" disabled={busy} checked={s.localOnly} onChange={e => void run(() => skillSet(s, { localOnly: e.target.checked }))} /> Local AI only</label><button className="btn btn-sm" disabled={busy} onClick={() => void run(() => skillSet(s, {}, true))}>Remove</button></div><p className="muted small wrap">{s.repo} / {s.path} · {s.sha.slice(0,12)}</p><details><summary>Review instructions</summary><pre className="skill-preview">{s.content}</pre></details></article>)}
    </section>
  </div>;
}
