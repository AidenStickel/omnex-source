// AI skills → Local AI: every skill Omnex's local models can use (Omnex's folder, your own, and read-only
// the ones in Claude Code's, Codex's and Pi's folders) with its source, on/off, trust, risk check, test
// result, short version, memory and stats; the settings; weekly update checks and picks; the starter pack.
import { useEffect, useMemo, useState } from "react";
import "./localSkills.css";
import { invoke } from "@tauri-apps/api/core";
import { api, errorText, workspaces, type Project } from "../../lib/api";
import { askYes } from "../../lib/ask";
import { localModels, ls, type LocalSkill } from "../../lib/localSkills";
import { SK, sortAndFilter, sourceLabel, testLabel, weeklyDue } from "../../lib/localSkillsLogic";
import { SkillUpdateView, SkillWarnings } from "../SkillTools";
import { SkillEditor, type Draft } from "./SkillEditor";
import { SkillStats } from "./SkillStats";
import { LocalSkillsSettings } from "./LocalSkillsSettings";
import { ScheduleSkill } from "./SkillStep";

type Model = { providerId: string; model: string };
const MODEL_KEY = "omnex.localSkills.model";
const UPDATE_KEY = "omnex.localSkills.updateCheck";
const keyOf = (m: Model) => `${m.providerId}::${m.model}`;

