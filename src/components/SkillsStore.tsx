// 5.6.4: AI skills store (Installs → AI skills), same store design as the Hugging Face page.
// Search is live from skillsmp.com (skills_search, cached 6 h); a skill's files come straight
// from GitHub (skill_detail) and are copied, never run, into Claude Code's and/or Codex's
// skills folder (skill_install). Omnex only removes or updates skills it installed.
// N196: installs are pinned to the exact commit shown, the page lists every file, a warning list and the
// token cost first, updates show the exact text that changed, and Pi's skills folder is a third place.
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../lib/api";
import { codeCall } from "../lib/code";
import { MiniMarkdown } from "../lib/miniMarkdown";
import { costText, shortCommit, type SkillCost, type SkillFile, type SkillWarning } from "../lib/skillsSafety";
import { SkillTestView, SkillUpdateView, SkillWarnings } from "./SkillTools";
import { ALL_SKILL_CATEGORIES, SKILL_DOMAINS, SKILL_ROWS, browseWord, categoryTitle, compactNum, domainOf } from "../lib/skillsCatalog";

export type SkillHit = { id: string; name: string; author: string; description: string; stars: number; updated: number | null; language: string | null; githubUrl: string; skillUrl: string | null; repo: string; path: string };
type SearchResult = { skills: SkillHit[]; hasNext: boolean; remaining: number | null; keyed: boolean; cached: boolean };
type Where = "none" | "omnex" | "other";
type Target = "claude" | "codex" | "pi" | "omnex";
const LocalSkillsPanel = lazy(() => import("./localskills/LocalSkillsPanel")); // Local AI skills
type Detail = {
  name: string; title: string; description: string | null; license: string | null; repo: string; path: string; branch: string; commit: string; githubUrl: string; readme: string;
  files: SkillFile[]; totalBytes: number; installed: Record<Target, Where>; paths: Record<Target, string | null>;
  warnings: SkillWarning[]; warnNote: string; cost: SkillCost;
};
type Installed = { name: string; target: Target; description: string | null; managed: boolean; source: string | null; commit: string | null; cost: SkillCost | null };
type Filters = { query: string; category: string; sort: "stars" | "recent" };
type Agents = "both" | "claude" | "codex";
type View = { kind: "home" } | { kind: "local" } | { kind: "browse"; domain: string | null } | { kind: "results" } | { kind: "installed" };
type Tool = { kind: "update" | "test"; name: string; target: Target };

const AGENT_NAME = { claude: "Claude Code", codex: "Codex (ChatGPT)", pi: "Pi", omnex: "Omnex local AI" } as const;
const TARGETS: Target[] = ["claude", "codex", "pi", "omnex"];
const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const ago = (s: number | null) => {
  if (!s) return "";
  const d = Math.max(0, (Date.now() / 1000 - s) / 86400);
  return d < 1 ? "today" : d < 2 ? "yesterday" : d < 30 ? `${Math.floor(d)} days ago` : d < 365 ? `${Math.floor(d / 30)} months ago` : `${Math.floor(d / 365)} years ago`;
};

function Tile(props: { name: string; big?: boolean }) {
  const hue = [...props.name].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 11);
  return <div className={"hf-tile" + (props.big ? " big" : "")} style={{ background: `linear-gradient(135deg, hsl(${hue} 65% 60%), hsl(${(hue + 140) % 360} 55% 42%))` }}>{props.name[0]?.toUpperCase()}</div>;
}
const Agents = () => <><span className="ag ag-c">Claude</span><span className="ag ag-g">ChatGPT</span></>;

