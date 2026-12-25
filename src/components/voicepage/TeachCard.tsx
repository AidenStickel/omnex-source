// Voice page → Memory: how voice control teaches itself (meaning ladder). The smartness trend week by week,
// the last "train yourself" before/after, the Train yourself and Retrain brain buttons with the quiz brain
// pick, and every meaning it learned with where it came from (edit what it means, or delete it).
// Logic: lib/voice/v3/proof.ts (trend, rows), teach.ts (train, retrain, forget), learning.ts (the brain).
import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import { BRAIN_CHANGED } from "../../lib/voice/v3/brainStore";
import { blockPhrasing, removeCorrection } from "../../lib/voice/v3/learning";
import { learnedMeanings, weekStats, type MeaningRow } from "../../lib/voice/v3/proof";
import type { Example } from "../../lib/voice/v3/meaning";
import { forgetNow, isTrainPaused, isTraining, pauseTrain, resumeTrain, runRetrain, runTrain, stopTrain, TEACH_CHANGED, trainStatus } from "../../lib/voice/v3/teach";
import { storeGet, storeSet } from "../../lib/voice/v3/backend";
import { voiceController } from "../VoiceControl";

const QUIZ_KEY = "device.voice.quizBrain";

export function TeachCard() {
  const ctl = useMemo(() => voiceController(), []);
  const [, setTick] = useState(0);
  const [quiz, setQuiz] = useState<Example[]>([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [brainPick, setBrainPick] = useState("home");
  const [edit, setEdit] = useState<{ row: MeaningRow; text: string } | null>(null);
  const keyOf = (r: MeaningRow) => `${r.kind}:${r.said}`;
  useEffect(() => {
    const re = () => setTick((t) => t + 1);
    const reQuiz = () => void storeGet("quiz").then((r) => setQuiz(r ? (JSON.parse(r) as Example[]) : [])).catch(() => {});
    window.addEventListener(BRAIN_CHANGED, re);
    window.addEventListener(TEACH_CHANGED, re);
    window.addEventListener(TEACH_CHANGED, reQuiz);
    void (ctl.store.loaded ? Promise.resolve() : ctl.store.load()).then(re);
    reQuiz();
    void api.settingsAll().then((r) => setBrainPick(r[QUIZ_KEY] || "home")).catch(() => {});
    return () => {
      window.removeEventListener(BRAIN_CHANGED, re);
      window.removeEventListener(TEACH_CHANGED, re);
      window.removeEventListener(TEACH_CHANGED, reQuiz);
    };
  }, [ctl]);

  const b = ctl.store.brain;
  const weeks = weekStats(b);
  const last = b.teach.runs[b.teach.runs.length - 1];
  const rows = learnedMeanings(b, quiz);
  const go = async (what: () => Promise<string>) => {
    setBusy(true);
    setMsg(await what());
    setBusy(false);
  };
  const remove = async (r: MeaningRow) => {
    if (r.kind === "correction") ctl.store.update((x) => removeCorrection(x, r.said));
    else if (r.kind === "phrasing") ctl.store.update((x) => blockPhrasing(x, r.said));
    else {
      const q = quiz.filter((e) => e.phrase !== r.said);
      setQuiz(q);
      await storeSet("quiz", JSON.stringify(q)).catch(() => {});
      void import("../../lib/voice/v3/ladderDeps").then((ld) => ld.setQuiz(q));
    }
  };
  /** Edit: a new command for these words (it becomes your correction, which always wins). */
  const saveEdit = async () => {
    if (!edit) return;
    const to = edit.text.trim();
    if (to) {
      await remove(edit.row);
      const { addCorrection } = await import("../../lib/voice/v3/learning");
      ctl.store.update((x) => addCorrection(x, edit.row.said, to, "fix"));
    }
    setEdit(null);
  };

  return (
    <>
      <div className="card">
        <h4>Getting smarter</h4>
        {weeks.length ? (
          <table className="small vp-trend">
            <thead>
              <tr><th>Week of</th><th>First try</th><th>Mistakes</th><th>Learned</th></tr>
            </thead>
            <tbody>
              {weeks.map((w) => (
                <tr key={w.start}><td>{w.label}</td><td>{w.firstTry === null ? "–" : `${w.firstTry}%`} <span className="mono muted">{"█".repeat(Math.round((w.firstTry ?? 0) / 10))}</span></td><td>{w.mistakes}</td><td>{w.learned}</td></tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted small">No commands yet. The trend starts with your first week.</p>
        )}
        {last && <p className="small">Last practice: {last.after}% right (was {last.before}%) · {last.learned} new wordings{last.tuned.length ? ` · changed ${last.tuned.join("; ")}` : ""}{last.rolledBack.length ? ` · put back ${last.rolledBack.join("; ")}` : ""}</p>}
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          {isTraining() ? (
            <>
              {isTrainPaused() ? (
                <button className="btn btn-primary btn-sm" onClick={resumeTrain}>▶ Resume practice</button>
              ) : (
                <button className="btn btn-sm" onClick={pauseTrain}>❚❚ Pause practice</button>
              )}
              <button className="btn btn-sm" onClick={stopTrain} title="Stops now; nothing from this practice is kept">■ Stop practice</button>
            </>
          ) : (
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void go(() => runTrain())}>Train yourself</button>
          )}
          <button className="btn btn-sm" disabled={busy} onClick={() => void go(runRetrain)}>Retrain brain</button>
          <button className="btn btn-sm" disabled={busy} onClick={() => setMsg(forgetNow())}>Forget the last thing learned</button>
        </div>
        <label className="small vp-field">
          Practice questions are written by{" "}
          <select className="input" value={brainPick} aria-label="Quiz brain" onChange={(e) => { setBrainPick(e.target.value); void api.settingsSet(QUIZ_KEY, e.target.value).catch(() => {}); }}>
            <option value="home">the home AI (default)</option>
            <option value="local-big">a bigger local model, loaded just for practice</option>
            <option value="cloud">the cloud AI for voice control</option>
          </select>
        </label>
        {(trainStatus || msg) && <p className="small">{trainStatus || msg}</p>}
        <p className="muted small">Practice runs only when you say “train yourself” or click the button. Anything it changes is kept only if its test score holds.</p>
      </div>
      <div className="card">
        <h4>Meanings it learned ({rows.length})</h4>
        {rows.length ? (
          <ul className="small vp-meanings">
            {rows.slice(0, 200).map((r) => (
              <li key={`${r.kind}:${r.said}`}>
                {edit && keyOf(edit.row) === keyOf(r) ? (
                  <span className="row">
                    “{r.said}” means <input className="input" value={edit.text} onChange={(e) => setEdit({ row: r, text: e.target.value })} aria-label="What it means" placeholder="a command, like play the music" />
                    <button className="btn btn-sm" onClick={() => void saveEdit()}>Save</button>
                  </span>
                ) : (
                  <>
                    “{r.said}” <span className="muted">→ {r.means} · {r.source}</span>{" "}
                    <button className="link-btn" onClick={() => setEdit({ row: r, text: "" })}>Edit</button>{" "}
                    <button className="link-btn" onClick={() => void remove(r)}>Delete</button>
                  </>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">Nothing yet. It learns from your corrections, the ✗ in the voice panel, what you do after it didn't understand, and practice.</p>
        )}
      </div>
    </>
  );
}