export default function LocalSkillsPanel() {
  const [skills, setSkills] = useState<LocalSkill[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [model, setModel] = useState<Model | null>(null);
  const [cap, setCap] = useState<{ tools: boolean; note: string } | null>(null);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editor, setEditor] = useState<Draft | null>(null);
  const [stats, setStats] = useState<{ name: string | null } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ short: string; notes: string | null } | null>(null);
  const [updates, setUpdates] = useState<string[]>([]);
  const [updating, setUpdating] = useState<string | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [project, setProject] = useState("");
  const [sets, setSets] = useState<Record<string, string[]>>({});
  const [share, setShare] = useState("private");
  const [schedule, setSchedule] = useState<string | null>(null);
  const [fromChat, setFromChat] = useState<string | null>(null);

  const refresh = () => ls.list().then(setSkills).catch((e) => setError(errorText(e)));
  useEffect(() => {
    void refresh();
    void localModels().then((list) => {
      setModels(list);
      const saved = localStorage.getItem(MODEL_KEY);
      setModel(list.find((m) => keyOf(m) === saved) ?? list[0] ?? null);
    });
    void workspaces.projects().then(setProjects).catch(() => {});
    void ls.projectSets().then(setSets).catch(() => {});
    void api.settingsAll().then((s) => setShare(s[SK.share] || "private")).catch(() => {});
    // AI Chat's "Save what we just did as a skill".
    const cid = sessionStorage.getItem("omnex.skills.fromChat");
    sessionStorage.removeItem("omnex.skills.fromChat");
    if (cid) setFromChat(cid);
  }, []);
  useEffect(() => {
    if (fromChat && model) setEditor({ name: "", description: "", body: "", tags: "", editing: false });
  }, [fromChat, model]);
  useEffect(() => {
    if (!model) return;
    localStorage.setItem(MODEL_KEY, keyOf(model));
    void ls.models().then((m) => setCap(m[keyOf(model)] ?? null)).catch(() => {});
  }, [model]);
  // Weekly: look for newer versions of skills Omnex installed from GitHub (nothing changes until you approve).
  useEffect(() => {
    const managed = skills.filter((s) => s.managed && s.source === "omnex");
    if (!managed.length || !weeklyDue(Number(localStorage.getItem(UPDATE_KEY) ?? 0), Date.now())) return;
    localStorage.setItem(UPDATE_KEY, String(Date.now()));
    void Promise.all(managed.map((s) => invoke<{ upToDate: boolean }>("skill_update_check", { name: s.name, target: "omnex" }).then((r) => (r.upToDate ? null : s.name)).catch(() => null))).then((x) => setUpdates(x.filter((n): n is string => !!n)));
  }, [skills]);

  const act = async (label: string, f: () => Promise<unknown>, done?: string) => {
    setBusy(label);
    setError(null);
    try {
      await f();
      if (done) setNotice(done);
      await refresh();
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(null);
  };
  // "Works with your model: yes / partly / no" after install: one test at a time, in the background.
  const testAll = async (names: string[]) => {
    if (!model || !names.length) return;
    setNotice(`Testing ${names.length} skill${names.length > 1 ? "s" : ""} on ${model.model}…`);
    const out: string[] = [];
    for (const n of names) out.push(`${n}: ${testLabel((await ls.test(n, model.providerId, model.model).catch(() => null))?.result)}`);
    setNotice(out.join(" · "));
    void refresh();
  };
  const needModel = () => {
    if (!model) setError("Start a local model first (Models page or the Home AI), then pick it here.");
    return model;
  };
  const trust = (s: LocalSkill) => void (async () => {
    if (!s.trusted && !(await askYes(`Trust ${s.name}? With "Trusted skills run freely" on, its scripts run without asking (in its work folder). A command that points outside the work folder still asks.`))) return;
    await act("trust", () => ls.set(s.name, { trusted: !s.trusted }));
  })();
  const allowRisky = (s: LocalSkill) => void (async () => {
    const list = s.warnings.map((w) => `• ${w.label} (${w.file}${w.line ? `:${w.line}` : ""})`).join("\n");
    if (!(await askYes(`${s.name} looks risky:\n${list}\n\nAllow it anyway? Only do this if you read its files and trust where it came from.`))) return;
    await act("allow", () => ls.set(s.name, { allowRisky: true }), `${s.name} is allowed. Its scripts still ask before they run.`);
  })();
  const remove = (s: LocalSkill) => void (async () => {
    if (!(await askYes(`Remove ${s.name}? Its folder in Omnex's skills folder is deleted, with its notes. This can't be undone.`))) return;
    await act("remove", () => ls.remove(s.name), `Removed ${s.name}.`);
  })();
  const publish = (s: LocalSkill) => void (async () => {
    if (!(await askYes(`Publish ${s.name} to your GitHub as a new public repository (omnex-skill-${s.name})? Anyone will be able to see it.`))) return;
    await act("publish", async () => setNotice(await ls.publish(s.name, true)));
  })();
  const openDetail = (s: LocalSkill) => {
    if (open === s.name) return setOpen(null);
    setOpen(s.name);
    setDetail(null);
    void ls.get(s.name).then((d) => setDetail({ short: d.short, notes: d.notes })).catch(() => {});
  };
  const edit = (s: LocalSkill) => void ls.get(s.name).then((d) => setEditor({ name: s.source === "own" ? s.name : `${s.name}-mine`, description: s.description, body: d.body, tags: s.tags.join(", "), editing: s.source === "own" }));
  const inSet = (n: string) => !project || !sets[project] || sets[project].includes(n);
  const toggleSet = (n: string) => {
    const cur = sets[project] ?? skills.map((s) => s.name);
    const next = cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n];
    void ls.projectSet(project, next).then(setSets);
  };
  const cats = useMemo(() => [...new Set(skills.map((s) => s.category).filter(Boolean))].sort(), [skills]);
  const shown = sortAndFilter(skills.filter((s) => !cat || s.category === cat), q);
  const on = skills.filter((s) => s.enabled && !s.blocked).length;

  if (updating) return <SkillUpdateView name={updating} target="omnex" onBack={() => setUpdating(null)} onDone={(m) => { setUpdating(null); setUpdates((u) => u.filter((n) => n !== updating)); setNotice(m); void refresh(); }} />;
  return (
    <div className="lsk-page">
      <section className="st-hero st-hero-plain">
        <div className="st-hero-main">
          <span className="chip static st-hero-chip">Local AI</span>
          <h2 className="st-hero-title">Skills for your local models</h2>
          <p className="muted st-hero-text">Your local models see each skill's name and description, and load the full instructions only when a skill is used (type /skill-name, or let Omnex pick). Scripts ask first and run in Documents\Omnex\Skills.</p>
          <div className="row st-hero-actions">
            <button className="btn btn-primary" onClick={() => setEditor({ name: "", description: "", body: "", tags: "", editing: false })}>New skill</button>
            <button className="btn" disabled={!!busy} onClick={() => void act("starter", async () => { const n = await ls.starter(false); setNotice(n.length ? `Added ${n.join(", ")}.` : "The starter pack is already here."); if (n.length) void testAll(n); })}>Add the starter pack</button>
            <button className="btn" disabled={!model || !!busy} onClick={() => void testAll(skills.filter((s) => s.enabled && !s.blocked && (!s.test || s.test.model !== (model ? keyOf(model) : ""))).map((s) => s.name))} title="Test every skill not yet tested on this model">Test untested</button>
            <button className="btn" onClick={() => setStats({ name: null })}>Recent runs</button>
          </div>
        </div>
        <div className="st-stats">
          <div className="st-stat"><span className="muted small">Skills</span><strong>{skills.length}</strong></div>
          <div className="st-stat"><span className="muted small">On</span><strong>{on}</strong></div>
        </div>
      </section>
      {error && <div className="alert alert-error" role="alert" onClick={() => setError(null)}>{error}</div>}
      {notice && <div className="alert alert-ok" role="status" onClick={() => setNotice(null)}>{notice}</div>}
      <section className="card row">
        <span className="muted small">Model for tests and helpers</span>
        <select className="input" value={model ? keyOf(model) : ""} onChange={(e) => setModel(models.find((m) => keyOf(m) === e.target.value) ?? null)} aria-label="Local model">
          {!models.length && <option value="">No local model is running</option>}
          {models.map((m) => <option key={keyOf(m)} value={keyOf(m)}>{m.model}</option>)}
        </select>
        <span className="muted small grow">{cap ? (cap.tools ? "✓ Calls tools" : "Uses the text protocol (no tool calling)") : "Tool calling not tested yet"}</span>
        <button className="btn btn-sm" disabled={!model || !!busy} onClick={() => { const m = needModel(); if (m) void act("check", async () => setCap(await ls.modelCheck(m.providerId, m.model, true))); }}>Test tool calling</button>
      </section>
      <LocalSkillsSettings onShare={setShare} />
      {updates.length > 0 && (
        <section className="card">
          <strong>Updates</strong>
          {updates.map((n) => <div className="row" key={n}><span className="grow">{n} has a newer version on GitHub.</span><button className="btn btn-sm btn-primary" onClick={() => setUpdating(n)}>See what changed</button></div>)}
        </section>
      )}
      {editor && <SkillEditor start={editor} model={model} conversationId={fromChat} onCancel={() => { setEditor(null); setFromChat(null); }} onSaved={(n) => { setEditor(null); setNotice(`Saved ${n}.`); void refresh().then(() => testAll([n])); }} />}
      {stats && <SkillStats name={stats.name} onClose={() => setStats(null)} />}
      <div className="row">
        <input className="input grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search skills, tags, categories" aria-label="Search local skills" />
        <select className="input" value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project skill set">
          <option value="">All projects</option>
          {projects.map((p) => <option key={p.id} value={p.id}>Set for {p.name}</option>)}
        </select>
      </div>
      {cats.length > 0 && <div className="row chip-row"><button className={"chip" + (!cat ? " on" : "")} onClick={() => setCat("")}>All</button>{cats.map((c) => <button key={c} className={"chip" + (cat === c ? " on" : "")} onClick={() => setCat(c)}>{c}</button>)}</div>}
      {!skills.length && <p className="muted">No skills yet. Add the starter pack, make your own, or install one from the store (Install → Omnex local AI).</p>}
      <div className="st-grid">
        {shown.map((s) => (
          <article key={s.name} className={"st-card lsk-card" + (s.blocked ? " lsk-block" : s.risky ? " lsk-warn" : "")}>
            <div className="row">
              <button className="link-btn" onClick={() => void act("fav", () => ls.set(s.name, { favorite: !s.favorite }))} aria-label={s.favorite ? "Unpin" : "Pin to the top"} title="Favorites come first in every picker">{s.favorite ? "★" : "☆"}</button>
              <strong className="grow">{s.name}</strong>
              <label className="row small"><input type="checkbox" checked={s.enabled} onChange={() => void act("on", () => ls.set(s.name, { enabled: !s.enabled }))} /> On</label>
            </div>
            <p className="muted small">{s.description || "No description."}</p>
            <div className="row lsk-badges">
              <span className="chip static small">{sourceLabel(s.source)}{s.also.length ? ` + ${s.also.map(sourceLabel).join(", ")}` : ""}</span>
              <span className="chip static small" title={s.weight.reasons.join(", ")}>{s.weight.heavy ? "Heavy" : "Light"}</span>
              {s.scripts.length > 0 && <span className="chip static small">{s.scripts.length} script{s.scripts.length > 1 ? "s" : ""}</span>}
              {s.trusted && <span className="chip static small">Trusted</span>}
              {s.blocked && <span className="chip static small">Blocked: risky</span>}
              <span className="chip static small" title={s.test?.note}>{testLabel(s.test?.result)}</span>
              {s.missing.length > 0 && <span className="chip static small">Needs {s.missing.join(", ")}</span>}
              {s.tags.map((t) => <span key={t} className="chip static small">#{t}</span>)}
            </div>
            {project && <label className="row small"><input type="checkbox" checked={inSet(s.name)} onChange={() => toggleSet(s.name)} /> In this project's set</label>}
            <div className="row">
              <button className="btn btn-sm" disabled={!!busy} onClick={() => { const m = needModel(); if (m) void act(`test ${s.name}`, async () => { const r = await ls.test(s.name, m.providerId, m.model); setNotice(`${s.name}: ${testLabel(r.result)}.`); }); }}>{busy === `test ${s.name}` ? "Testing…" : "Test"}</button>
              <button className="btn btn-sm" disabled={!!busy} onClick={() => void act("simplify", () => ls.simplify(s.name, model?.providerId, model?.model), `Made a short version of ${s.name}.`)}>Simplify</button>
              <button className="btn btn-sm" onClick={() => openDetail(s)}>{open === s.name ? "Less" : "More"}</button>
            </div>
            {open === s.name && (
              <div className="lsk-editor">
                {s.warnings.length > 0 && <SkillWarnings warnings={s.warnings as never} note="Omnex looks for known risky patterns only." />}
                {s.review && <p className="small"><strong>Plain-words check:</strong> {s.review}</p>}
                {detail && <details><summary className="small">Short version (used on small models)</summary><pre className="lsk-preview">{detail.short}</pre></details>}
                {detail?.notes && <details><summary className="small">Its notes from earlier runs</summary><pre className="lsk-preview">{detail.notes}</pre><button className="btn btn-sm" onClick={() => void act("notes", () => ls.memoryClear(s.name), "Notes cleared.")}>Clear notes</button></details>}
                <div className="row">
                  <button className="btn btn-sm" onClick={() => trust(s)}>{s.trusted ? "Untrust" : "Trust"}</button>
                  {s.blocked && <button className="btn btn-sm" onClick={() => allowRisky(s)}>Allow anyway</button>}
                  <button className="btn btn-sm" disabled={!!busy} onClick={() => { const m = needModel(); if (m) void act("review", () => ls.review(s.name, m.providerId, m.model)); }}>Plain-words check</button>
                  <select className="input" value={s.background} onChange={(e) => void act("bg", () => ls.set(s.name, { background: e.target.value }))} aria-label="When it may run">
                    <option value="watched">Run only while watched</option>
                    <option value="idle">Queue scheduled runs for when the PC is idle</option>
                  </select>
                  <button className="btn btn-sm" onClick={() => edit(s)}>{s.source === "own" ? "Edit" : "Make my copy"}</button>
                  <button className="btn btn-sm" onClick={() => setStats({ name: s.name })}>Runs</button>
                  <button className="btn btn-sm" onClick={() => setSchedule(schedule === s.name ? null : s.name)}>Schedule</button>
                  <button className="btn btn-sm" onClick={() => void ls.open(s.dir)}>Folder</button>
                  {share !== "private" && <button className="btn btn-sm" onClick={() => void act("export", async () => setNotice(`Exported to ${await ls.exportSkill(s.name, true)}`))}>Export zip</button>}
                  {share === "github" && s.source === "own" && <button className="btn btn-sm" onClick={() => publish(s)}>Publish to GitHub</button>}
                  {!s.readonly && <button className="btn btn-sm btn-danger" onClick={() => remove(s)}>Remove</button>}
                </div>
                {schedule === s.name && <ScheduleSkill skill={s.name} model={model} onDone={(m) => { setSchedule(null); setNotice(m); }} />}
              </div>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
