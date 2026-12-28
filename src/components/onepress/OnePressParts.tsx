// One-press local AI setup: the panel's pieces (a checklist row, the run, settings and history). Loaded with the
// panel only (lazy).
import { useState } from "react";
import type { Item, Run, Settings, Specs } from "../../lib/onepress/types";
import { gb, progress, rowLine, runSummary, specLines, speedWord, stepMark } from "../../lib/onepress/view";

export function SpecsCard({ specs }: { specs: Specs }) {
  return <section className="card"><h3>This PC</h3>
    <dl className="onepress-specs">{specLines(specs).map((l) => <div className="row" key={l.label}><dt className="muted small" style={{ minWidth: 110 }}>{l.label}</dt><dd className="grow small">{l.value}</dd></div>)}</dl>
    {specs.notes.map((n) => <p className="muted small" key={n}>{n}</p>)}
  </section>;
}

export function ItemRow({ item, onToggle, disabled }: { item: Item; onToggle: () => void; disabled: boolean }) {
  const p = item.pick;
  return <article className="model-row">
    <div className="row">
      <label className="row grow" style={{ gap: 8 }}>
        <input type="checkbox" checked={item.enabled} disabled={disabled} onChange={onToggle} aria-label={`Set up ${item.label}`} />
        <strong>{item.label}</strong>
      </label>
      <span className="badge">{rowLine(item)}</span>
    </div>
    {p ? <>
      <p className="small"><strong>{p.name}</strong>{p.discovered ? " (new, not rated yet)" : ""} · quality {p.quality.toFixed(1)}/10 · {speedWord(p.speedClass)}</p>
      <p className="small">{p.fit.text}</p>
    </> : <p className="muted small">{item.note}</p>}
    {p && item.note && <p className="muted small">{item.note}</p>}
    {p && <details><summary className="small">Strengths, weaknesses and what changes</summary>
      <ul className="small">{p.strengths.map((s) => <li key={s}>+ {s}</li>)}{p.weaknesses.map((s) => <li key={s}>− {s}</li>)}</ul>
      <p className="muted small">{p.sizeMb ? `${gb(p.sizeMb)} · ` : ""}{p.quant} · {p.license}{p.installed ? " · already on this PC" : ""}</p>
      {item.writes.length > 0 && <><p className="small">Settings it sets:</p><ul className="small">{item.writes.map((w) => <li key={w.kind + w.key}>{w.about}</li>)}</ul></>}
      {item.extra.length > 0 && <p className="muted small">Also downloads {item.extra.join(", ")} for the voice meaning ladder.</p>}
      {item.ranked.length > 0 && <><p className="small">Other good fits:</p><ul className="small">{item.ranked.slice(0, 3).map((r) => <li key={r.id}>{r.name}: {r.fit.text}</li>)}</ul></>}
    </details>}
  </article>;
}

export function RunView({ run, now }: { run: Run; now: number }) {
  const pr = progress(run, now);
  return <section className="card" aria-live="polite">
    <h3>{runSummary(run)}</h3>
    <p className="mono small">{pr.bar}{pr.eta ? ` · ${pr.eta}` : ""}</p>
    <p className="muted small">File downloads show in the Downloads bar at the bottom.</p>
    <ul className="small">{run.steps.map((s, i) => <li key={i}><span className="mono">{stepMark(s.status)}</span> {s.model ? <strong>{s.model}</strong> : null} {s.line}</li>)}</ul>
    {run.tests.length > 0 && <><h4>Real test on this PC</h4><ul className="small">{run.tests.map((t) => <li key={t.model}>{t.model}: {t.error ? `failed (${t.error})` : `${t.tokS.toFixed(1)} tok/s, ${t.logic}/${t.total} logic`}</li>)}</ul></>}
  </section>;
}

export function SettingsBox({ settings, drives, onSave }: { settings: Settings; drives: { mount: string; freeMb: number }[]; onSave: (s: Settings) => void }) {
  const [budget, setBudget] = useState(settings.budgetGb ? String(settings.budgetGb) : "");
  return <details className="card"><summary><strong>Settings</strong></summary>
    <label className="row"><input type="checkbox" checked={settings.monthly} onChange={(e) => onSave({ ...settings, monthly: e.target.checked })} /> Check for better models once a month (asks before changing anything)</label>
    <label>Default size budget (GB, empty = 60% of the drive's free space)<input type="number" min={1} value={budget} onChange={(e) => setBudget(e.target.value)} onBlur={() => onSave({ ...settings, budgetGb: Number(budget) >= 1 ? Number(budget) : null })} /></label>
    <label>Default drive<select value={settings.drive ?? ""} onChange={(e) => onSave({ ...settings, drive: e.target.value || null })}>
      <option value="">The drive with the most free space</option>
      {drives.map((d) => <option key={d.mount} value={d.mount}>{d.mount} ({gb(d.freeMb)} free)</option>)}
    </select></label>
    <p className="muted small">Results and history stay on this PC.</p>
  </details>;
}

export function History({ runs }: { runs: Run[] }) {
  if (!runs.length) return null;
  return <details className="card"><summary><strong>History</strong> <span className="muted small">({runs.length})</span></summary>
    <ul className="small">{runs.map((r) => <li key={r.at}>{new Date(r.at).toLocaleString()} · {runSummary(r)}{r.from === "monthly" ? " (monthly upgrade)" : ""}</li>)}</ul>
  </details>;
}
