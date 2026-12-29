// Voice & command calibration: each section's apply-on-stop, writing into the stores voice control already uses
// (nothing parallel): the mic boost and microphone, the wake sensitivity and wake sound-alikes (per person),
// the hearing words (device.voice.promptWords, sent to Parakeet as hotwords and to whisper.cpp as its prompt),
// the voice lab's pronunciation list, the voice brain's phrasings and corrections (per person), the reply speed
// and companion talk level, and the voice test history. The choices themselves are pure (lib/voice/calib/
// voiceApply.ts) and tested there.
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { api } from "../../../lib/api";
import { profileKey } from "../../../lib/calibrate/profiles";
import type { ApplyInput, ApplyResult, CalSection, Improvement, StepSamples } from "../../../lib/calibrate/types";
import { COMPANION_SETTINGS_EVENT } from "../../../lib/companion/settings";
import { VOICE_PREFS_CHANGED } from "../../../lib/voice/engines";
import { emptyStore } from "../../../lib/voice/learned";
import type { Step } from "../../../lib/voice/commands";
import { chooseSensitivity, learnCommands, learnWakeAlikes, mergePromptWords, mergePronunciations, micAdvice, nameMisses, pronunciationsFrom, testRunFrom, type CommandSample, type TestSample, type WakeSample } from "../../../lib/voice/calib/voiceApply";
import { VOICE_SECTIONS } from "../../../lib/voice/calib/voiceSteps";
import { storeGet, storeSet } from "../../../lib/voice/v3/backend";
import { ALIKES_KEY, parseAlikes, parseWordList, profileValue, WAKE_KEY, WORDS_KEY } from "../../../lib/voice/v3/calibrateRun";
import { emptyBrain, type Brain } from "../../../lib/voice/v3/learning";
import { resolve, type Decision } from "../../../lib/voice/v3/resolve";
import { testSet } from "../../../lib/voice/v3/safety";
import { GAIN_KEY, MIC_KEY, MIC_LABEL_KEY, parseGain } from "../../../lib/voice/v3/switches";
import { teachHost } from "../../../lib/voice/v3/teach";
import { addRun, parseHistory } from "../../../lib/voice/v3/voiceTest";
import { normalize } from "../../../lib/voice/text";

const vals = <T>(s: StepSamples, prefix = ""): T[] => Object.entries(s).filter(([k]) => k.startsWith(prefix)).flatMap(([, l]) => l.map((x) => x.value as unknown as T));
const lastOf = <T>(s: StepSamples, id: string): T | null => ((s[id]?.length ? s[id][s[id].length - 1].value : null) as unknown as T | null);
const changed = () => window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
const settings = () => api.settingsAll().catch(() => ({}) as Record<string, string>);
const pctOf = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);

/** What a phrase does with nothing learned (the goal's target), and what it does now with a given brain. */
export function targetOf(goal: string): Step[] {
  const d = resolve(goal, { brain: emptyBrain(), memory: {}, macros: [], learned: emptyStore() });
  return d.kind === "run" ? d.steps : [];
}
export function decideWith(b: Brain, text: string): Step[] | null {
  const h = teachHost();
  const d = resolve(text, { brain: b, memory: {}, macros: h?.ui.macros ?? [], learned: h?.learnedStore ?? emptyStore() });
  return d.kind === "run" ? d.steps : null;
}
/** The live decision (voice control's own, with everything it learned), never run. */
export function liveDecide(text: string): Decision {
  const h = teachHost();
  return h ? h.decide(text) : resolve(text, { brain: emptyBrain(), memory: {}, macros: [], learned: emptyStore() });
}

