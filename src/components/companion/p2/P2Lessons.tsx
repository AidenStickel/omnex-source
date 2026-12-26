// Companion page: "Lessons" (owner's 10th answer, 2026-12-26). Guided lessons (he walks to the button, points and
// talks you through it; the camera checks camera steps) and wiki lessons from your offline wikis with a spoken quiz
// (answer by voice, thumbs or fingers). The card face starts a lesson and shows what's due; the full view (the
// card's drawer and the Lessons tab) lists every lesson, your topics with scores and next review, and the settings.
import { useEffect, useState } from "react";
import type { CompanionSettings } from "../../../lib/companion/settings";
import { GUIDED } from "../../../lib/companion/lessons/run";
import { forgetTopic, LESSONS_CHANGED, readProgress } from "../../../lib/companion/lessons/progress";
import { bestOf, dueWord, type Progress } from "../../../lib/companion/lessons/quiz";
import { Check, Row, type SetFn } from "../HomeParts";
import { Sel } from "./P2Parts";
import "../../../companionMem.css";

function useProgress(): Progress {
  const [p, setP] = useState<Progress>(() => readProgress());
  useEffect(() => {
    const f = () => setP(readProgress());
    window.addEventListener(LESSONS_CHANGED, f);
    return () => window.removeEventListener(LESSONS_CHANGED, f);
  }, []);
  return p;
}

/** Runs a lesson command as the voice would ("lessonshow", "lessonteach", "lessonquiz"); returns what it said. */
async function run(op: string, arg: string): Promise<string> {
  const { lessonVoice } = await import("../../../lib/companion/lessons/lessonOps");
  return (await lessonVoice(op, arg)).say;
}

function TeachBox(props: { onSaid: (t: string) => void }) {
  const [t, setT] = useState("");
  const go = () => t.trim() && void run("lessonteach", t.trim()).then(props.onSaid);
  return (
    <div className="row lsn-teach">
      <input className="input grow" value={t} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} placeholder="Teach me about… (from your offline wikis)" aria-label="Teach me about" />
      <button className="btn btn-sm" disabled={!t.trim()} onClick={go}>Teach me</button>
    </div>
  );
}

export function LessonsShort(props: { onMore: () => void }) {
  const p = useProgress();
  const [said, setSaid] = useState("");
  const done = GUIDED.filter((g) => p.guided[g.id]).length;
  const due = Object.values(p.topics).filter((t) => t.due <= Date.now());
  return (
    <>
      <div className="lsn-quick">
        {GUIDED.slice(0, 3).map((g) => <button key={g.id} className="btn btn-sm" onClick={() => void run("lessonshow", g.id).then(setSaid)}>{g.title}</button>)}
        <button className="btn btn-sm" onClick={props.onMore}>More lessons…</button>
      </div>
      <TeachBox onSaid={setSaid} />
      <small className="muted">{said || `${done} of ${GUIDED.length} guided lessons done${due.length ? ` · ${due.length} topic${due.length === 1 ? "" : "s"} due for review` : ""}`}</small>
    </>
  );
}

export function LessonsFull(props: { s: CompanionSettings; set: SetFn }) {
  const { s, set } = props;
  const p = useProgress();
  const [said, setSaid] = useState("");
  const now = Date.now();
  const topics = Object.entries(p.topics).sort((a, b) => a[1].due - b[1].due);
  return (
    <div className="lsn-full">
      <h4>Show me how</h4>
      <p className="muted small">He opens the page, rings the button, points at it and talks you through each step. Say “next”, “repeat” or “stop the lesson” any time.</p>
      <ul className="lsn-list" aria-label="Guided lessons">
        {GUIDED.map((g) => (
          <li key={g.id}>
            <span className="grow"><b>{g.title}</b><small className="muted"> · {g.about}{p.guided[g.id] ? " · done ✓" : ""}</small></span>
            <button className="btn btn-sm" onClick={() => void run("lessonshow", g.id).then(setSaid)} aria-label={`Start ${g.title}`}>Start</button>
          </li>
        ))}
      </ul>
      <h4>Learn from your wikis</h4>
      <TeachBox onSaid={setSaid} />
      {said && <p className="small">{said}</p>}
      {topics.length ? (
        <ul className="lsn-list" aria-label="Topics learned">
          {topics.map(([k, t]) => (
            <li key={k}>
              <span className="grow"><b>{t.title}</b><small className="muted"> · {t.history.length ? `best ${bestOf(t)}` : "no quiz yet"} · review {dueWord(t.due, now)}</small></span>
              <button className="btn btn-sm" onClick={() => void run("lessonquiz", t.topic).then(setSaid)} aria-label={`Quiz me on ${t.title}`}>Quiz me</button>
              <button className="btn btn-sm btn-ghost" onClick={() => forgetTopic(k)} aria-label={`Remove ${t.title}`} title="Remove this topic">✕</button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">No topics yet. Say “teach me about volcanoes” (any topic in your offline wikis).</p>
      )}
      <h4>Settings</h4>
      <Check on={s.lessonCam} label="The camera checks camera steps (a stretch, a thumbs up)" onChange={(v) => set("lessonCam", v)} />
      <Check on={s.lessonAi} label="The home AI writes wiki lessons (else they're built from the article)" onChange={(v) => set("lessonAi", v)} />
      <Row label="Quiz answers"><Sel label="Quiz answers" value={s.lessonAnswers} onChange={(v) => set("lessonAnswers", v)} options={[["all", "Voice, thumbs and fingers"], ["voice", "Voice only"]]} /></Row>
      <Check on={s.lessonReview} label="Offer a review quiz when a topic is due" onChange={(v) => set("lessonReview", v)} />
      <Check on={s.bubbleCaptions} label="Show lesson captions in his bubble" onChange={(v) => set("bubbleCaptions", v)} />
    </div>
  );
}
