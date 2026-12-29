// Calibration window: the shared stepper for every calibration tool (voice now, camera next). Loaded only when
// opened. Start screen → steps (header, step X of N with a progress bar and time left, the step card with the
// tool's live body, Back / Redo / Skip / Stop, "Nice!") → summary. Stop (or Esc, or closing) applies what was
// collected right away and keeps the place: next time it offers "Continue (step 18 of 42)". CRT Bot guides
// each step (lib/calibrate/guide.ts). Progress is saved after every step, per person.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyRun, hasUnapplied } from "../../lib/calibrate/apply";
import { crtGuide, type Guide } from "../../lib/calibrate/guide";
import { addProfile, setActive } from "../../lib/calibrate/profiles";
import { back, current, isFinished, next, record, redo, resumeInfo, skip, startRun, stepNumber } from "../../lib/calibrate/progress";
import { refreshReasons, suggestSection, type RemindPick } from "../../lib/calibrate/remind";
import { loadProgress, loadSettings, saveLength, saveProfiles, saveProgress, saveRemind, type CalSettings } from "../../lib/calibrate/store";
import { TOOL_LOADERS, TOOL_TITLES } from "../../lib/calibrate/tools";
import type { CalStep, Improvement, Json, Length, Progress, Summary } from "../../lib/calibrate/types";
import { voiceController } from "../VoiceControl";
import { StartScreen, SummaryScreen } from "./CalibrateParts";
import type { CalToolUi, ToolSignals } from "./types";
import "../../calibrate.css";

type Screen = "loading" | "missing" | "start" | "run" | "summary";

