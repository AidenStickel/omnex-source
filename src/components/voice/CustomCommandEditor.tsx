// Making your own voice command: Box 1 "What you'll say" and Box 2 "What it should do" in plain words; the home
// AI turns Box 2 into steps from voice control's own action list (never anything else), and the step builder
// fine-tunes them. Other phrasings, a keyboard shortcut, a schedule and an event can run it too. Test shows
// what it would do (a dry run) before it's saved; after saving, "Run it now" runs it for real.
import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../../lib/api";
import { parseAutoPrefs, AUTO_KEY } from "../../lib/voice/autoCommands";
import type { Step } from "../../lib/voice/commands";
import { buildCustomSystem, buildCustomUser, cleanTemplate, EVENTS, fillSteps, isRisky, matchTemplate, parseCustomPlan, slotsOf } from "../../lib/voice/custom";
import { customProblem, makeCustom, putCustom, targetsOf } from "../../lib/voice/customStore";
import { VOICE_PREFS_CHANGED } from "../../lib/voice/engines";
import { askHome } from "../../lib/voice/homeAi";
import { describeLearnedStep, linesOf, type LearnedCommand, type LearnedStore } from "../../lib/voice/learned";
import { saveLearned } from "../../lib/voice/learnedDb";
import type { Macro } from "../../lib/voice/smart";
import { VOICE_RUN } from "../../lib/voice/triggers";
import { api } from "../../lib/api";
import { StepBuilder } from "./StepBuilder";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function CustomCommandEditor(props: { store: LearnedStore; macros: Macro[]; editing?: LearnedCommand | null; onSaved: (s: LearnedStore) => void; onClose: () => void }) {
  const e = props.editing ?? null;
  const [phrase, setPhrase] = useState(e?.phrase ?? "");
  const [does, setDoes] = useState("");
  const [steps, setSteps] = useState<Step[]>(e?.steps ?? []);
  const [alts, setAlts] = useState((e?.alts ?? []).join("\n"));
  const [hotkey, setHotkey] = useState(e?.hotkey ?? "");
  const [days, setDays] = useState<number[]>(e?.schedule?.days ?? []);
  const [time, setTime] = useState(e?.schedule?.time ?? "09:00");
  const [event, setEvent] = useState(e?.event ?? "");
  const [sample, setSample] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [dry, setDry] = useState<string[] | null>(null);
  const [saved, setSaved] = useState<string | null>(e ? e.phrase : null);
  const slots = slotsOf(phrase);

  const command = (): LearnedCommand => {
    const keep: Partial<LearnedCommand> = e ? { ...e } : {};
    return makeCustom(phrase, steps, e?.origin ?? "mine", { ...keep, alts: linesOf(alts), hotkey: hotkey.trim() || undefined, schedule: days.length ? { days, time } : null, event: event || undefined, on: e?.on ?? true });
  };

  const makeSteps = async () => {
    setErr(null);
    setBusy(true);
    try {
      const raw = await api.settingsAll().catch(() => ({}) as Record<string, string>);
      const cloud = parseAutoPrefs(raw[AUTO_KEY]).brain === "cloud";
      const answer = await askHome(buildCustomSystem(), buildCustomUser(cleanTemplate(phrase) || phrase, does), cloud);
      if (answer === null) throw new Error("No home AI is running. Start LM Studio (or llama.cpp or Ollama), or build the steps below.");
      const plan = parseCustomPlan(answer, cleanTemplate(phrase));
      if (!plan.ok) throw new Error(plan.error);
      setSteps(plan.steps);
    } catch (x) {
      setErr(errorText(x));
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setErr(null);
    const cmd = command();
    const problem = customProblem(props.store, cmd, props.macros, e?.phrase);
    const values = slots.length ? matchTemplate(sample, cmd.phrase) : {};
    const lines: string[] = [];
    if (problem) lines.push(`Can't save yet: ${problem}`);
    if (slots.length && !values) lines.push(`Type an example of what you'd say (like “${cmd.phrase.replace(/\{(\w+)(:\w+)?\}/g, "…")}”) to fill the blanks.`);
    const shown = fillSteps(cmd.steps, values ?? {});
    shown.forEach((s, i) => lines.push(`${i + 1}. ${describeLearnedStep(s, props.store.targets)}`));
    const ids = targetsOf(cmd.steps);
    const gone = ids.length ? await invoke<string[]>("voice_targets_check", { ids }).catch(() => []) : [];
    if (gone.length) lines.push(`Not on this computer any more: ${gone.map((g) => props.store.targets[g]?.name ?? g).join(", ")}.`);
    if (isRisky(cmd.steps)) lines.push("Some steps change or send something, so voice control asks before doing them.");
    if (hotkey.trim()) await invoke("voice_hotkey_check", { keys: hotkey.trim() }).then(() => {}, (x) => lines.push(errorText(x)));
    if (!problem && !gone.length) lines.push("Looks good.");
    setDry(lines);
  };

  const save = async () => {
    setErr(null);
    const cmd = command();
    const problem = customProblem(props.store, cmd, props.macros, e?.phrase);
    if (problem) return setErr(problem);
    try {
      if (cmd.hotkey) await invoke("voice_hotkey_check", { keys: cmd.hotkey });
      const next = putCustom(props.store, cmd, e?.phrase);
      await saveLearned(next);
      window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
      setSaved(cmd.phrase);
      props.onSaved(next);
    } catch (x) {
      setErr(`Couldn't save: ${errorText(x)}`);
    }
  };

  const runNow = () => {
    const text = slots.length ? sample : saved;
    if (text) window.dispatchEvent(new CustomEvent(VOICE_RUN, { detail: { text } }));
  };

  return (
    <div className="card stack" style={{ gap: 8, padding: 12 }} role="group" aria-label="Your voice command">
      <div className="row" style={{ alignItems: "center" }}>
        <strong className="grow">{e ? `Edit “${e.phrase}”` : "New voice command"}</strong>
        <button className="btn btn-ghost btn-sm" onClick={props.onClose} aria-label="Close the editor">✕</button>
      </div>
      <label className="small">
        What you'll say
        <input className="input" value={phrase} onChange={(x) => setPhrase(x.target.value)} placeholder="game time   ·   search youtube for {thing}   ·   set a timer for {minutes:number} minutes" aria-label="What you'll say" />
      </label>
      {slots.length > 0 && <p className="muted small">Blanks: {slots.map((s) => `{${s.name}}${s.type !== "text" ? ` (${s.type})` : ""}`).join(", ")}. Use them in a step's details.</p>}
      <label className="small">
        What it should do (plain words)
        <textarea className="input" rows={2} value={does} onChange={(x) => setDoes(x.target.value)} placeholder="Open Steam and Discord, set the volume to 30 and play music" aria-label="What it should do" />
      </label>
      <div className="row" style={{ gap: 8, alignItems: "center" }}>
        <button className="btn btn-sm" disabled={busy || !does.trim() || !phrase.trim()} onClick={() => void makeSteps()}>{busy ? "Your home AI is thinking…" : "Make the steps"}</button>
        <span className="muted small">Your home AI picks from voice control's own actions only. Or build the steps yourself:</span>
      </div>
      <StepBuilder steps={steps} setSteps={setSteps} targets={props.store.targets} />
      <details>
        <summary className="small">Other ways to run it</summary>
        <label className="small">
          Other phrasings (one per line)
          <textarea className="input" rows={2} value={alts} onChange={(x) => setAlts(x.target.value)} aria-label="Other phrasings" />
        </label>
        <label className="small">
          Keyboard shortcut (works in any app, like ctrl+alt+g)
          <input className="input" value={hotkey} onChange={(x) => setHotkey(x.target.value)} aria-label="Keyboard shortcut" disabled={slots.length > 0} />
        </label>
        <div className="small row" style={{ gap: 6, alignItems: "center", flexWrap: "wrap" }} role="group" aria-label="Schedule">
          <span>On a schedule:</span>
          {DAYS.map((d, i) => (
            <label key={d} className="row" style={{ gap: 2 }}>
              <input type="checkbox" disabled={slots.length > 0} checked={days.includes(i)} onChange={(x) => setDays(x.target.checked ? [...days, i].sort() : days.filter((y) => y !== i))} /> {d}
            </label>
          ))}
          <input className="input" type="time" value={time} onChange={(x) => setTime(x.target.value)} aria-label="Time" style={{ width: 110 }} />
        </div>
        <label className="small">
          When something happens
          <select className="input" value={event} onChange={(x) => setEvent(x.target.value)} aria-label="Event" disabled={slots.length > 0}>
            <option value="">Nothing</option>
            {EVENTS.map((ev) => <option key={ev.id} value={ev.id} disabled={!ev.available}>{ev.label}{ev.available ? "" : " (not available on this PC)"}</option>)}
          </select>
        </label>
        {slots.length > 0 && <p className="muted small">Shortcuts, schedules and events need a phrase without blanks.</p>}
      </details>
      <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        {slots.length > 0 && <input className="input" style={{ flex: "1 1 200px" }} value={sample} onChange={(x) => setSample(x.target.value)} placeholder="An example of what you'd say, to test" aria-label="Example to test" />}
        <button className="btn btn-sm" onClick={() => void test()}>Test</button>
        <button className="btn btn-primary btn-sm" onClick={() => void save()}>Save</button>
        <button className="btn btn-sm" disabled={!saved || (slots.length > 0 && !matchTemplate(sample, cleanTemplate(phrase)))} onClick={runNow} title={saved ? "" : "Save first"}>Run it now</button>
      </div>
      {dry && <ul className="small" aria-label="Test result">{dry.map((l, i) => <li key={i}>{l}</li>)}</ul>}
      {err && <p className="small tone-warn">{err}</p>}
    </div>
  );
}
