// Voice page → Memory → Getting smarter: Quick / Full practice, Pause / Resume / Stop, Review before keeping
// (tick the new wordings to keep) and Schedule a practice. Logic: lib/voice/v3/practicePrefs.ts, trainControl.ts.
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { VOICE_PREFS_CHANGED } from "../../lib/voice/engines";
import { parseReview, parseSchedule, REVIEW_KEY, SCHEDULE_KEY, type PracticeKind, type Schedule } from "../../lib/voice/v3/practicePrefs";
import { answerReview, isTrainPaused, isTraining, pauseTrain, pendingReview, resumeTrain, runTrain, stopTrain } from "../../lib/voice/v3/teach";

export function PracticeControls(props: { busy: boolean; onRun: (what: () => Promise<string>) => void }) {
  const [sched, setSched] = useState<Schedule>(parseSchedule(""));
  const [review, setReview] = useState("full");
  const [ticks, setTicks] = useState<Set<string> | null>(null);
  useEffect(() => {
    void api.settingsAll().then((r) => {
      setSched(parseSchedule(r[SCHEDULE_KEY]));
      setReview(parseReview(r[REVIEW_KEY]));
    }).catch(() => {});
  }, []);
  const saveSched = (s: Schedule) => {
    setSched(s);
    // Voice control reloads its settings, so the schedule's timer starts (or stops) now.
    void api.settingsSet(SCHEDULE_KEY, JSON.stringify(s)).then(() => window.dispatchEvent(new Event(VOICE_PREFS_CHANGED))).catch(() => {});
  };
  const run = (kind: PracticeKind) => props.onRun(() => runTrain(undefined, { kind }));
  const waiting = pendingReview();
  const picked = ticks ?? new Set(waiting?.items.map((e) => e.phrase) ?? []);
  const keep = () => {
    answerReview(waiting?.items.filter((e) => picked.has(e.phrase)) ?? []);
    setTicks(null);
  };

  return (
    <div className="vp-practice">
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        {isTraining() ? (
          <>
            {isTrainPaused() ? <button className="btn btn-primary btn-sm" onClick={resumeTrain}>▶ Resume practice</button> : <button className="btn btn-sm" onClick={pauseTrain}>❚❚ Pause practice</button>}
            <button className="btn btn-sm" onClick={stopTrain} title="Stops now; nothing from this practice is kept">■ Stop practice</button>
          </>
        ) : (
          <>
            <button className="btn btn-primary btn-sm" disabled={props.busy} onClick={() => run("quick")} title="About 10 commands, about 2 minutes">Quick practice</button>
            <button className="btn btn-sm" disabled={props.busy} onClick={() => run("full")} title="Every built-in command; takes longer">Full practice</button>
          </>
        )}
      </div>
      {waiting && (
        <div className="vp-review" role="group" aria-label="New wordings to keep">
          <p className="small"><b>Review before keeping:</b> tick the wordings to keep. Only ticked ones are kept.</p>
          <ul className="small">
            {waiting.items.map((e) => (
              <li key={e.phrase}>
                <label>
                  <input type="checkbox" checked={picked.has(e.phrase)} onChange={(ev) => {
                    const next = new Set(picked);
                    if (ev.target.checked) next.add(e.phrase);
                    else next.delete(e.phrase);
                    setTicks(next);
                  }} /> “{e.phrase}” <span className="muted">→ {e.steps.map((s) => s.action.replace(/_/g, " ")).join(", then ")}</span>
                </label>
              </li>
            ))}
          </ul>
          <button className="btn btn-primary btn-sm" onClick={keep}>Keep {picked.size} ticked</button>
        </div>
      )}
      <label className="small vp-field">
        Review before keeping{" "}
        <select className="input" aria-label="Review before keeping" value={review} onChange={(e) => { setReview(e.target.value); void api.settingsSet(REVIEW_KEY, e.target.value).catch(() => {}); }}>
          <option value="full">for Full practice (default)</option>
          <option value="always">for every practice</option>
          <option value="never">never</option>
        </select>
      </label>
      <div className="row small vp-field" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <label><input type="checkbox" checked={sched.on} aria-label="Schedule a practice" onChange={(e) => saveSched({ ...sched, on: e.target.checked })} /> Schedule a practice every day at</label>
        <input className="input" type="time" aria-label="Practice time" value={sched.at} onChange={(e) => e.target.value && saveSched({ ...sched, at: e.target.value })} />
        <select className="input" aria-label="Scheduled practice kind" value={sched.kind} onChange={(e) => saveSched({ ...sched, kind: e.target.value === "full" ? "full" : "quick" })}>
          <option value="quick">Quick</option>
          <option value="full">Full</option>
        </select>
      </div>
    </div>
  );
}