export default function CalibrateDialog(props: { tool: string; only?: string[]; onClose: () => void; load?: () => Promise<CalToolUi>; speak?: (text: string) => Promise<void> }) {
  const [ui, setUi] = useState<CalToolUi | null>(null);
  const [cs, setCs] = useState<CalSettings | null>(null);
  const [p, setP] = useState<Progress | null>(null);
  const [screen, setScreen] = useState<Screen>("loading");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [ready, setReady] = useState(false);
  const [flash, setFlash] = useState<"nice" | "retry" | null>(null);
  const [busy, setBusy] = useState(false);
  const [signals, setSignals] = useState<ToolSignals | null>(null);
  const [redos, setRedos] = useState(0);
  const guide = useRef<Guide | null>(null);
  // What a section that applies first (the blind test) already applied in this run, for the final summary.
  const earlier = useRef<Improvement[]>([]);
  // The latest progress for callbacks that fire later (a step body's auto-next after "Nice!").
  const pRef = useRef<Progress | null>(null);
  pRef.current = p;
  const title = TOOL_TITLES[props.tool] ?? "Calibrate";
  // CRT Bot's voice is Omnex's voice controller (tests pass their own `speak`).
  const makeGuide = (raw?: Record<string, string>) =>
    crtGuide({ speak: props.speak ?? ((t) => voiceController().speak(t)), stopSpeaking: () => (props.speak ? undefined : voiceController().stopSpeaking()), settings: raw });

  useEffect(() => {
    let alive = true;
    const loader = props.load ?? TOOL_LOADERS[props.tool];
    if (!loader) return void setScreen("missing");
    void Promise.all([loader(), loadSettings()]).then(async ([u, s]) => {
      if (!alive) return;
      await u.open?.();
      guide.current = makeGuide(s.raw);
      setUi(u);
      setCs(s);
      const prog = loadProgress(s.raw, u.tool, s.profile);
      setP(prog);
      if (props.only?.length) setP(startRun(prog, u.tool, { length: s.length, only: props.only, now: Date.now() })), setScreen("run");
      else setScreen("start");
      void u.signals?.().then((x) => alive && setSignals(x)).catch(() => {});
    }).catch(() => alive && setScreen("missing"));
    return () => {
      alive = false;
      guide.current?.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => ui?.close?.(), [ui]);

  const persist = useCallback((np: Progress) => {
    pRef.current = np;
    setP(np);
    void saveProgress(np).catch(() => {});
  }, []);

  const step = ui && p ? current(p, ui.tool) : null;
  /** Calibration limits fix 13: a section marked applyBefore (the camera's blind test) first applies what the earlier
   *  sections of this run collected, so it grades the reader as it is now. */
  const applyFirst = async (st: CalStep) => {
    const cur = pRef.current;
    const sec = ui?.tool.sections.find((s) => s.id === st.section);
    if (!ui || !cur?.run || !sec?.applyBefore || !hasUnapplied(cur.run, ui.tool, st.section)) return;
    setBusy(true);
    try {
      const r = await applyRun(cur, ui.tool, { now: Date.now(), finished: false, version: signals?.version });
      earlier.current.push(...r.summary.improvements);
      persist({ ...r.progress, history: cur.history });
    } finally {
      setBusy(false);
    }
  };
  // CRT Bot demonstrates and says each step; the body listens only after he has finished.
  useEffect(() => {
    if (screen !== "run" || !step) return;
    let alive = true;
    setReady(false);
    setFlash(null);
    void (async () => {
      await applyFirst(step).catch(() => {});
      if (!alive) return;
      await (guide.current?.step(step) ?? Promise.resolve());
      if (alive) setReady(true);
    })();
    return () => void (alive = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, step?.id, p?.run?.startedAt]);

  const finish = async (np: Progress, finished: boolean) => {
    if (!ui) return;
    setBusy(true);
    guide.current?.stop();
    const r = await applyRun(np, ui.tool, { now: Date.now(), finished, version: signals?.version });
    // What the blind test applied first belongs to this run's summary too.
    const sum = earlier.current.length ? { ...r.summary, improvements: [...earlier.current, ...r.summary.improvements] } : r.summary;
    earlier.current = [];
    persist(sum === r.summary ? r.progress : { ...r.progress, history: [...r.progress.history.slice(0, -1), sum] });
    setSummary(sum);
    setScreen("summary");
    setBusy(false);
    guide.current = makeGuide(cs?.raw);
    void guide.current.say(finished ? "All done! I've applied everything." : "Okay, stopping here. I've applied what we did so far.", "happy");
  };

  const stop = () => {
    const cur = pRef.current;
    if (cur?.run && !busy) void finish(cur, false);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (screen === "run") stop();
      else if (!busy) props.onClose();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const onSample = (value: Json, ok?: boolean) => {
    const p = pRef.current;
    if (!p) return;
    persist(record(p, { at: Date.now(), ok, value }));
    if (ok !== undefined) {
      setFlash(ok ? "nice" : "retry");
      guide.current?.cheer(ok);
    }
  };
  const onNext = () => {
    const p = pRef.current;
    if (!p || busy) return;
    const np = next(p);
    if (isFinished(np)) void finish(np, true);
    else persist(np);
  };
  const begin = (only?: string[]) => {
    if (!ui || !p || !cs) return;
    persist(startRun(p, ui.tool, { length: cs.length, only, now: Date.now() }));
    setScreen("run");
  };
  const switchProfile = async (pl: CalSettings["profiles"], id: string) => {
    if (!ui || !cs) return;
    const list = setActive(pl, id);
    await saveProfiles(list).catch(() => {});
    const s = await loadSettings();
    setCs(s);
    setP(loadProgress(s.raw, ui.tool, s.profile));
  };

  const refresh = useMemo(() => {
    const out: Record<string, string[]> = {};
    if (ui && p && signals) for (const s of ui.tool.sections) out[s.id] = refreshReasons(p.sections[s.id] ?? null, { ...signals.sections[s.id], version: signals.version });
    return out;
  }, [ui, p, signals]);

  const run = p?.run;
  const left = ui && run ? run.plan.slice(run.at).reduce((n, id) => n + (ui.tool.steps.find((s) => s.id === id)?.seconds ?? 8), 0) : 0;
  const Body = ui?.Body;
  return (
    <div className="modal-backdrop cal-backdrop" onClick={() => screen !== "run" && !busy && props.onClose()}>
      <div className="modal cal-modal" role="dialog" aria-modal="true" aria-labelledby="cal-title" onClick={(e) => e.stopPropagation()}>
        <header className="cal-head row">
          <h2 id="cal-title" className="grow">{title}</h2>
          {cs && p && <span className="muted small">{cs.profiles.list.find((x) => x.id === p.profile)?.name}</span>}
          {screen === "run" ? <button className="btn btn-sm" disabled={busy} onClick={stop}>Stop</button> : <button className="btn btn-sm" disabled={busy} onClick={props.onClose}>Close</button>}
        </header>
        {screen === "loading" && <p className="muted" role="status">Getting ready…</p>}
        {screen === "missing" && <p role="status">This calibration isn't available yet. It arrives with the camera update.</p>}
        {screen === "start" && ui && p && cs && (
          <StartScreen
            tool={ui.tool} progress={p} profiles={cs.profiles} length={cs.length} remind={cs.remind} resume={resumeInfo(p)?.label ?? null} refresh={refresh} pick={suggestSection(ui.tool, p)} now={Date.now()}
            onProfile={(id) => void switchProfile(cs.profiles, id)}
            onAddProfile={(name) => { const r = addProfile(cs.profiles, name, Date.now()); if (r.id) void switchProfile(r.list, r.id); }}
            onLength={(l: Length) => (setCs({ ...cs, length: l }), void saveLength(l).catch(() => {}))}
            onRemind={(r: RemindPick) => (setCs({ ...cs, remind: r }), void saveRemind(r).catch(() => {}))}
            onStart={begin}
            onResume={() => setScreen("run")}
          />
        )}
        {screen === "run" && ui && p && run && !run.plan.length && (
          <p role="status">
            Nothing to do at this length. <button className="btn btn-sm" onClick={() => setScreen("start")}>Pick another length</button>
          </p>
        )}
        {screen === "run" && ui && p && run && step && Body && (
          <div className="cal-run">
            <div className="cal-progress" aria-label="Progress">
              <span className="small"><b>{ui.tool.sections.find((s) => s.id === step.section)?.title}</b> · Step {stepNumber(p)} of {run.plan.length} · about {Math.max(1, Math.round(left / 60))} min left</span>
              <div className="install-bar" role="progressbar" aria-valuemin={0} aria-valuemax={run.plan.length} aria-valuenow={run.at}><i style={{ width: `${(run.at / run.plan.length) * 100}%` }} /></div>
            </div>
            <section className="cal-step card" aria-live="polite">
              <h3 className="cal-instr">{step.title}</h3>
              {step.hint && <p className="muted small">{step.hint}</p>}
              {flash && <p className={`cal-flash ${flash}`} role="status">{flash === "nice" ? "Nice!" : "Let's try that again."}</p>}
              <Body key={`${step.id}:${redos}`} step={step} samples={run.samples[step.id] ?? []} onSample={onSample} onNext={onNext} ready={ready} profile={p.profile} />
            </section>
            <div className="modal-actions cal-controls">
              <button className="btn" disabled={busy || run.at === 0} onClick={() => persist(back(p))}>Back</button>
              <button className="btn" disabled={busy} onClick={() => (persist(redo(p)), setFlash(null), setRedos((n) => n + 1))}>Redo</button>
              <button className="btn" disabled={busy} onClick={() => { const np = skip(p); if (isFinished(np)) void finish(np, true); else persist(np); }}>Skip</button>
              <button className="btn btn-primary" disabled={busy} onClick={onNext}>Next</button>
            </div>
          </div>
        )}
        {screen === "summary" && ui && summary && (
          <SummaryScreen tool={ui.tool} summary={summary} canContinue={p ? (resumeInfo(p)?.label ?? null) : null} onContinue={() => setScreen("run")} onDone={props.onClose} onAgain={() => setScreen("start")} />
        )}
        {busy && <p className="muted small" role="status">Applying what you did…</p>}
      </div>
    </div>
  );
}