export function SkillsStore() {
  const [filters, setFilters] = useState<Filters>({ query: "", category: "", sort: "stars" });
  const [agents, setAgents] = useState<Agents>("both");
  const [view, setView] = useState<View>({ kind: "home" });
  const [home, setHome] = useState<SkillHit[][] | null>(null);
  const [results, setResults] = useState<SkillHit[]>([]);
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [keyed, setKeyed] = useState(false);
  const [installed, setInstalled] = useState<Installed[]>([]);
  const [detail, setDetail] = useState<{ hit: SkillHit; d: Detail | null } | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [keyOpen, setKeyOpen] = useState(false);
  const [keyText, setKeyText] = useState("");
  const [tool, setTool] = useState<Tool | null>(null);

  const targets = (agents === "both" ? ["claude", "codex"] : [agents]) as ("claude" | "codex")[];
  const installedNames = useMemo(() => new Set(installed.map((i) => i.name.toLowerCase())), [installed]);
  const isInstalled = (h: SkillHit) => installedNames.has(h.name.toLowerCase()) || installedNames.has(h.path.split("/").pop()?.toLowerCase() ?? "");

  async function run<T>(f: () => Promise<T>): Promise<T | undefined> {
    setLoading(true);
    setError(null);
    try {
      return await f();
    } catch (x) {
      setError(errorText(x));
    } finally {
      setLoading(false);
    }
  }
  const search = async (query: string, category: string, sort: string, p = 1) => {
    const r = await invoke<SearchResult>("skills_search", { query, category, sort, page: p });
    if (r.remaining !== null) setRemaining(r.remaining);
    setKeyed(r.keyed);
    return r;
  };
  const refreshInstalled = () => invoke<Installed[]>("skills_installed").then(setInstalled).catch(() => {});

  useEffect(() => {
    void refreshInstalled();
    void invoke<boolean>("skills_key_status").then(setKeyed).catch(() => {});
    // Local AI skills: "See it" / weekly picks open a skill's page here (files first, as always).
    const deep = () => { if (sessionStorage.getItem("omnex.skills.view") === "local") { sessionStorage.removeItem("omnex.skills.view"); setView({ kind: "local" }); } const u = sessionStorage.getItem("omnex.skills.open"); sessionStorage.removeItem("omnex.skills.open"); if (u) open({ id: u, name: u.split("/").pop() ?? u, author: "", description: "", stars: 0, updated: null, language: null, githubUrl: u, skillUrl: null, repo: "", path: "" }); };
    deep();
    window.addEventListener("omnex:skills-open", deep);
    void run(async () => {
      const rows = await Promise.all(SKILL_ROWS.map((r) => search(r.query, r.category, "stars").then((x) => x.skills).catch(() => [] as SkillHit[])));
      // Variety: at most two skills from the same repository per row.
      setHome(rows.map((list) => {
        const per: Record<string, number> = {};
        return list.filter((s) => (per[s.repo] = (per[s.repo] ?? 0) + 1) <= 2);
      }));
    });
    return () => window.removeEventListener("omnex:skills-open", deep);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function find(f: Filters, p = 1) {
    const query = f.query.trim() || (f.category ? browseWord(f.category) : "");
    if (!query) {
      setError("Type what you want a skill for, or pick a category.");
      return;
    }
    setFilters(f);
    setDetail(null);
    setView({ kind: "results" });
    await run(async () => {
      const r = await search(query, f.category, f.sort, p);
      setResults((prev) => (p === 1 ? r.skills : [...prev, ...r.skills.filter((s) => !prev.some((x) => x.githubUrl === s.githubUrl))]));
      setHasNext(r.hasNext);
      setPage(p);
    });
  }

  const open = (hit: SkillHit) => {
    setDetail({ hit, d: null });
    setNotice(null);
    void run(async () => setDetail({ hit, d: await invoke<Detail>("skill_detail", { githubUrl: hit.githubUrl }) }));
  };
  const openUrl = (url: string) => void invoke("skill_open", { url }).catch((x) => setError(errorText(x)));
  const install = (hit: SkillHit, to: Target[]) => {
    setBusy(true);
    setError(null);
    const commit = detail?.d && detail.hit.githubUrl === hit.githubUrl ? detail.d.commit : null;
    invoke<Detail["installed"]>("skill_install", { githubUrl: hit.githubUrl, targets: to, commit })
      .then((st) => {
        setDetail((cur) => (cur?.d && cur.hit.githubUrl === hit.githubUrl ? { ...cur, d: { ...cur.d, installed: st } } : cur));
        setNotice(`Installed ${hit.name} for ${to.map((t) => AGENT_NAME[t]).join(" and ")}. It's ready the next time you start a session.`);
        void refreshInstalled();
      })
      .catch((x) => setError(errorText(x)))
      .finally(() => setBusy(false));
  };
  // 5.10.1: install into one Code environment only (Claude Code and Codex both read it there).
  const installProject = (hit: SkillHit, env: { id: string; name: string }) => {
    setBusy(true);
    setError(null);
    const commit = detail?.d && detail.hit.githubUrl === hit.githubUrl ? detail.d.commit : null;
    invoke("skill_install", { githubUrl: hit.githubUrl, targets: [`env:${env.id}`], commit })
      .then(() => setNotice(`Installed ${hit.name} for ${env.name} only. Claude Code and Codex load it in that project's Code sessions.`))
      .catch((x) => setError(errorText(x)))
      .finally(() => setBusy(false));
  };
  const remove = (name: string, target: Target) => {
    setBusy(true);
    setError(null);
    invoke<Detail["installed"]>("skill_remove", { name, target })
      .then((st) => {
        setDetail((cur) => (cur?.d && cur.d.name === name ? { ...cur, d: { ...cur.d, installed: st } } : cur));
        setNotice(`Removed ${name} from ${AGENT_NAME[target]}.`);
        void refreshInstalled();
      })
      .catch((x) => setError(errorText(x)))
      .finally(() => setBusy(false));
  };
  const saveKey = (value: string) =>
    void invoke("skills_key_set", { secret: value })
      .then(() => { setKeyed(!!value.trim()); setKeyText(""); setKeyOpen(false); setNotice(value.trim() ? "skillsmp.com key saved in your system keychain." : "skillsmp.com key removed."); })
      .catch((x) => setError(errorText(x)));

  const bar = (
    <form className="row hf-bar" onSubmit={(e) => { e.preventDefault(); void find(filters); }}>
      <input className="input grow" aria-label="Search skills" placeholder="Search 1,000,000+ skills, e.g. pdf, code review, release notes" value={filters.query} onChange={(e) => setFilters({ ...filters, query: e.target.value })} />
      <select className="input" aria-label="Category" value={filters.category} onChange={(e) => void find({ ...filters, category: e.target.value })}>
        <option value="">All categories</option>
        {SKILL_DOMAINS.map((d) => (
          <optgroup key={d.slug} label={d.title}>
            <option value={d.slug}>{d.title} (all)</option>
            {d.categories.map((c) => <option key={c.slug} value={c.slug}>{c.title}</option>)}
          </optgroup>
        ))}
      </select>
      <select className="input" aria-label="Sort" value={filters.sort} onChange={(e) => void find({ ...filters, sort: e.target.value as Filters["sort"] })}>
        <option value="stars">★ Most stars</option>
        <option value="recent">Recently updated</option>
      </select>
      <div className="seg" role="radiogroup" aria-label="Install for">
        {(["both", "claude", "codex"] as Agents[]).map((a) => (
          <button type="button" key={a} role="radio" aria-checked={agents === a} className={agents === a ? "on" : ""} onClick={() => setAgents(a)}>{a === "both" ? "Claude + ChatGPT" : a === "claude" ? "Claude" : "ChatGPT"}</button>
        ))}
      </div>
      <button className="btn" disabled={loading}>Search</button>
      <button type="button" className="btn" onClick={() => setKeyOpen(!keyOpen)} title="Your own skillsmp.com key for more searches">{keyed ? "🔑 Key ✓" : "🔑 Key"}</button>
    </form>
  );

  const keyPanel = keyOpen && (
    <section className="card skills-key">
      <div className="row"><strong className="grow">skillsmp.com key</strong><span className="muted small">{keyed ? "A key is saved in your system keychain." : "No key: 50 free searches a day."}</span></div>
      <p className="muted small">Optional. A free skillsmp.com account also gives 50 searches a day; paid plans give 5,000 or more a month. Results are kept for 6 hours, so browsing back and forth doesn't use searches. Installing skills never uses searches.</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); saveKey(keyText); }}>
        <input className="input grow" type="password" aria-label="skillsmp.com API key" placeholder="sk_live_…" value={keyText} onChange={(e) => setKeyText(e.target.value)} />
        <button className="btn btn-primary" disabled={!keyText.trim()}>Save key</button>
        {keyed && <button type="button" className="btn" onClick={() => saveKey("")}>Remove key</button>}
        <button type="button" className="btn" onClick={() => openUrl("https://skillsmp.com/docs/api")}>Get a key ↗</button>
      </form>
    </section>
  );

  const card = (s: SkillHit) => (
    <article className="hf-card sk-card" key={s.githubUrl}>
      <button className="hf-card-main" onClick={() => open(s)} title={s.description}>
        <Tile name={s.name} />
        <span className="hf-card-text"><strong>{s.name}</strong><span className="muted small mono">{s.repo}</span></span>
      </button>
      <p className="muted small sk-desc">{s.description}</p>
      <div className="row">
        <span className="sk-stars">★ {compactNum(s.stars)}</span>
        <Agents />
        <span className="grow" />
        {isInstalled(s) ? <span className="ins-st tone-ok">✓ Installed</span> : <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => open(s)}>Install</button>}
      </div>
    </article>
  );

  const status = (
    <div className="row muted small">
      <span className="grow">
        {view.kind === "results" ? `${results.length} skills${filters.category ? ` in ${categoryTitle(filters.category)}` : ""}${filters.query.trim() ? ` for "${filters.query.trim()}"` : ""} · live from skillsmp.com` : "Live from skillsmp.com · files come straight from GitHub"}
      </span>
      {remaining !== null && !keyed && <span>{remaining} free searches left today</span>}
    </div>
  );

  const nav = (
    <div className="row chip-row sk-nav">
      <button className={`chip ${view.kind === "home" ? "on" : ""}`} onClick={() => { setDetail(null); setView({ kind: "home" }); }}>★ Featured</button>
      <button className={`chip ${view.kind === "browse" ? "on" : ""}`} onClick={() => { setDetail(null); setView({ kind: "browse", domain: null }); }}>▦ Browse categories</button>
      <button className={`chip ${view.kind === "installed" ? "on" : ""}`} onClick={() => { setDetail(null); void refreshInstalled(); setView({ kind: "installed" }); }}>✓ Installed · {new Set(installed.map((i) => i.name)).size}</button>
      {view.kind === "results" && <span className="chip on">⌕ Results</span>}
      <button className={`chip ${view.kind === "local" ? "on" : ""}`} onClick={() => { setDetail(null); setView({ kind: "local" }); }}>🧩 Local AI</button>
      <span className="grow" />
      <button className="btn btn-sm" onClick={() => openUrl("https://skillsmp.com/categories")}>Open skillsmp.com ↗</button>
    </div>
  );

  // ---- N196: update and test ----
  if (tool) {
    const back = () => { setTool(null); void refreshInstalled(); };
    return tool.kind === "update"
      ? <SkillUpdateView name={tool.name} target={tool.target} onBack={back} onDone={(m) => { setTool(null); setNotice(m); void refreshInstalled(); }} />
      : <SkillTestView name={tool.name} target={tool.target} onBack={back} />;
  }

  // ---- Skill page ----
  if (detail) {
    const { hit, d } = detail;
    const scripts = d?.files.filter((f) => f.script) ?? [];
    const inst = d ? TARGETS.filter((t) => d.installed[t] !== "none").length : 0;
    const dom = view.kind === "results" ? domainOf(filters.category) : undefined;
    return (
      <div className="hf-store sk-store">
        {bar}
        {keyPanel}
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        {notice && <div className="alert alert-ok" role="status">{notice}</div>}
        <div className="row">
          <button className="link-btn" onClick={() => setDetail(null)}>← Back to {view.kind === "results" ? "results" : view.kind === "installed" ? "installed skills" : view.kind === "browse" ? "categories" : "AI skills"}</button>
          {dom && <span className="muted small">/ {dom.title}{filters.category !== dom.slug ? ` / ${categoryTitle(filters.category)}` : ""}</span>}
          <span className="grow" />
          {hit.skillUrl && <button className="btn btn-sm" onClick={() => openUrl(hit.skillUrl!)}>View on skillsmp.com ↗</button>}
          <button className="btn btn-sm" onClick={() => openUrl(hit.githubUrl)}>GitHub source ↗</button>
        </div>
        <section className="hf-hero hf-feature sk-hero">
          <div className="grow">
            <div className="row ins-head"><Tile name={hit.name} big /><div><h2 className="hf-title big">{d?.title ?? hit.name}</h2><span className="muted small mono">{hit.repo}{hit.path ? ` · ${hit.path}/SKILL.md` : " · SKILL.md"}</span></div></div>
            <p className="muted ins-about">{d?.description ?? hit.description}</p>
            <div className="row chip-row">
              <Agents />
              {d?.license && <span className="chip static">{d.license.length > 30 ? "License in repo" : d.license}</span>}
              {hit.updated && <span className="chip static">Updated {ago(hit.updated)}</span>}
              {d && <span className="chip static">{scripts.length ? `${scripts.length} script${scripts.length > 1 ? "s" : ""} (not run by Omnex)` : "No scripts"}</span>}
              {d && <span className="chip static" title={`Branch ${d.branch}, commit ${d.commit}. Omnex installs exactly this version.`}>Version {shortCommit(d.commit)}</span>}
              {d && <span className="chip static" title="About 4 characters a token">{costText(d.cost)}</span>}
            </div>
            <div className="row ins-actions">
              <button className="btn btn-primary" disabled={busy || !d} onClick={() => install(hit, targets)}>{busy ? "Installing…" : `Install to ${targets.map((t) => (t === "claude" ? "Claude Code" : "Codex")).join(" + ")}`}</button>
              {agents === "both" && <><button className="btn" disabled={busy || !d} onClick={() => install(hit, ["claude"])}>Claude Code only</button><button className="btn" disabled={busy || !d} onClick={() => install(hit, ["codex"])}>Codex only</button></>}
              <ProjectPick disabled={busy || !d} onPick={(env) => installProject(hit, env)} />
              <button className="btn" disabled={busy || !d} onClick={() => install(hit, ["omnex"])} title="Omnex's own local models (Local AI tab)">Omnex local AI</button>
            </div>
          </div>
          <div className="hf-stats">
            {[[`★ ${compactNum(hit.stars)}`, "GitHub stars"], [d ? `${d.files.length} · ${kb(d.totalBytes)}` : "…", "files"], [d ? String(scripts.length) : "…", "scripts"], [d ? `${inst} of 3` : "…", "coding AIs have it"]].map(([a, b]) => (
              <div className="hf-stat" key={b}><strong>{a}</strong><span className="muted small">{b}</span></div>
            ))}
          </div>
        </section>
        {!d ? (
          <p className="muted">{loading ? "Reading the skill's files from GitHub…" : "Couldn't load this skill."}</p>
        ) : (
          <div className="ins-cols">
            <section>
              <h3 className="ins-label">SKILL.md</h3>
              <div className="hf-card hf-readme">{d.readme ? <MiniMarkdown text={d.readme} onLink={(u) => (/^https:\/\/(github\.com|skillsmp\.com)\//.test(u) ? openUrl(u) : setNotice(`Link in the skill: ${u}`))} /> : <p className="muted">This SKILL.md has no text after its header.</p>}</div>
            </section>
            <section>
              <h3 className="ins-label">Where it installs</h3>
              <div className="card sk-where">
                {TARGETS.map((t) => {
                  const st = d.installed[t];
                  return (
                    <div className="row sk-where-row" key={t}>
                      <div className="grow"><strong>{AGENT_NAME[t]}</strong><span className="muted small mono wrap sk-path">{d.paths[t] ?? ""}</span></div>
                      <span className={`ins-st tone-${st === "none" ? "muted" : "ok"}`}>{st === "none" ? "Not installed" : st === "omnex" ? "✓ Installed" : "✓ Already there"}</span>
                      {st === "omnex" ? <><button className="btn btn-sm" disabled={busy} onClick={() => install(hit, [t])}>Update</button><button className="btn btn-sm" disabled={busy} onClick={() => remove(d.name, t)}>Remove</button></>
                        : st === "none" ? <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => install(hit, [t])}>Install</button> : null}
                    </div>
                  );
                })}
              </div>
              <h3 className="ins-label">Warnings</h3>
              <SkillWarnings warnings={d.warnings} note={d.warnNote} />
              <h3 className="ins-label">All {d.files.length} files</h3>
              <div className="card sk-files">
                {d.files.map((f) => <div className="row small mono" key={f.path} title={`SHA-256 ${f.sha256}`}><span className="grow wrap">{f.script ? "⚙ " : ""}{f.path}{f.text ? "" : " (not text)"}</span><span className="muted">{kb(f.bytes)}</span></div>)}
              </div>
              <div className="hf-card ins-tip">
                <strong>Before you install</strong>{" "}
                <span className="muted">Skills are instructions from GitHub that your coding AI follows when a task needs them. Omnex copies only these files and never runs them.{scripts.length ? ` This skill includes ${scripts.length} script${scripts.length > 1 ? "s" : ""} (marked ⚙) your coding AI may run when it uses the skill, so open the GitHub source and check them first.` : ""} Stars and categories come from skillsmp.com and are not a safety review.</span>
              </div>
            </section>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="hf-store sk-store">
      {bar}
      {keyPanel}
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {notice && <div className="alert alert-ok" role="status">{notice}</div>}
      {nav}

      {view.kind === "home" && (
        !home ? <p className="muted">{loading ? "Loading popular skills from skillsmp.com…" : "skillsmp.com could not be reached."}</p> : (
          <>
            {home[0]?.[0] && (() => {
              const top = home[0][0];
              return (
                <section className="hf-hero hf-feature sk-hero">
                  <div className="grow">
                    <span className="chip static">★ Most popular skill</span>
                    <div className="row ins-head"><Tile name={top.name} big /><div><h2 className="hf-title big">{top.name}</h2><span className="muted small mono">{top.repo}</span></div></div>
                    <p className="muted ins-about">{top.description}</p>
                    <div className="row chip-row"><Agents />{top.updated && <span className="chip static">Updated {ago(top.updated)}</span>}</div>
                    <div className="row ins-actions"><button className="btn btn-primary" onClick={() => open(top)}>{isInstalled(top) ? "✓ Installed · Details" : "See files & install"}</button><button className="btn" onClick={() => openUrl(top.githubUrl)}>View source ↗</button></div>
                  </div>
                  <div className="hf-stats">
                    {[[`★ ${compactNum(top.stars)}`, "GitHub stars"], ["1M+", "skills on skillsmp"], [String(SKILL_DOMAINS.length), "domains"], ["2", "coding AIs"]].map(([a, b]) => <div className="hf-stat" key={b}><strong>{a}</strong><span className="muted small">{b}</span></div>)}
                  </div>
                </section>
              );
            })()}
            <div className="row chip-row">
              {SKILL_DOMAINS.slice(0, 9).map((d) => <button key={d.slug} className="chip" onClick={() => setView({ kind: "browse", domain: d.slug })}>{d.icon} {d.title}</button>)}
              <button className="chip link-chip" onClick={() => setView({ kind: "browse", domain: null })}>All {SKILL_DOMAINS.length} domains →</button>
            </div>
            {SKILL_ROWS.map((r, i) => home[i]?.length ? (
              <section className="hf-row" key={r.title}>
                <div className="row"><h3 className="grow">{r.title} <span className="muted small ins-hint">{r.hint}</span></h3><button className="link-btn" onClick={() => void find({ query: r.query, category: r.category, sort: "stars" })}>See all →</button></div>
                <div className="hf-grid">{home[i].slice(1 * (i === 0 ? 1 : 0), (i === 0 ? 1 : 0) + 4).map(card)}</div>
              </section>
            ) : null)}
            {status}
          </>
        )
      )}

      {view.kind === "browse" && (
        <>
          <div className="row"><h3 className="grow">Browse by category <span className="muted small ins-hint">{SKILL_DOMAINS.length} domains · {ALL_SKILL_CATEGORIES.length - SKILL_DOMAINS.length} categories · a skill can be in more than one</span></h3></div>
          <div className="hf-grid">
            {SKILL_DOMAINS.map((d) => (
              <button className={"hf-card sk-domain" + (view.domain === d.slug ? " on" : "")} key={d.slug} onClick={() => setView({ kind: "browse", domain: d.slug })}>
                <span className="row"><span className="sk-dom-icon">{d.icon}</span><span className="hf-card-text"><strong>{d.title}</strong><span className="muted small">{compactNum(d.count)} skills</span></span></span>
                <span className="muted small ell-2">{d.categories.slice(0, 3).map((c) => c.title).join(" · ")}</span>
              </button>
            ))}
          </div>
          {view.domain && (() => {
            const d = SKILL_DOMAINS.find((x) => x.slug === view.domain)!;
            return (
              <section className="card">
                <div className="row"><strong className="grow">{d.title} <span className="muted small">{compactNum(d.count)} skills · pick a category</span></strong><button className="btn btn-sm" onClick={() => void find({ query: "", category: d.slug, sort: filters.sort })}>All of {d.title} →</button></div>
                <div className="row chip-row sk-cats">{d.categories.map((c) => <button key={c.slug} className="chip" onClick={() => void find({ query: "", category: c.slug, sort: filters.sort })}>{c.title} <span className="muted">{compactNum(c.count)}</span></button>)}</div>
              </section>
            );
          })()}
          <p className="muted small">Categories, GitHub stars and recency come from skillsmp.com and only help sort the list. They are not a safety review: every skill's page lists its files before you install it.</p>
        </>
      )}

      {view.kind === "results" && (
        <>
          {status}
          {loading && !results.length ? <p className="muted">Searching skillsmp.com…</p> : results.length ? <div className="hf-grid">{results.map(card)}</div> : <p className="muted">No skills match. Try another word or category.</p>}
          {hasNext && <div className="row"><button className="btn" disabled={loading} onClick={() => void find(filters, page + 1)}>{loading ? "Loading…" : "Load more"}</button><span className="muted small">Each page is one search.</span></div>}
        </>
      )}

      {view.kind === "local" && <Suspense fallback={<p className="muted">Loading…</p>}><LocalSkillsPanel /></Suspense>}
      {view.kind === "installed" && (
        <>
          <p className="muted small">Skills in Claude Code's (~/.claude/skills), Codex's (~/.codex/skills) and Pi's (~/.pi/agent/skills) folders. Omnex can check, update or remove the ones it installed.</p>
          {installed.length ? (
            <div className="hf-grid">
              {installed.map((s) => (
                <article className="hf-card sk-card" key={`${s.target}:${s.name}`}>
                  <div className="hf-card-main"><Tile name={s.name} /><span className="hf-card-text"><strong>{s.name}</strong><span className="muted small">{AGENT_NAME[s.target]}{s.managed ? " · installed by Omnex" : ""}</span></span></div>
                  <p className="muted small sk-desc">{s.description ?? ""}</p>
                  {s.cost && <p className="muted small">{costText(s.cost)}{s.commit ? ` · version ${shortCommit(s.commit)}` : ""}</p>}
                  <div className="row"><span className="ins-st tone-ok grow">✓ Installed</span>
                    {s.managed && s.source && <button className="btn btn-sm" disabled={busy} onClick={() => setTool({ kind: "update", name: s.name, target: s.target })}>Check for update</button>}
                    <button className="btn btn-sm" disabled={busy} onClick={() => setTool({ kind: "test", name: s.name, target: s.target })}>Test this skill</button>
                    {s.managed && s.source && <button className="btn btn-sm" onClick={() => open({ id: s.source!, name: s.name, author: "", description: s.description ?? "", stars: 0, updated: null, language: null, githubUrl: s.source!, skillUrl: null, repo: s.source!.split("/").slice(3, 5).join("/"), path: "" })}>Details</button>}
                    {s.managed && <button className="btn btn-sm" disabled={busy} onClick={() => remove(s.name, s.target)}>Remove</button>}
                  </div>
                </article>
              ))}
            </div>
          ) : <p className="muted">No skills installed yet. Find one under Featured or Browse categories.</p>}
        </>
      )}
    </div>
  );
}

/** 5.10.1: "One project only…" — the Code environments a skill can be installed into. */
function ProjectPick(props: { disabled: boolean; onPick: (env: { id: string; name: string }) => void }) {
  const [envs, setEnvs] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    void codeCall<{ envs: { id: string; name: string }[] }>({ type: "state" }).then((s) => setEnvs(s.envs ?? [])).catch(() => {});
  }, []);
  if (!envs.length) return null;
  return (
    <select className="input" aria-label="Install for one project only" value="" disabled={props.disabled} onChange={(e) => { const env = envs.find((x) => x.id === e.target.value); if (env) props.onPick(env); }}>
      <option value="">One project only…</option>
      {envs.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
    </select>
  );
}
