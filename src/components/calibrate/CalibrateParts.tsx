// Calibration window parts on the redesign's shared pieces (modal, card, btn, badge, input): the start screen
// (who is calibrating, length, reminders, "Continue (step 18 of 42)" / "Start over", every section with "last
// calibrated", "needs a refresh" and Run alone) and the summary (score per section, what improved, the
// before/after reveal). Pure props in, callbacks out; CalibrateDialog.tsx holds the state.
import { useState } from "react";
import { formatImprovement, reveal } from "../../lib/calibrate/apply";
import type { ProfileList } from "../../lib/calibrate/profiles";
import { ago, type RemindPick } from "../../lib/calibrate/remind";
import { lengthHint } from "../../lib/calibrate/progress";
import { LENGTHS, type CalTool, type Length, type Progress, type Summary } from "../../lib/calibrate/types";

export function StartScreen(props: {
  tool: CalTool;
  progress: Progress;
  profiles: ProfileList;
  length: Length;
  remind: RemindPick;
  resume: string | null;
  refresh: Record<string, string[]>;
  pick: string | null;
  now: number;
  onProfile: (id: string) => void;
  onAddProfile: (name: string) => void;
  onLength: (l: Length) => void;
  onRemind: (r: RemindPick) => void;
  onStart: (only?: string[]) => void;
  onResume: () => void;
}) {
  const [name, setName] = useState("");
  const p = props.progress;
  return (
    <div className="cal-start">
      <div className="cal-opts">
        <label className="cal-opt">
          <span className="muted small">Who's calibrating</span>
          <select className="input" aria-label="Who's calibrating" value={p.profile} onChange={(e) => props.onProfile(e.target.value)}>
            {props.profiles.list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
        <form className="cal-opt cal-add" onSubmit={(e) => (e.preventDefault(), name.trim() && (props.onAddProfile(name), setName("")))}>
          <span className="muted small">Add a person</span>
          <span className="row" style={{ gap: 6 }}>
            <input className="input" aria-label="New person's name" placeholder="Name" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} />
            <button className="btn btn-sm" type="submit" disabled={!name.trim()}>Add</button>
          </span>
        </form>
        <div className="cal-opt">
          <span className="muted small">Length</span>
          <div className="cal-seg" role="radiogroup" aria-label="Length">
            {LENGTHS.map((l) => (
              <button key={l.id} type="button" role="radio" aria-checked={props.length === l.id} className={`btn btn-sm ${props.length === l.id ? "btn-primary" : ""}`} title={lengthHint(props.tool, l.id)} onClick={() => props.onLength(l.id)}>{l.label}</button>
            ))}
          </div>
        </div>
        <label className="cal-opt">
          <span className="muted small">Remind me</span>
          <select className="input" aria-label="Remind me to calibrate" value={props.remind} onChange={(e) => props.onRemind(e.target.value === "help" ? "help" : "never")}>
            <option value="never">Never (only when I press the button)</option>
            <option value="help">When it would help (at most weekly)</option>
          </select>
        </label>
      </div>
      <div className="cal-go card">
        {props.resume ? (
          <>
            <button className="btn btn-primary" onClick={props.onResume}>{props.resume}</button>
            <button className="btn" onClick={() => props.onStart()}>Start over</button>
          </>
        ) : (
          <button className="btn btn-primary" onClick={() => props.onStart()}>Start ({lengthHint(props.tool, props.length)})</button>
        )}
        <span className="muted small">Stop any time: what you did so far is applied right away, and you can continue later. Running it again builds on what it learned.</span>
      </div>
      <ul className="cal-sections" aria-label="Sections">
        {props.tool.sections.map((s) => {
          const m = p.sections[s.id];
          const why = props.refresh[s.id] ?? [];
          return (
            <li key={s.id} className="cal-sec card">
              <span className="cal-sec-ico" aria-hidden>{s.icon ?? "•"}</span>
              <span className="grow">
                <b>{s.title}</b> {props.pick === s.id && <span className="badge">Today's pick</span>} {why.length > 0 && <span className="badge badge-warn" title={why.join(" ")}>Needs a refresh</span>}
                <br />
                <span className="muted small">{s.blurb}</span>
                <br />
                <span className="small">Last calibrated: {m ? ago(m.lastAt, props.now) : "never"}{m?.score != null ? ` · score ${m.score}` : ""}</span>
                {why.length > 0 && <span className="small tone-warn"> · {why.join(" ")}</span>}
              </span>
              <button className="btn btn-sm" onClick={() => props.onStart([s.id])}>Run alone</button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function SummaryScreen(props: { tool: CalTool; summary: Summary; canContinue: string | null; onContinue: () => void; onDone: () => void; onAgain: () => void }) {
  const s = props.summary;
  const r = reveal(s.improvements);
  const title = (id: string) => props.tool.sections.find((x) => x.id === id)?.title ?? id;
  const scored = Object.entries(s.scores).filter(([, v]) => v !== null) as [string, number][];
  return (
    <div className="cal-summary">
      <h3>{s.finished ? "All done! Everything is applied." : "Stopped. What you did so far is applied."}</h3>
      {r && (
        <div className="cal-reveal card" aria-label="Before and after">
          <span className="muted small">Accuracy</span>
          <span className="cal-reveal-num"><s>{r.before}%</s> → <b>{r.after}%</b></span>
          <div className="install-bar" aria-hidden><i style={{ width: `${r.after}%` }} /></div>
        </div>
      )}
      {scored.length > 0 && (
        <ul className="cal-scores" aria-label="Score per section">
          {scored.map(([id, v]) => <li key={id} className="badge">{title(id)}: {v}{v >= 90 ? " ★" : ""}</li>)}
        </ul>
      )}
      <h4>What changed</h4>
      {s.improvements.length ? (
        <ul className="cal-imps">{s.improvements.map((i, k) => <li key={k} className={i.kept ? "" : "muted"}>{formatImprovement(i)}</li>)}</ul>
      ) : (
        <p className="muted small">Nothing new to apply yet: do a few more steps and stop again.</p>
      )}
      <p className="small muted">{s.steps.done} steps done, {s.steps.skipped} skipped, of {s.steps.total}.</p>
      <div className="modal-actions">
        {props.canContinue && <button className="btn btn-primary" onClick={props.onContinue}>{props.canContinue}</button>}
        {!props.canContinue && <button className="btn" onClick={props.onAgain}>Calibrate again</button>}
        <button className={`btn ${props.canContinue ? "" : "btn-primary"}`} onClick={props.onDone}>Done</button>
      </div>
    </div>
  );
}
