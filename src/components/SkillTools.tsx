// N196 Skills manager 2: the warning list, a skill update with the exact text that changed, and
// "Test this skill" (the graded benchmark with and without the skill, on a home model).
// The checks run in Rust (skills/guard.rs) with plain code; skill text is shown as text, never followed.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { errorText } from "../lib/api";
import { progressText, scoreText, targetName, type Summary } from "../lib/evals";
import { changeLines, changeSummary, costText, localText, shortCommit, skillTestText, warningSummary, type SkillUpdate, type SkillWarning } from "../lib/skillsSafety";
import { ModelPicker } from "./ModelPicker";

/** The plain warning list shown before install and with every update. */
export function SkillWarnings(props: { warnings: SkillWarning[]; note: string }) {
  const { warnings } = props;
  return (
    <div className="card sk-warn">
      <div className="row"><strong className={"grow " + (warnings.length ? "tone-warn" : "")}>{warningSummary(warnings)}</strong></div>
      <p className="muted small">{props.note}</p>
      {warnings.map((w, i) => (
        <div className="sk-warn-row" key={`${w.kind}-${w.file}-${i}`}>
          <div className="row small"><b className="grow">{w.label}</b><span className="muted mono">{w.file}{w.line ? `:${w.line}` : ""}{w.count > 1 ? ` · ${w.count} lines` : ""}</span></div>
          {w.excerpt && <code className="small mono wrap sk-warn-ex">{w.excerpt}</code>}
        </div>
      ))}
    </div>
  );
}

const WHERE: Record<string, string> = { claude: "Claude Code", codex: "Codex (ChatGPT)", pi: "Pi" };

/** Looks for a newer version and shows every changed line before anything is written. */
export function SkillUpdateView(props: { name: string; target: string; onBack: () => void; onDone: (msg: string) => void }) {
  const [u, setU] = useState<SkillUpdate | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void invoke<SkillUpdate>("skill_update_check", { name: props.name, target: props.target }).then(setU).catch((e) => setErr(errorText(e)));
  }, [props.name, props.target]);
  const apply = () => {
    if (!u) return;
    setBusy(true);
    setErr(null);
    invoke("skill_install", { githubUrl: u.githubUrl, targets: [u.target], commit: u.newCommit })
      .then(() => props.onDone(`Updated ${u.name} for ${WHERE[u.target] ?? u.target} to version ${shortCommit(u.newCommit)}.`))
      .catch((e) => setErr(errorText(e)))
      .finally(() => setBusy(false));
  };
  const local = u ? localText(u.local) : "";
  return (
    <div className="hf-store sk-store">
      <div className="row"><button className="link-btn" onClick={props.onBack}>← Back to installed skills</button></div>
      <h2 className="hf-title">Update {props.name} <span className="muted small">{WHERE[props.target] ?? props.target}</span></h2>
      {err && <div className="alert alert-error" role="alert">{err}</div>}
      {!u && !err && <p className="muted">Checking GitHub for a newer version…</p>}
      {u && (
        <>
          <p className="small">Installed version <span className="mono">{shortCommit(u.oldCommit)}</span> · newest <span className="mono">{shortCommit(u.newCommit)}</span></p>
          {local && <p className="small tone-warn">{local}</p>}
          {u.upToDate ? <div className="alert alert-ok" role="status">This skill is up to date. Nothing changed.</div> : (
            <>
              <p className="small"><b>{changeSummary(u.changes)}</b>. Read every change before you update. Nothing is written until you press Update.</p>
              {u.cost && <p className="muted small">{costText(u.cost)}</p>}
              {u.warnings && <SkillWarnings warnings={u.warnings} note={u.warnNote} />}
              {u.changes.map((c) => {
                const r = changeLines(c);
                return (
                  <section key={c.path}>
                    <h3 className="ins-label">{c.status === "added" ? "New file" : c.status === "removed" ? "Removed" : "Changed"}: <span className="mono">{c.path}</span>{c.editedHere && <span className="tone-warn small"> · changed on this computer</span>}</h3>
                    {r.note ? <p className="muted small">{r.note}</p> : (
                      <pre className="cw-diff">{r.lines!.map((l, k) => ("gap" in l ? <div key={k} className="gap">⋯ {l.gap} unchanged lines</div> : <div key={k} className={l.t === "+" ? "add" : l.t === "-" ? "del" : ""}>{l.t} {l.s}</div>))}</pre>
                    )}
                  </section>
                );
              })}
              <div className="row ins-actions">
                <button className="btn btn-primary" disabled={busy} onClick={apply}>{busy ? "Updating…" : `Update to ${shortCommit(u.newCommit)}`}</button>
                <button className="btn" disabled={busy} onClick={props.onBack}>Not now</button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

type TestReport = { batch: string; summaries: Summary[]; comparison: { win: number; loss: number; verdict: string; p: number } | null };

/** Runs the graded benchmark on a home model without the skill, then with it, and compares. */
export function SkillTestView(props: { name: string; target: string; onBack: () => void }) {
  const [model, setModel] = useState("");
  const [repeats, setRepeats] = useState(1);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; started: number } | null>(null);
  const [report, setReport] = useState<TestReport | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const off = listen<{ done: number; total: number }>("evals:progress", (e) =>
      setProgress((p) => ({ done: e.payload.done, total: e.payload.total, started: e.payload.done === 0 || !p ? Date.now() : p.started })));
    return () => { void off.then((f) => f()); };
  }, []);
  const [providerId, modelId] = model.split("::");
  const run = () => {
    setBusy(true); setErr(null); setReport(null); setProgress(null);
    invoke<{ report: TestReport }>("skill_test", { name: props.name, target: props.target, providerId, model: modelId, repeats })
      .then((r) => setReport(r.report))
      .catch((e) => setErr(errorText(e)))
      .finally(() => setBusy(false));
  };
  return (
    <div className="hf-store sk-store">
      <div className="row"><button className="link-btn" onClick={props.onBack}>← Back to installed skills</button></div>
      <h2 className="hf-title">Test {props.name}</h2>
      <p className="muted small">Runs the graded benchmark on a home model twice: without the skill, then with it in front of every question. Answers are checked by code, not by an AI. Nothing leaves this computer.</p>
      <div className="row wrap">
        <ModelPicker value={model} onChange={setModel} disabled={busy} emptyLabel="Pick a home model" />
        <label className="row small">Runs per question<select aria-label="Runs per question" value={repeats} disabled={busy} onChange={(e) => setRepeats(Number(e.target.value))}>{[1, 3].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
        {!busy ? <button className="btn btn-primary btn-sm" disabled={!modelId} onClick={run}>Test this skill</button> : <button className="btn btn-sm" onClick={() => void invoke("eval_stop")}>Stop</button>}
      </div>
      {busy && progress && progress.total > 0 && (
        <div className="dw-line">
          <progress aria-label="Test progress" max={progress.total} value={progress.done} />
          <div className="small muted">{progressText(progress.done, progress.total, progress.started, Date.now())}</div>
        </div>
      )}
      {err && <div className="alert alert-error" role="alert">{err}</div>}
      {report && (
        <div className="card">
          <p className="small"><b>{skillTestText(report)}</b></p>
          <table className="table"><tbody>{report.summaries.map((s, i) => (
            <tr key={i}><td>{i === 0 ? "Without the skill" : "With the skill"}</td><td className="mono small">{targetName(s)}</td><td><b>{scoreText(s)}</b></td></tr>
          ))}</tbody></table>
          <p className="muted small">Both runs are saved with your benchmark history.</p>
        </div>
      )}
    </div>
  );
}
