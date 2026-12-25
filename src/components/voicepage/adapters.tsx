// The Voice page's one door to parts that other builds own. Everything that exists today is used for real;
// the parts still being built show a clear placeholder here, so wiring them in later touches only this file.
//   "Voice control 3": speech model and listening extras, correction memory, mistake log, test with my voice,
//                      speed and accuracy, memory (facts, favorites, routines), the risky list, smart features.
//   "Custom commands" (landed): commands made for this computer live in their own table (yours, Omnex's
//                      and the scan's), the scan's review is kept until answered, the editor and the
//                      self-creating settings are its own components (components/voice/).
import { lazy, Suspense, type ReactNode } from "react";
import { VOICE_PREFS_CHANGED } from "../../lib/voice/engines";
import { askYes } from "../../lib/ask";
import { isRisky } from "../../lib/voice/custom";
import { applyReview, describeLearnedStep, setLearnedOn, type LearnedStore } from "../../lib/voice/learned";
import { discardPending, getPending, loadLearned, putPending, saveLearned, setLearnedOnMany } from "../../lib/voice/learnedDb";
import type { Suggestion } from "../../lib/voicePage";

/** Which builds have landed in this copy of Omnex. */
export const READY = { voiceControl3: true, customCommands: true };

// ---------- Voice control 3 (landed): its sections, loaded only when a sheet shows them ----------

const Smarts = lazy(() => import("../voice/VoiceSmarts"));
export type { SmartsPart } from "../voice/VoiceSmarts";

/** Speech model, wake sensitivity, mic setup ("hearing"), the scorecard ("speed"), the 2-minute test ("test"),
 *  Record my voice ("record"), the ask-first list ("ask"), the mistake log ("history"), facts, favorites and
 *  corrections ("learned"). */
export function VoiceControl3(props: { parts: import("../voice/VoiceSmarts").SmartsPart[] }) {
  return (
    <Suspense fallback={null}>
      <Smarts parts={props.parts} />
    </Suspense>
  );
}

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

// ---------- commands Omnex made (their own table: any number of them) ----------

export const loadOmnexMade = (): Promise<LearnedStore> => loadLearned();

export async function setOmnexOn(store: LearnedStore, phrase: string, on: boolean): Promise<LearnedStore> {
  await setLearnedOnMany([phrase], on);
  window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
  return setLearnedOn(store, phrase, on);
}

export const describeOmnexMade = (store: LearnedStore) => (c: LearnedStore["commands"][number]) => c.steps.map((s) => describeLearnedStep(s, store.targets)).join(", then ");

// ---------- suggestions waiting for your OK: the scan's review that isn't saved yet ----------

/** Commands "Update voice commands" found that nobody has said yes or no to (usable ones only). */
export async function loadSuggestions(): Promise<Suggestion[]> {
  const p = await getPending();
  if (!p) return [];
  const targets = Object.fromEntries(p.report.targets.map((t) => [t.id, t]));
  return p.items
    .filter((i) => !i.deleted && !i.conflict)
    .map((i) => ({ key: i.key, say: i.phrase, does: i.steps.map((st) => describeLearnedStep(st, targets)).join(", then "), why: "Found by Update voice commands", kind: i.kind }));
}

/** OK: saved and on. No: saved off, so it isn't suggested again (as in the review window). Either way it leaves the review. */
export async function answerSuggestion(s: Suggestion, ok: boolean): Promise<void> {
  const p = await getPending();
  const item = p?.items.find((i) => i.key === s.key);
  if (!p || !item) return;
  await saveLearned(applyReview(await loadLearned(), p.report, [{ ...item, on: ok }], { removeGone: false }));
  const rest = p.items.filter((i) => i.key !== s.key);
  if (rest.some((i) => !i.deleted && !i.conflict)) await putPending({ ...p, items: rest });
  else await discardPending(false);
  window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
}

/**
 * A command Omnex made by itself that waits for an OK. OK: on (risky ones ask first, as in Settings).
 * No: kept off, so it isn't made again. Returns the new list, or null when nothing changed.
 */
export async function answerOmnexMade(store: LearnedStore, phrase: string, ok: boolean): Promise<LearnedStore | null> {
  const c = store.commands.find((x) => x.phrase === phrase);
  if (!c) return null;
  if (ok && isRisky(c.steps) && !(await askYes(`Turn on “${c.phrase}”? It changes or sends something; voice control still asks before those steps.`))) return null;
  const next = { ...store, commands: store.commands.map((x) => (x.phrase === phrase ? { ...x, on: ok, status: undefined } : x)) };
  await saveLearned(next);
  window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
  return next;
}
