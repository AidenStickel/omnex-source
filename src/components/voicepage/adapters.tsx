// The Voice page's one door to parts that other builds own. Everything that exists today is used for real;
// the parts still being built show a clear placeholder here, so wiring them in later touches only this file.
//   "Voice control 3": speech model and listening extras, correction memory, mistake log, test with my voice,
//                      speed and accuracy, memory (facts, favorites, routines), the risky list, smart features.
//   "Custom commands": the learned-command table, unlimited review list, the custom-command editor,
//                      self-creating settings, groups, usage and Test mode.
import type { ReactNode } from "react";
import { api } from "../../lib/api";
import { VOICE_PREFS_CHANGED } from "../../lib/voice/engines";
import { describeLearnedStep, LEARNED_KEY, parseLearned, setLearnedOn, type LearnedStore } from "../../lib/voice/learned";
import type { Suggestion } from "../../lib/voicePage";

/** Which builds have landed in this copy of Omnex. */
export const READY = { voiceControl3: false, customCommands: false };

const FROM: Record<keyof typeof READY, string> = { voiceControl3: "Voice control 3", customCommands: "custom commands" };

/** A section that arrives with another build: says what it will hold, does nothing else. */
export function Coming(props: { title: string; from: keyof typeof READY; children?: ReactNode }) {
  return (
    <div className="card vp-coming" data-coming={props.from}>
      <h4>{props.title}</h4>
      <p className="muted small">Coming with {FROM[props.from]}.{props.children ? " " : ""}{props.children}</p>
    </div>
  );
}

// ---------- commands Omnex made (device.voice.learned today) ----------

export async function loadOmnexMade(raw?: Record<string, string>): Promise<LearnedStore> {
  const all = raw ?? (await api.settingsAll());
  return parseLearned(all[LEARNED_KEY]);
}

export async function setOmnexOn(store: LearnedStore, phrase: string, on: boolean): Promise<LearnedStore> {
  const next = setLearnedOn(store, phrase, on);
  await api.settingsSet(LEARNED_KEY, JSON.stringify(next));
  window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
  return next;
}

export const describeOmnexMade = (store: LearnedStore) => (c: LearnedStore["commands"][number]) => c.steps.map((s) => describeLearnedStep(s, store.targets)).join(", then ");

// ---------- suggestions waiting for your OK (self-creating, custom commands build) ----------

export async function loadSuggestions(): Promise<Suggestion[]> {
  return [];
}

/** OK: turn the suggestion on. No: never suggest it again. Both arrive with custom commands. */
export async function answerSuggestion(_s: Suggestion, _ok: boolean): Promise<void> {}

/** How often a command ran and when it last did ("41×", "Today 9:12"); null until usage is counted. */
export function usageOf(_key: string): { used: number; last: string } | null {
  return null;
}
