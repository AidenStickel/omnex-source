// Companion page: "Memory of you" (owner's 7th answer, 2026-12-26). The card face shows the routine he learned as a
// small chart (your average active minutes per hour) with your usual start, the moment count and the switches; the
// full view (the card's drawer and the Memory tab) adds what he knows in words, every moment with its own delete,
// Delete all, Pause learning and Export. Everything is on this PC; "Sync my memory" copies it to your other PCs.
import { useEffect, useState } from "react";
import type { CompanionSettings } from "../../../lib/companion/settings";
import { activeByHour, clockOf, usualLine, usualStart, type Routine } from "../../../lib/companion/memory/routine";
import { KIND_LABEL, newestFirst, shownText, whenWord, type Moment } from "../../../lib/companion/memory/moments";
import { exportMem, type MemData } from "../../../lib/companion/memory/store";
import { MEM_CHANGED, memNow, setMem, wipeMem } from "../../../lib/companion/memory/learn";
import { readProgress } from "../../../lib/companion/lessons/progress";
import { askYes } from "../../../lib/ask";
import { workspaces } from "../../../lib/api";
import { Check, Row, Toggle, type SetFn } from "../HomeParts";
import { Sel } from "./P2Parts";
import "../../../companionMem.css";

/** The memory, kept in step with the learner (it saves every minute and on each change). */
function useMem(): MemData {
  const [m, setM] = useState<MemData>(() => memNow());
  useEffect(() => {
    const f = () => setM({ ...memNow() });
    window.addEventListener(MEM_CHANGED, f);
    const t = window.setInterval(f, 30000);
    return () => (window.removeEventListener(MEM_CHANGED, f), window.clearInterval(t));
  }, []);
  return m;
}

/** 24 bars: your average active minutes in each hour of the day; the usual start is marked. */
export function RoutineChart(props: { routine: Routine; big?: boolean }) {
  const now = new Date();
  const bars = activeByHour(props.routine, now);
  const u = usualStart(props.routine, now);
  const max = Math.max(10, ...bars);
  const w = 240;
  const h = props.big ? 90 : 46;
  const bw = w / 24;
  const busiest = bars.indexOf(Math.max(...bars));
  const label = bars.some((b) => b > 0) ? `Your day: most active around ${clockOf(busiest * 60)}${u ? `, usually starting around ${clockOf(u.min)}` : ""}.` : "No routine learned yet.";
  return (
    <figure className={`mem-chart${props.big ? " big" : ""}`}>
      <svg viewBox={`0 0 ${w} ${h + 12}`} role="img" aria-label={label} preserveAspectRatio="none">
        {bars.map((b, i) => <rect key={i} x={i * bw + 1} y={h - (b / max) * h} width={bw - 2} height={Math.max(b ? 2 : 0, (b / max) * h)} rx={1.5} className="mem-bar" />)}
        {u && <line x1={(u.min / 60) * bw} x2={(u.min / 60) * bw} y1={0} y2={h} className="mem-start" />}
        {[0, 6, 12, 18].map((x) => <text key={x} x={x * bw + 1} y={h + 10} className="mem-tick">{x === 0 ? "12a" : x === 12 ? "12p" : x < 12 ? `${x}a` : `${x - 12}p`}</text>)}
      </svg>
      <figcaption className="muted small">{label}</figcaption>
    </figure>
  );
}

const MENTION: [number, string][] = [[0, "Never"], [1, "Rarely"], [2, "Sometimes"]];

export function MemoryShort(props: { s: CompanionSettings; set: SetFn }) {
  const m = useMem();
  return (
    <>
      <RoutineChart routine={m.routine} />
      <Row label="Learn my routine" sub={`${m.moments.length} moment${m.moments.length === 1 ? "" : "s"} remembered`}><Toggle on={props.s.memLearn} onChange={(v) => props.set("memLearn", v)} label="Learn my routine" /></Row>
      <Row label="Brings up memories"><Sel label="Brings up memories" value={props.s.memMention} onChange={(v) => props.set("memMention", v)} options={MENTION} /></Row>
    </>
  );
}

function download(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function MomentRow(props: { m: Moment; now: number }) {
  const { m } = props;
  const forget = async () => {
    setMem((d) => ({ ...d, moments: d.moments.filter((x) => x.id !== m.id) }));
    if (m.memId) await workspaces.memoryDelete(m.memId).catch(() => {});
  };
  return (
    <li className="mem-m">
      <span className="mem-k">{KIND_LABEL[m.kind]}</span>
      <span className="grow">{shownText(m)}</span>
      <small className="muted">{whenWord(m.at, props.now)}</small>
      <button className="btn btn-sm btn-ghost" onClick={() => void forget()} aria-label={`Forget: ${shownText(m)}`} title="Forget this">✕</button>
    </li>
  );
}

export function MemoryFull(props: { s: CompanionSettings; set: SetFn }) {
  const { s, set } = props;
  const m = useMem();
  const now = Date.now();
  const words = usualLine(m.routine, new Date(now), "all");
  const list = newestFirst(m.moments);
  const wipe = async () => {
    if (await askYes("Forget your routine and every moment he remembers? This can't be undone. Things you told any AI stay in Omnex's memory.")) await wipeMem();
  };
  return (
    <div className="mem-full">
      <h4>Your routine</h4>
      <RoutineChart routine={m.routine} big />
      <p className="small">{words || "He needs a few days at the PC before he knows your routine."}</p>
      <Row label="Learn my routine" sub={s.memLearn ? "Start time, breaks, music by time of day, game days" : "Paused: what he knows stays until you delete it"}>
        <button className="btn btn-sm" onClick={() => set("memLearn", !s.memLearn)}>{s.memLearn ? "Pause learning" : "Resume learning"}</button>
      </Row>
      <Check on={s.memGreet} label="Greetings that know my routine (“you're early today”)" onChange={(v) => set("memGreet", v)} />
      <Check on={s.memSuggest} label="Offer my usual music for the time of day" onChange={(v) => set("memSuggest", v)} />
      <Check on={s.memFocusQuiet} label="Stay quiet at my usual focus times" onChange={(v) => set("memFocusQuiet", v)} />
      <h4>Moments</h4>
      <Check on={s.memMoments} label="Remember moments (records, first times, streaks, songs I like, what I tell him)" onChange={(v) => set("memMoments", v)} />
      <Row label="Brings them up"><Sel label="Brings memories up" value={s.memMention} onChange={(v) => set("memMention", v)} options={MENTION} /></Row>
      {list.length ? (
        <ul className="mem-list" aria-label="Moments">{list.map((x) => <MomentRow key={x.id} m={x} now={now} />)}</ul>
      ) : (
        <p className="muted small">No moments yet. Play a game, like a song or say “remember that …”.</p>
      )}
      <h4>Your data</h4>
      <Check on={s.memSync} label="Sync my memory to my other computers (off: this PC only)" onChange={(v) => set("memSync", v)} />
      <div className="row mem-btns">
        <button className="btn btn-sm" onClick={() => download("omnex-companion-memory.json", exportMem(memNow(), readProgress(), Date.now()))}>Export</button>
        <span className="grow" />
        <button className="btn btn-sm btn-danger" onClick={() => void wipe()}>Delete all</button>
      </div>
      <p className="muted small">Say “what do you remember about me?”, “forget that”, “forget everything”, “stop learning my routine” or “what's my usual music?”.</p>
    </div>
  );
}
