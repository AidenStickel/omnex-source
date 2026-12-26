// A skill run while it works: the live steps card (each step, tool call and script), questions with buttons
// (choices plus "type your own"), Stop, and when it ends the output card (open / preview each file).
import { useEffect, useRef, useState } from "react";
import { claim, ls, onRunEvent, type RunEvent, type RunResult, type Step } from "../../lib/localSkills";
import { msText, percent } from "../../lib/localSkillsLogic";
import { answerYesNo, isYesNo } from "./asks";

type Question = { askId: string; text: string; choices: string[] };

export function Outputs({ files }: { files: string[] }) {
  const [shown, setShown] = useState<{ path: string; text: string } | null>(null);
  if (!files.length) return null;
  const name = (p: string) => p.split(/[\\/]/).pop() ?? p;
  return (
    <div className="lsk-outputs">
      <div className="row"><strong className="grow">Files made</strong><button className="btn btn-sm" onClick={() => void ls.open(files[0].replace(/[\\/][^\\/]+$/, ""))}>Open folder</button></div>
      {files.map((f) => (
        <div className="row lsk-file" key={f}>
          <span className="grow mono small" title={f}>{name(f)}</span>
          <button className="btn btn-sm" onClick={() => void ls.open(f)}>Open</button>
          {/\.(md|txt|csv|json|html?|log)$/i.test(f) && <button className="btn btn-sm" onClick={() => void ls.preview(f).then((text) => setShown({ path: f, text })).catch((e) => setShown({ path: f, text: String(e) }))}>Preview</button>}
        </div>
      ))}
      {shown && <pre className="lsk-preview" onClick={() => setShown(null)} title="Click to close">{shown.text}</pre>}
    </div>
  );
}

export function RunCard(props: { runId: string; skill: string; canStop: boolean; onClose?: () => void; compact?: boolean; onSpeak?: (text: string) => void }) {
  const [steps, setSteps] = useState<Step[]>([]);
  const [question, setQuestion] = useState<Question | null>(null);
  const [typed, setTyped] = useState("");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<RunResult | null>(null);
  const [plan, setPlan] = useState<{ plan: string[]; index: number } | null>(null);
  const [open, setOpen] = useState(!props.compact);
  const speak = useRef(props.onSpeak);
  speak.current = props.onSpeak;

  useEffect(() => {
    let un: (() => void) | undefined;
    void onRunEvent((e: RunEvent) => {
      if (e.runId !== props.runId) return;
      if (e.t === "step") setSteps((s) => [...s.slice(-80), { ms: e.ms, kind: e.kind, text: e.text }]);
      else if (e.t === "progress") setProgress({ done: e.done, total: e.total });
      else if (e.t === "start") setPlan({ plan: e.plan, index: e.index });
      else if (e.t === "speak") speak.current?.(e.text);
      else if (e.t === "end") { setResult(e.result); setQuestion(null); }
      else if (e.t === "ask" && claim(e.askId)) {
        if (isYesNo(e.kind)) void answerYesNo(e);
        else setQuestion({ askId: e.askId, text: e.text, choices: e.choices });
      }
    }, props.runId).then((u) => (un = u));
    return () => un?.();
  }, [props.runId]);

  const reply = (answer: string) => {
    if (!question) return;
    void ls.answer(question.askId, answer).catch(() => {});
    setQuestion(null);
    setTyped("");
  };
  const done = result && (result.status === "done" || result.status === "failed") ? result : null;
  const pct = progress ? percent(progress.done, progress.total) : null;
  return (
    <section className="card lsk-run" aria-live="polite">
      <div className="row">
        <strong className="grow">{done ? (done.status === "done" ? "✓" : "⚠") : "⏳"} Using skill: {props.skill}{plan && plan.plan.length > 1 ? ` (${plan.index + 1} of ${plan.plan.length}: ${plan.plan.join(" → ")})` : ""}</strong>
        {pct !== null && !done && <span className="chip static">{pct}%</span>}
        {done && <span className="muted small">{msText(done.ms)}{done.tokens ? ` · ${done.tokens.toLocaleString()} tokens` : ""}</span>}
        <button className="btn btn-sm btn-ghost" onClick={() => setOpen((o) => !o)} aria-expanded={open}>{open ? "Hide steps" : "Steps"}</button>
        {!done && props.canStop && <button className="btn btn-sm btn-danger" onClick={() => void ls.stop(props.runId)}>Stop</button>}
        {done && props.onClose && <button className="btn btn-sm btn-ghost" onClick={props.onClose} aria-label="Close">✕</button>}
      </div>
      {question && (
        <div className="lsk-question">
          <p>{question.text}</p>
          <div className="row chip-row">
            {question.choices.map((c) => <button key={c} className="btn btn-sm" onClick={() => reply(c)}>{c}</button>)}
          </div>
          <form className="row" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) reply(typed.trim()); }}>
            <input className="input grow" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Or type your own answer" aria-label="Your answer" />
            <button className="btn btn-sm btn-primary" disabled={!typed.trim()}>Answer</button>
          </form>
        </div>
      )}
      {open && steps.length > 0 && (
        <ol className="lsk-steps">
          {steps.map((s, i) => <li key={i} className={`lsk-step lsk-${s.kind}`}><span className="muted small mono">{msText(s.ms)}</span> <span className="lsk-kind">{s.kind}</span> {s.text}</li>)}
        </ol>
      )}
      {done?.error && <p className="muted small">The skill stopped: {done.error}</p>}
      {done && <Outputs files={done.outputs} />}
    </section>
  );
}