async function applyMic(inp: ApplyInput): Promise<ApplyResult> {
  const raw = await settings();
  const out: Improvement[] = [];
  const pick = lastOf<{ micId: string; label: string }>(inp.all, "mic.pick");
  if (pick && pick.micId !== (raw[MIC_KEY] ?? "")) {
    await api.settingsSet(MIC_KEY, pick.micId);
    await api.settingsSet(MIC_LABEL_KEY, pick.label ?? "");
    out.push({ section: "mic", label: `Microphone: ${pick.label || "default"}`, before: null, after: null, unit: "", kept: true, note: "now in use" });
  }
  const quiet = lastOf<{ levels: number[] }>(inp.all, "mic.quiet")?.levels ?? [];
  const talk = lastOf<{ levels: number[] }>(inp.all, "mic.talk")?.levels ?? [];
  const gain = parseGain(raw[GAIN_KEY]);
  const a = micAdvice(quiet, talk, gain);
  if (a.ratio) out.push({ section: "mic", label: "Your voice vs the room", before: null, after: a.ratio, unit: "x", kept: true });
  if (a.gain !== gain) {
    await api.settingsSet(GAIN_KEY, String(a.gain));
    out.push({ section: "mic", label: "Mic boost", before: gain, after: a.gain, unit: "x", kept: true });
  }
  changed();
  return { improvements: out, fingerprint: pick?.micId ?? raw[MIC_KEY] ?? "default" };
}

async function applyWake(inp: ApplyInput): Promise<ApplyResult> {
  const raw = await settings();
  const samples = vals<WakeSample>(inp.all);
  const cur = Number(profileValue(raw, WAKE_KEY, inp.profile)) || 4;
  const r = chooseSensitivity(samples, cur);
  if (r.kept) await api.settingsSet(profileKey(WAKE_KEY, inp.profile), String(r.value));
  const alikes = parseAlikes(profileValue(raw, ALIKES_KEY, inp.profile));
  let added = 0;
  for (const phrase of [...new Set(samples.map((s) => s.phrase))]) {
    const k = normalize(phrase);
    const next = learnWakeAlikes(samples, phrase, alikes[k] ?? [], r.value);
    added += next.length - (alikes[k]?.length ?? 0);
    alikes[k] = next;
  }
  if (added > 0) await api.settingsSet(profileKey(ALIKES_KEY, inp.profile), JSON.stringify(alikes));
  changed();
  const out: Improvement[] = [{ section: "wake", label: "Wake word hits", before: r.before, after: r.after, unit: "%", kept: true, note: r.kept ? `sensitivity ${cur} → ${r.value}` : undefined }];
  if (added > 0) out.push({ section: "wake", label: "Ways you say it, learned", before: null, after: added, unit: "", kept: true });
  return { improvements: out, metric: r.after, fingerprint: raw[MIC_KEY] || "default" };
}

async function applySpeech(inp: ApplyInput): Promise<ApplyResult> {
  const raw = await settings();
  const items = vals<{ text: string; words: string[]; heard: string }>(inp.fresh).filter((x) => x.heard);
  const all = vals<{ text: string; words: string[]; heard: string }>(inp.all).filter((x) => x.heard);
  const misses = items.flatMap((x) => nameMisses(x.text, x.heard, x.words));
  const names = all.reduce((n, x) => n + x.words.length, 0);
  const missedAll = all.flatMap((x) => nameMisses(x.text, x.heard, x.words)).length;
  const words = parseWordList(profileValue(raw, WORDS_KEY, inp.profile));
  const merged = mergePromptWords(words, misses.map((m) => m.word));
  const newWords = merged.filter((w) => !words.some((x) => x.toLowerCase() === w.toLowerCase())).length;
  if (merged.join("\n") !== words.join("\n")) await api.settingsSet(profileKey(WORDS_KEY, inp.profile), JSON.stringify(merged));
  let pron = 0;
  const add = pronunciationsFrom(misses);
  if (Object.keys(add).length) {
    try {
      const have = await invoke<{ words: Record<string, string> }>("voice_pronunciations_get");
      const m = mergePronunciations(have.words ?? {}, add);
      if (m.added.length) await invoke("voice_pronunciations_save", { words: m.words });
      pron = m.added.length;
    } catch {
      // no voice lab on this computer: hearing words still apply
    }
  }
  changed();
  const right = pctOf(names - missedAll, names);
  const out: Improvement[] = [{ section: "speech", label: "Names heard right", before: inp.meta?.metric ?? null, after: right, unit: "%", kept: true }];
  if (newWords > 0) out.push({ section: "speech", label: "Words it now expects", before: null, after: newWords, unit: "", kept: true });
  if (pron > 0) out.push({ section: "speech", label: "Names Omnex now says your way", before: null, after: pron, unit: "", kept: true });
  return { improvements: out, metric: right };
}

const applyCommands = (section: "commands" | "companion", label: string) => async (inp: ApplyInput): Promise<ApplyResult> => {
  const h = teachHost();
  if (!h) return { improvements: [{ section, label, before: null, after: null, unit: "", kept: false, note: "voice control isn't running" }] };
  if (!h.store.loaded) await h.store.load();
  const items = vals<CommandSample>(inp.fresh).filter((x) => x.goal);
  const r = learnCommands(h.store.brain, items, { targetOf, decideWith, now: Date.now(), testSet: testSet(h.store.brain) });
  if (r.brain !== h.store.brain) h.store.update(() => r.brain);
  const out: Improvement[] = [{ section, label, before: r.before, after: r.after, unit: "%", kept: true }];
  if (r.learned.length) out.push({ section, label: "Your phrasings learned", before: null, after: r.learned.length, unit: "", kept: true, note: r.learned.slice(0, 3).join(", ") });
  return { improvements: out, metric: r.after };
};

async function applyReply(inp: ApplyInput): Promise<ApplyResult> {
  const out: Improvement[] = [];
  const speed = lastOf<{ speed: number }>(inp.all, "reply.speed");
  if (speed?.speed) {
    await api.settingsSet("device.voice.naturalSpeed", String(speed.speed));
    out.push({ section: "reply", label: "Talking speed", before: null, after: speed.speed, unit: "x", kept: true });
  }
  const talk = lastOf<{ talk: number }>(inp.all, "reply.talk");
  if (talk && Number.isFinite(talk.talk)) {
    await api.settingsSet("companion.talk", String(talk.talk));
    await emit(COMPANION_SETTINGS_EVENT, {}).catch(() => {});
    out.push({ section: "reply", label: "How much CRT Bot talks", before: null, after: talk.talk, unit: "", kept: true });
  }
  changed();
  return { improvements: out };
}

async function applyTest(inp: ApplyInput): Promise<ApplyResult> {
  const kind = profileKey("voicetest", inp.profile);
  const hist = parseHistory(await storeGet(kind));
  const prev = hist.runs[hist.runs.length - 1];
  const r = testRunFrom(vals<TestSample>(inp.fresh), liveDecide, Date.now());
  if (!r.run.total) return { improvements: [] };
  await storeSet(kind, JSON.stringify(addRun(hist, r.run))).catch(() => {});
  const before = prev ? pctOf(prev.right, prev.total) : null;
  const out: Improvement[] = [{ section: "test", label: "Commands right first time", before, after: r.percent, unit: "%", kept: true }];
  if (r.run.medianMs !== null) out.push({ section: "test", label: "Speed", before: prev?.medianMs ?? null, after: r.run.medianMs, unit: "ms", kept: true });
  return { improvements: out, metric: r.percent };
}

const APPLY: Record<string, CalSection["apply"]> = {
  mic: applyMic, wake: applyWake, speech: applySpeech, commands: applyCommands("commands", "Commands understood"), companion: applyCommands("companion", "Companion commands understood"), reply: applyReply, test: applyTest,
};

export const voiceSections = (): CalSection[] => VOICE_SECTIONS.map((s) => ({ ...s, apply: APPLY[s.id] }));
