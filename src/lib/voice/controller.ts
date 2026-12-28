// Voice control: the running part. Owns the microphone, decides when someone is talking, checks for the
// wake phrase (on this computer only), hears commands, understands them and acts at once.
// Voice control 3 (owner's 15 answers): the microphone is never locked (it keeps listening while Omnex
// understands, works or speaks; newer speech supersedes older), a near miss asks "Did you mean …?", nothing
// close says "I don't have that command" with ideas and listens again, the meaning ladder (v3/think.ts) tries
// meaning-match and the home AI (1 s before "Still thinking…", 5 s limit) before asking again, risky steps ask once, closing asks only for several
// windows or unsaved work, and it learns corrections and phrasings by itself (v3/*).
// VoiceControl.tsx shows its state; nothing here is React, so the audio callbacks never see stale state.
import { invoke } from "@tauri-apps/api/core";
import { api, errorText } from "../api";
import { notifications } from "../notify";
import { encodeWav, toBase64 } from "../speech";
import { concat, downsample, rms, trimSilence, Vad } from "./audio";
import { actionDef, buildUnderstandSystem, buildUnderstandUser, describeStep, isForbidden, needsCountdown, type Step } from "./commands";
import { chooseEngines, DEFAULT_PREFS, LOCAL_HEARING_HELP, type EngineEnv, type Engines, type VoicePrefs } from "./engines";
import { fallbackNotice, mainVoiceLabel, replyEngine } from "./library";
import { chatStatus, previewPress, runStep, type RunCtx, type RunResult } from "./registry";
import { emptyStore, learnedPhrases, type LearnedStore, parseLearned } from "./learned";
import { fillSlot, isEcho, parseMacros, remember, type Macro, type VoiceMemory } from "./smart";
import { HearGuard } from "./v3/hearGuard";
import { cleanTranscript, normalize } from "./text";
import { formatTimes, Timings, type StageTimes } from "./timing";
import { logFail, logOk, noteClip, speakStart } from "./v3/turnLog";
import { quietNow } from "./v3/quiet";
import { meterTone, speechLevel } from "./v3/speechMeter";
import { bargeLevel } from "../argus/talk/barge";
import { homeModel } from "./homeAi";
import { speakableText } from "./speakable";
import { appNames, hearText, hearingVocab } from "./v3/backend";
import { BrainStore } from "./v3/brainStore";
import { CLOSE_MANY, correctionOf, isWrong, matchChoice, pickFromList, SAVE_CHOICE, YES_NO, yesNo, type ChoiceOption } from "./v3/choice";
import { appLabel, choose, closedSay, listQuestion, planClose, unsavedQuestion } from "./v3/closeFlow";
import { closeWindows, windowsOf, type OpenWin } from "./v3/backend";
import { FOLLOW_UP_MS, GIVE_UP_MS, HEAR_LIMIT_MS, SLOW_MS, WATCHDOG_MS, Watchdog, withBudget } from "./v3/flow";
import { think, type ThinkHost } from "./v3/think";
import { lastContext, noteCommand, refreshContext } from "./v3/context";
import { endWatchTyped, watchFailure, type Link } from "./v3/watch";
import { bindTeach, type TeachHost } from "./v3/teach";
import "./v3/calibrateRun";
import "./v3/onePressRun";
import { speechPause } from "./v3/ladderPrefs";
import { BLOCKED, hooks3 } from "./v3/handlers3";
import { switchOn } from "./v3/switches";
import { addCorrection, addFact, forgetFact, learnLink, markOffered, markWrong, noticedRoutine, recordEvent } from "./v3/learning";
import { LiveWords } from "./v3/live";
import { Mic, micError } from "./v3/mic";
import { resolve, type Decision } from "./v3/resolve";
import { SpeakerCore } from "./v3/speaker";
import { UserTimers } from "./v3/timers";
import { quickName, quickSidOf, voiceLibrary, voiceSet } from "./v3/voiceOps";
import { anyWake, DEFAULT_SENSITIVITY, setWakeListener, wakeAllowed, wakePhrases, wakeText } from "./v3/wake";
import { splitCues, takeCues } from "./v3/cues";
import { asksFirst, type AskRules } from "./v3/askFirst";
import { pickHeard } from "./v3/pickHeard";
import { macroOps } from "./v3/macroOps";

export type Phase = "off" | "asleep" | "wake" | "command" | "working" | "confirm" | "slot" | "ask" | "speaking";

export interface LogEntry {
  id: number;
  text: string;
  undo?: Step;
}

export interface VoiceUi {
  phase: Phase;
  /** The microphone is open (the indicator is shown whenever this is true). */
  micOn: boolean;
  /** Words under the indicator: what Omnex is doing. */
  status: string;
  heard: string;
  /** Live words while the owner is still talking. */
  partial: string;
  plan: string[];
  reply: string;
  error: string;
  notes: string[];
  level: number;
  help: boolean;
  panel: boolean;
  /** Wake listening was paused ("stop listening" or Mic off) while the wake phrase is set up. */
  wakePaused: boolean;
  /** Built-in commands close to what was said, when nothing matched. */
  suggestions: string[];
  /** "heard 180 ms · understood 2 ms (built-in) · done 40 ms". */
  times: string;
  /** What voice control did on the computer and in Omnex, newest first, with Undo where possible. */
  log: LogEntry[];
  /** Seconds left before a power change runs ("say cancel"). */
  countdown: number | null;
  macros: Macro[];
  /** Approved commands Omnex made for this computer (device.voice.learned), for help. */
  learned: string[];
  /** The question being asked, with buttons for its answers. */
  ask: { question: string; options: { id: string; label: string }[] } | null;
}

/** What the page gives the controller each render. */
export type HostCtx = Pick<RunCtx, "page" | "settings" | "setSetting">;

/** A question waiting for a spoken (or clicked) answer. `answer` gets the option id, or "text" with free words. */
interface Ask {
  question: string;
  options: ChoiceOption[];
  labels: { id: string; label: string }[];
  answer: (id: string, text: string) => Promise<void> | void;
  /** Free words (a list pick, the missing part of a chain) before "Sorry?". */
  free?: (text: string) => boolean | Promise<boolean>;
  tries: number;
}

// Speed: short pauses end a phrase; a phrase that is already a built-in command ends after an even shorter one.
const WAKE_TIMING = { endSilenceMs: 450, minSpeechMs: 250, maxSpeechMs: 5000 };
const COMMAND_TIMING = { get endSilenceMs() { return speechPause(); }, minSpeechMs: 200, maxSpeechMs: 8000 };
const FAST_END_MS = 250;
const REPLY_TIMING = { endSilenceMs: 450, minSpeechMs: 150, maxSpeechMs: 4000 };
const PREROLL_MS = 300;
const NO_SPEECH_MS = 7000;
const CONFIRM_MS = 25000;
const COUNTDOWN_S = 10;
const ANSWER_WAIT_MS = 180000;
/** Answers to questions are spoken even when replies are silent. */
const ALWAYS_SPOKEN = new Set(["tell_time", "tell_date", "calc", "convert", "random", "usage_today", "limit_reset", "timers_status", "automation_status", "describe_screen", "greet", "macro_list", "installs_check", "whats_open", "pc_status", "omnex_status", "whats_playing", "find_file", "remember_fact", "forget_fact", "help"]);
/** Simple commands make only a sound (owner's answer 10). */
const FAILED = /^(That didn't work|I couldn't|No open window|No .* window is open|There's no|That needs)/;

const later = (ms: number) => new Promise((r) => window.setTimeout(r, ms));
const opt = (ids: [string, string][]) => ids.map(([id, label]) => ({ id, label }));

export class VoiceController {
  ui: VoiceUi = { phase: "off", micOn: false, status: "", heard: "", partial: "", plan: [], reply: "", error: "", notes: [], level: 0, help: false, panel: false, wakePaused: false, suggestions: [], times: "", log: [], countdown: null, macros: [], learned: [], ask: null };
  prefs: VoicePrefs = DEFAULT_PREFS;
  engines: Engines = chooseEngines(DEFAULT_PREFS, { offline: false, localHearing: false, openaiKey: false, elevenlabsKey: false });
  host: HostCtx | null = null;
  env: EngineEnv = { offline: false, localHearing: false, openaiKey: false, elevenlabsKey: false };
  /** Wake sensitivity 1–10 and live words (device.voice.wakeSensitivity, device.voice.liveWords). */
  v3 = { sensitivity: DEFAULT_SENSITIVITY, liveWords: true, ask: { always: [], never: [] } as AskRules };
  /** Time limits (tests shorten them). */
  limits = { slow: SLOW_MS, giveUp: GIVE_UP_MS, hear: HEAR_LIMIT_MS, watchdog: WATCHDOG_MS, followUp: FOLLOW_UP_MS };
  readonly store = new BrainStore();
  /** Companion: follow-up listening ms after each answer, instead of the Voice page's window (null = that). */
  followOverride: number | null = null;
  /** Argus Talk hooks (argus/talk/talkRt.ts). */
  onUtterance: ((samples: Float32Array, rate: number, wav: string) => Promise<boolean>) | null = null;
  shapeSpeech: ((text: string, long: boolean) => string) | null = null;
  /** Conversation (lib/convo): true = it took the words; `ask` words a best guess. */
  convo: { take: (t: string, d: Decision) => boolean | Promise<boolean>; ask?: (q: string, c: string) => string } | null = null;
  /** Several asks: results said as one confirm. */
  sayAll = false;
  barges = 0;
  private noFollow = false;
  endConversation = () => void (this.noFollow = true);

  private listeners = new Set<(u: VoiceUi) => void>();
  private mic: Mic | null = null;
  private opening: Promise<boolean> | null = null;
  private vad: Vad | null = null;
  private preroll: Float32Array[] = [];
  private seg: Float32Array[] | null = null;
  private wakeBusy = false;
  private pending: { steps: Step[]; say: string; countdown: boolean } | null = null;
  private slot: { step: Step; rest: Step[]; say: string; asked: number } | null = null;
  private askState: Ask | null = null;
  private timers: Record<string, number> = {};
  private token = 0;
  private guardUntil = 0;
  private echoUntil = 0;
  private sleepAfter = false;
  private lastLevelAt = 0;
  private lastWakeError = 0;
  private logId = 0;
  private memory: VoiceMemory = {};
  private timings = new Timings();
  private watchdog = new Watchdog();
  private sp = new SpeakerCore(() => ({ prefs: this.prefs, env: this.env, quickSid: quickSidOf(this) }));
  private speaking = false;
  private lastSpoken = { text: "", until: 0 };
  private guard = new HearGuard();
  /** "The speech server isn't running" is said once (again after it was back). */
  private fallback = { told: false };
  private pendingNotice: string | null = null;
  private userTimers = new UserTimers(this.store, (msg, title) => {
    void notifications.add("info", title, msg).catch(() => {});
    this.set({ reply: msg, panel: true });
    if (this.prefs.enabled) void this.speak(msg);
  });
  private learnedStore: LearnedStore = emptyStore();
  private apps: string[] = [];
  private live: LiveWords | null = null;
  private fastEnd = false;
  private againCount = 0;
  private reasked = false;
  private aiWarm = false;
  private wakeMissAt = 0;
  /** The last heard text and the last run (for "no, I said …" and "this was wrong"). */
  private prevHeard = "";
  private lastHeard = "";
  private lastRun: { id: number; at: number } | null = null;
  /** "Test with my voice": the next utterance is heard and understood but not run. */
  private capture: ((r: { heard: string; ms: number; decision: Decision }) => void) | null = null;
  onLocalHearingLost: (() => void) | null = null;

  constructor() {
    bindTeach(this as unknown as TeachHost);
    hooks3.remember = (key, value) => {
      this.store.update((b) => addFact(b, key, value));
      return `Okay, I'll remember ${key} is ${value}.`;
    };
    hooks3.forget = (key) => {
      let gone = "";
      this.store.update((b) => {
        const r = forgetFact(b, key);
        gone = r.removed?.key ?? "";
        return r.brain;
      });
      return gone ? `Forgot ${gone}.` : `I didn't know anything about ${key}.`;
    };
  }

  subscribe(l: (u: VoiceUi) => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private set(patch: Partial<VoiceUi>) {
    if (patch.reply) patch.reply = takeCues(patch.reply);
    this.ui = { ...this.ui, ...patch };
    this.listeners.forEach((l) => l(this.ui));
  }

  private timer(name: string, ms: number | null, fn?: () => void) {
    window.clearTimeout(this.timers[name]);
    if (ms !== null && fn) this.timers[name] = window.setTimeout(fn, ms);
  }

  private sound(kind: "listen" | "ok" | "error" | "thinking" | "ask") {
    this.mic?.sound(kind);
  }

  /** Custom commands from settings (device.voice.macros). */
  loadMacros(raw: string | undefined) {
    this.set({ macros: parseMacros(raw) });
  }

  /** Commands Omnex made for this computer and the owner approved. */
  loadLearned(raw: string | undefined) {
    this.learnedStore = parseLearned(raw);
    this.set({ learned: learnedPhrases(this.learnedStore) });
    this.vocab();
  }

  private saveMacros(list: Macro[]) {
    this.set({ macros: list });
    void api.settingsSet("device.voice.macros", JSON.stringify(list)).catch(() => {});
  }

  /** Hearing words from calibration (device.voice.promptWords): first, so they always fit. */
  promptWords: string[] = [];
  setPromptWords(w: string[]) {
    if (w.join("\n") !== this.promptWords.join("\n")) (this.promptWords = w), this.vocab();
  }

  /** "Know my words": command words, app names, learned phrases and facts bias the recognizer. */
  private vocab() {
    const facts = this.store.brain.facts.map((f) => f.value);
    // Wake phrases first ("Hey Argus" was heard as "Eddie, Argus" without the hint).
    const words = [...wakePhrases(this.prefs.wakePhrase), ...this.promptWords, ...learnedPhrases(this.learnedStore), ...this.ui.macros.map((m) => m.phrase), ...facts, ...this.apps];
    if (words.length) void hearingVocab(words.slice(0, 3000)).catch(() => {});
  }

  /** New settings or a change on this computer (offline mode, speech server started or stopped). */
  configure(prefs: VoicePrefs, env: EngineEnv) {
    setWakeListener(() => this.vocab());
    const phrase = this.prefs.wakePhrase;
    this.prefs = prefs;
    this.env = env;
    this.engines = chooseEngines(prefs, env);
    this.set({ notes: this.engines.notes });
    if (!prefs.enabled) return this.shutdown();
    if (!this.store.loaded) void this.store.load().then(() => (this.userTimers.restore(), this.vocab()));
    if (!this.apps.length) void appNames().then((a) => ((this.apps = a), this.vocab()));
    // Pre-warm the home AI once, so its prompt is cached before the first hard request.
    if (!this.aiWarm && this.engines.understanding?.engine === "local") {
      this.aiWarm = true;
      window.setTimeout(() => void homeModel().then((m) => m && invoke("voice_understand", { modelKey: m, engine: "local", system: buildUnderstandSystem(), text: buildUnderstandUser("hello", { page: "", labels: [] }) })).catch(() => {}), 8000);
    }
    const fb = fallbackNotice(this.fallback, { wantServer: prefs.speaking === "server", serverUp: this.engines.speaking === "server", serverName: mainVoiceLabel(prefs), naturalReady: !!env.naturalVoice, fallbackName: quickName(this) });
    this.fallback = fb.state;
    if (fb.say) this.pendingNotice = fb.say;
    const quickOnKokoro = this.engines.speaking === "server" && prefs.fastQuick && env.naturalVoice;
    if ((this.engines.speaking === "natural" || quickOnKokoro) && !this.sp.warmed) void this.sp.warm();
    // Only when the waiting state should change, so a status refresh never cuts off someone talking.
    const wantWake = this.engines.wake && !this.ui.wakePaused;
    const p = this.ui.phase;
    if (p === "off" || (p === "asleep" && wantWake) || (p === "wake" && (!wantWake || phrase !== prefs.wakePhrase))) void this.idle();
  }

  shutdown() {
    this.token++;
    this.stopSpeaking();
    this.closeMic();
    this.clearAsks();
    this.watchdog.disarm();
    Object.keys(this.timers).forEach((k) => this.timer(k, null));
    this.set({ phase: "off", status: "", panel: false, help: false, plan: [], level: 0, wakePaused: false, countdown: null, partial: "" });
  }

  hidePanel() {
    this.set({ panel: false, help: false });
  }

  private clearAsks() {
    this.pending = null;
    this.slot = null;
    this.askState = null;
    if (this.ui.ask) this.set({ ask: null });
  }

  /** Back to waiting. Right after an action or a question, first a follow-up window without the wake phrase. */
  async idle(followUp = false, status = "Listening for a follow-up…") {
    if (!this.prefs.enabled) return this.shutdown();
    this.clearAsks();
    this.watchdog.disarm();
    this.timer("command", null);
    this.timer("confirm", null);
    this.set({ countdown: null, partial: "" });
    if (this.noFollow) (this.noFollow = false), (followUp = false);
    if (this.sleepAfter) {
      this.sleepAfter = false;
      this.set({ wakePaused: this.engines.wake });
      followUp = false;
    }
    const fu = this.followOverride ?? (this.prefs.followUp ? this.limits.followUp : 0);
    if (followUp && fu > 0 && this.engines.hearing && (await this.openMic())) {
      this.vad?.retime(COMMAND_TIMING);
      const token = this.token;
      this.set({ phase: "command", status });
      this.timer("command", fu, () => {
        if (this.ui.phase === "command" && !this.seg && token === this.token) void this.idle();
      });
      return;
    }
    if (this.engines.wake && !this.ui.wakePaused) {
      if (!(await this.openMic())) return;
      this.vad?.retime(WAKE_TIMING);
      this.set({ phase: "wake", status: `Listening for “${this.prefs.wakePhrase}”` });
    } else {
      this.closeMic();
      this.set({ phase: "asleep", status: "" });
    }
  }

  /** "Mic off" / "stop listening": no wake phrase until the hotkey, the mic button or Resume. */
  pauseWake() {
    this.pausedByUser = true;
    this.token++;
    this.stopSpeaking();
    this.set({ wakePaused: true });
    void this.idle();
  }

  /** The last pause came from "Mic off" / "stop listening" (not a mic error): "always listen" leaves it alone. */
  pausedByUser = false;

  resumeWake() {
    this.pausedByUser = false;
    this.set({ wakePaused: false });
    void this.idle();
  }

  private async openMic(): Promise<boolean> {
    if (this.mic) return true;
    if (this.opening) return this.opening;
    this.opening = (async () => {
      const m = new Mic();
      try {
        await m.open((s) => this.onFrame(s));
      } catch (e) {
        m.close();
        // No automatic retries: the wake phrase waits until the owner clicks the mic button or Resume.
        this.set({ error: micError(e), panel: true, phase: "asleep", status: "", wakePaused: this.engines.wake });
        return false;
      }
      this.mic = m;
      this.vad = new Vad({ frameMs: m.frameMs, ...WAKE_TIMING, initialFloor: 0.004 });
      this.preroll = [];
      this.set({ micOn: true, error: "" });
      return true;
    })();
    try {
      return await this.opening;
    } finally {
      this.opening = null;
    }
  }

  private closeMic() {
    this.mic?.close();
    this.mic = null;
    this.vad = null;
    this.seg = null;
    this.preroll = [];
    this.live?.cancel();
    this.live = null;
    if (this.ui.micOn) this.set({ micOn: false, level: 0 });
  }

  /** Hotkey, mic button or the wake phrase: hear one command now. */
  async listen(beep = true) {
    if (!this.prefs.enabled) return;
    if (!this.engines.hearing) {
      this.set({ error: LOCAL_HEARING_HELP, panel: true });
      return;
    }
    this.token++;
    this.stopSpeaking();
    this.clearAsks();
    void refreshContext();
    // Spoke, the wake phrase wasn't heard, then the hotkey or a second try: a wake miss (self-tuning, v3/train.ts).
    if (Date.now() - this.wakeMissAt < 10000) this.store.update((b) => recordEvent(b, "wakeMiss")), (this.wakeMissAt = 0);
    if (!(await this.openMic())) return;
    this.vad?.retime(COMMAND_TIMING);
    this.seg = null;
    if (beep) this.sound("listen");
    this.guardUntil = performance.now() + 150;
    this.set({ phase: "command", status: "Listening… speak now", heard: "", partial: "", plan: [], reply: "", error: "", help: false, panel: true, suggestions: [], countdown: null, times: "" });
    this.timer("command", NO_SPEECH_MS, () => {
      if (this.ui.phase === "command" && !this.seg) {
        this.set({ reply: "I didn't hear anything." });
        void this.idle();
      }
    });
  }

  /** The hotkey: start listening, or finish what is being said now. */
  hotkey() {
    if (this.seg) return void this.finishNow();
    if (this.ui.phase === "confirm" || this.ui.phase === "slot" || this.ui.phase === "ask") return;
    void this.listen();
  }

  /** Push-to-talk: the mic button was let go, so what was said is sent now. */
  release() {
    if (this.seg) this.finishNow();
  }

  /** Esc: cancel whatever is happening. */
  escape() {
    if (this.ui.phase === "off" || this.ui.phase === "asleep") return this.set({ panel: false, help: false });
    if (this.ui.phase === "confirm") return void this.cancelPending();
    this.token++;
    this.stopSpeaking();
    this.set({ panel: false, help: false });
    void this.idle();
  }

  private finishNow() {
    const s = this.seg;
    this.seg = null;
    this.vad?.reset();
    if (s?.length) void this.onSegment(concat(s), this.ui.phase === "wake" ? "wake" : "command");
  }

  /** Always listening: every phase but off and asleep hears speech (owner's answer 5). */
  private onFrame(samples: Float32Array) {
    const now = performance.now();
    const level = rms(samples);
    if (now - this.lastLevelAt > 120) {
      this.lastLevelAt = now;
      this.set({ level: Math.min(1, level * 12) });
    }
    const phase = this.ui.phase;
    const wakeBlocked = phase === "wake" && !wakeAllowed(this.speaking, this.echoUntil, now);
    if (phase === "off" || phase === "asleep" || wakeBlocked || now < this.guardUntil || !this.vad || !this.mic || (this.speaking && !switchOn("bargeIn"))) {
      this.preroll = [];
      return;
    }
    this.preroll.push(samples);
    while (this.preroll.length * this.mic.frameMs > PREROLL_MS) this.preroll.shift();
    // While Omnex speaks, only clearly louder speech counts (its own voice is quieter after echo cancellation).
    const ev = this.vad.push(this.speaking ? bargeLevel(level, speechLevel()) : level, now);
    if (ev === "start") {
      this.seg = [...this.preroll];
      this.timer("command", null);
      // Barge-in: talking over Omnex stops it at once.
      if (this.speaking) (this.barges++, this.stopSpeaking());
      this.startLive(phase);
    } else if (this.seg) {
      this.seg.push(samples);
      if (this.live) this.live.push(downsample(samples, this.mic.rate, 16000));
    }
    if (ev === "end" && this.seg) {
      const s = concat(this.seg);
      this.seg = null;
      void this.onSegment(s, phase === "wake" ? "wake" : phase === "working" || phase === "speaking" ? "command" : phase);
    } else if (ev === "cancel") {
      this.seg = null;
      this.live?.cancel();
      this.live = null;
    }
  }

  /** Live words while talking; a phrase that is already a built-in command ends after a shorter pause. */
  private startLive(phase: Phase) {
    this.live?.cancel();
    this.live = null;
    this.fastEnd = false;
    this.vad?.setTiming(phase === "wake" ? WAKE_TIMING : phase === "command" || phase === "working" ? COMMAND_TIMING : REPLY_TIMING);
    if (!this.v3.liveWords || phase === "wake" || this.engines.hearing !== "local" || !this.mic) return;
    const live = new LiveWords((text) => {
      if (this.live !== live) return;
      this.set({ partial: text });
      if (!this.fastEnd && phase !== "ask" && phase !== "confirm" && phase !== "slot" && this.decide(text).kind === "run") {
        this.fastEnd = true;
        this.vad?.setTiming({ endSilenceMs: FAST_END_MS });
      }
    });
    this.live = live;
    for (const p of this.seg ?? []) live.push(downsample(p, this.mic.rate, 16000));
    void live.start();
  }

  private wav(samples: Float32Array, maxSec: number): string {
    const rate = this.mic?.rate ?? 48000;
    const trimmed = trimSilence(samples, rate);
    const use = trimmed.length ? trimmed : samples;
    const s16 = downsample(use.length > rate * maxSec ? use.subarray(0, rate * maxSec) : use, rate, 16000);
    return toBase64(encodeWav(s16, 16000));
  }

  /** Speech to text: Parakeet / whisper.cpp on this computer (or the cloud engine when picked), within the limit. */
  private async transcribe(wavBase64: string, purpose: "command" | "wake"): Promise<string> {
    // Two-model check: Parakeet and whisper.cpp listen at once; when they differ the one that is a command wins.
    const pick = (h: { text: string; alt?: string | null }) => purpose === "wake" ? wakeText(h, this.prefs.wakePhrase, this.v3.sensitivity) : (h.alt ? pickHeard(h.text, h.alt, (t) => this.decide(t).kind === "run", [...this.apps, ...learnedPhrases(this.learnedStore), ...this.store.brain.facts.map((f) => f.value)]) : h.text);
    const work = this.engines.hearing === "cloud" && purpose === "command" ? invoke<string>("speech_transcribe", { wavBase64, engine: "cloud" }) : hearText(wavBase64, purpose).then(pick);
    const r = await withBudget(work, { limitMs: this.limits.hear, slowMs: this.limits.hear });
    if (r.status === "done") return r.value;
    if (r.status === "error") throw r.error;
    throw new Error("Hearing took too long.");
  }

  private async onSegment(samples: Float32Array, phase: Phase) {
    void refreshContext();
    this.timings = new Timings();
    this.timings.mark("speechEnd");
    const live = this.live;
    this.live = null;
    if (phase === "wake") {
      live?.cancel();
      if (this.wakeBusy) return;
      this.wakeBusy = true;
      const token = this.token;
      try {
        // Local only, by design: audio never leaves this computer while waiting for the wake phrase.
        const wav = this.wav(samples, 5);
        const text = await this.transcribe(wav, "wake");
        this.timings.mark("heard");
        if (token !== this.token || this.ui.phase !== "wake") return;
        const m = anyWake(text, this.prefs.wakePhrase, this.v3.sensitivity, this.lastSpoken.text);
        if (!m.matched) return void (this.wakeMissAt = Date.now());
        if (this.onUtterance && !(await this.onUtterance(samples, this.mic?.rate ?? 48000, wav))) return;
        if (normalize(m.rest).length > 1) {
          this.sound("listen");
          this.set({ heard: m.rest, plan: [], reply: "", error: "", help: false, panel: true, suggestions: [], times: "" });
          await this.handle(m.rest, "command");
        } else await this.listen();
      } catch (e) {
        if (Date.now() - this.lastWakeError > 30000) {
          this.lastWakeError = Date.now();
          this.set({ error: `Wake phrase check failed: ${errorText(e)}`, panel: true });
          this.onLocalHearingLost?.();
        }
      } finally {
        this.wakeBusy = false;
      }
      return;
    }
    // Newer speech supersedes whatever was pending (an older understanding, a step still running).
    const token = ++this.token;
    this.timer("confirm", null);
    this.armWatchdog(token);
    if (phase === "command") this.set({ phase: "working", status: "Hearing…", times: "", suggestions: [] });
    try {
      const wavBase64 = this.wav(samples, phase === "command" ? 8 : 4);
      if (this.prefs.saveAudio) void invoke<string | null>("voice_save_clip", { wavBase64 }).then(noteClip).catch(() => {});
      const quick = live?.finish().catch(() => "");
      const owner = this.onUtterance?.(samples, this.mic?.rate ?? 48000, wavBase64) ?? null;
      this.guard.clip(samples, this.mic?.rate ?? 48000);
      const text = await this.transcribe(wavBase64, "command").catch(async (e) => (await quick) || Promise.reject(e));
      this.timings.mark("heard");
      if (token !== this.token) return;
      if (owner && !this.capture && !(await owner)) return void (token === this.token && this.idle(true));
      if (this.capture) return this.captured(text);
      await this.handle(text, phase);
    } catch (e) {
      if (token !== this.token) return;
      this.set({ error: errorText(e), panel: true });
      void this.idle(true);
    }
  }

  /** The watchdog: if this request still holds a busy state at the limit, go back to listening. */
  private armWatchdog(token: number) {
    this.watchdog.arm(
      () => token === this.token && this.ui.phase === "working" && !this.seg,
      () => {
        this.token++;
        this.store.update((b) => recordEvent(b, "rescued"));
        this.set({ reply: "That took too long, so I stopped waiting. Say it again?", status: "" });
        void this.idle(true, "Say it again…");
      },
      this.limits.watchdog,
    );
  }

  /** Typed in the panel instead of spoken (also handy without a microphone), or a clicked suggestion. */
  async handleTyped(text: string) {
    this.token++;
    this.stopSpeaking();
    this.timings = new Timings();
    this.timings.mark("speechEnd");
    this.timings.mark("heard");
    const mode = this.ui.phase === "confirm" || this.ui.phase === "slot" || this.ui.phase === "ask" ? this.ui.phase : "command";
    this.set({ heard: text, plan: [], reply: "", error: "", help: false, panel: true, suggestions: [], times: "" });
    this.link(endWatchTyped(this.decide(text)));
    await this.handle(text, mode);
  }

  /** A clicked answer button. */
  async answer(id: string) {
    const a = this.askState;
    if (!a) return;
    this.askState = null;
    this.set({ ask: null });
    await a.answer(id, "");
  }

  private decide(text: string): Decision {
    return resolve(text, { brain: this.store.brain, memory: this.memory, macros: this.ui.macros, learned: this.learnedStore, apps: this.apps, pc: lastContext() });
  }

  private async handle(raw: string, mode: Phase) {
    const text = cleanTranscript(raw);
    this.set({ partial: "" });
    if (!text) {
      if (mode === "confirm" || mode === "slot" || mode === "ask") return void this.reask(mode);
      // Noise with no words: quietly keep listening.
      return void this.idle(true);
    }
    // Our own voice coming back through the speakers is not a command.
    if (performance.now() < this.lastSpoken.until && isEcho(text, this.lastSpoken.text)) return void this.idle(true);
    // Older echoes, whisper's inventions on silence, letter soup (v3/hearGuard.ts).
    if (this.guard.blocks(text, mode !== "ask" && mode !== "confirm" && mode !== "slot", performance.now())) return void this.idle(true);
    // An answer ("yes", a detail) isn't the command: the run log and Repeat keep the words of the command.
    if (mode !== "ask" && mode !== "confirm" && mode !== "slot") (this.prevHeard = this.lastHeard), (this.lastHeard = text);
    this.set({ heard: text, panel: true });
    if (mode === "ask" && this.askState) return void this.onAnswer(this.askState, text);
    if (mode === "confirm" && this.pending) {
      const r = correctionOf(text) ? "no" : yesNo(text);
      if (r === "yes") return void this.confirm();
      if (r === "no") return void this.cancelPending();
      return void this.reask("confirm");
    }
    if (mode === "slot" && this.slot) {
      const s = this.slot;
      const filled = fillSlot(s.step, text);
      if (!filled) {
        if (yesNo(text) === "no" || s.asked >= 1) {
          this.set({ reply: "Cancelled." });
          return void this.idle(true);
        }
        s.asked++;
        this.say(s.step.ask ?? "Sorry?");
        return void this.listenForReply("slot");
      }
      this.slot = null;
      return void this.plan([filled, ...s.rest], s.say);
    }
    return void this.command(text);
  }

  /** A command: decide, then run, ask, or say it isn't one. */
  private async command(text: string) {
    if (isWrong(text) && this.lastRun && Date.now() - this.lastRun.at < 60000) return void this.wrong(text);
    const d = this.decide(text);
    if (this.convo && (await this.convo.take(text, d))) return;
    this.timings.via = d.kind === "run" ? d.via : "";
    if (d.kind === "correction") return void this.corrected(d.meant);
    if (d.kind === "run") {
      this.againCount = 0;
      noteCommand(text);
      if (d.picked) this.say(d.picked);
      return void this.plan(d.steps, "");
    }
    if (d.kind === "none" && d.reply) return void (this.set({ reply: d.reply, plan: [] }), this.say(d.reply), this.idle(true));
    if (d.kind === "ask") return void this.didYouMean(text, d.candidate, d.steps, d.question);
    if (d.kind === "partial") {
      const known = d.steps;
      return void this.askFor(`I didn't get “${d.unknown}”. Say that part again?`, [], [], () => this.idle(true), (more) => {
        const m = this.decide(more);
        if (m.kind !== "run") return false;
        void this.plan([...known, ...m.steps], "");
        return true;
      });
    }
    const hard = text.match(/^(?:think harder|think hard|use the cloud)[,:]?\s+(.+)$/i);
    if (hard) return void this.think(hard[1], [], true);
    return void this.think(text, d.suggestions);
  }

  /** "no, I said open Godot": learn it for what was heard before, mark the last run wrong, then do it. */
  private async corrected(meant: string) {
    const before = this.prevHeard;
    if (before && normalize(before) !== normalize(meant)) this.store.update((b) => addCorrection(b, before, meant, "fix"));
    const last = this.lastRun;
    if (last && Date.now() - last.at < 60000) this.store.update((b) => markWrong(b, last.id, meant));
    this.lastRun = null;
    this.lastHeard = meant;
    this.set({ heard: meant });
    await this.command(meant);
  }

  /** "wrong" / "undo" right after a command: undo it, ask what was meant, learn the answer (v3/watch.ts). */
  private async wrong(text: string) {
    const said = this.prevHeard;
    const last = this.lastRun!;
    this.lastRun = null;
    if (!/undo/.test(text)) this.store.update((b) => markWrong(b, last.id, ""));
    const r = await this.undoLast();
    return this.askFor(`${r === "Undone." ? "Undone. " : ""}What did you mean?`, [], [], () => this.idle(true), (more) => {
      if (yesNo(more) === "no") return void (this.set({ reply: "Okay." }), this.idle(true)), true;
      if (this.decide(more).kind === "run") this.store.update((b) => markWrong(addCorrection(b, said, more, "fix"), last.id, more));
      void this.command(more);
      return true;
    });
  }

  /** The ✗ next to the last action, with what was meant (empty = just wrong). */
  fixLast(meant: string) {
    const r = this.lastRun;
    if (r) this.store.update((b) => markWrong(b, r.id, meant));
  }

  private link(l: Link | null) {
    if (l) this.store.update((b) => learnLink(b, l.said, l.steps));
  }

  private didYouMean(heard: string, candidate: string, steps: Step[], question: string) {
    question = this.convo?.ask?.(question, candidate) ?? question;
    this.store.update((b) => logFail(b, heard, "unsure", this.timings.summary()).brain);
    return this.askFor(question, YES_NO, opt([["yes", "Yes"], ["no", "No"]]), async (id) => {
      this.store.update((b) => recordEvent(b, id === "yes" ? "yes" : "no"));
      if (id !== "yes") {
        this.set({ reply: "Sorry, say that again?" });
        this.say("Sorry, say that again?", "apologetic");
        return void this.idle(true, "Say it again…");
      }
      // Learned: next time these words run it at once (owner's answer 13).
      this.store.update((b) => addCorrection(b, heard, candidate, "yes"));
      if (steps.length) return void this.plan(steps, "");
      await this.command(candidate);
    });
  }

  /** Asks a short question and listens for the answer without the wake phrase. */
  private async askFor(question: string, options: ChoiceOption[], labels: { id: string; label: string }[], answer: Ask["answer"], free?: Ask["free"]) {
    this.askState = { question, options, labels, answer, free, tries: 0 };
    this.sound("ask");
    this.set({ reply: question, ask: { question, options: labels }, plan: [] });
    this.say(question);
    await this.listenForReply("ask");
  }

  private async onAnswer(a: Ask, text: string) {
    const fix = correctionOf(text);
    if (fix) {
      this.askState = null;
      this.set({ ask: null });
      this.prevHeard = this.lastHeard;
      return void this.corrected(fix);
    }
    const id = a.options.length ? matchChoice(text, a.options) : null;
    if (id) {
      this.askState = null;
      this.set({ ask: null });
      return void a.answer(id, text);
    }
    if (a.free && (await a.free(text))) {
      if (this.askState === a) {
        this.askState = null;
        this.set({ ask: null });
      }
      return;
    }
    // Not an answer: a new command supersedes the question; otherwise ask once more, then let it go.
    const d = this.decide(text);
    if (d.kind === "run" || d.kind === "correction") {
      this.askState = null;
      this.set({ ask: null });
      this.lastHeard = text;
      return void this.command(text);
    }
    return void this.reask("ask");
  }

  /** "Sorry?" once, then back to listening (a question never hangs). */
  private reask(mode: Phase) {
    const a = this.askState;
    if (mode === "ask" && a && a.tries < 1) {
      a.tries++;
      this.say(`Sorry? ${a.question}`);
      return void this.listenForReply("ask");
    }
    if (mode === "confirm" && this.pending && !this.pending.countdown) {
      if (this.reasked) return void this.cancelPending("No clear answer, so nothing was done.");
      this.reasked = true;
      this.say("Yes or no?");
      return void this.listenForReply("confirm");
    }
    if (mode === "confirm" && this.pending?.countdown) return void this.listenForReply("confirm");
    this.set({ reply: "Cancelled." });
    void this.idle(true);
  }

  /** The home AI for what the built-ins don't know (v3/think.ts). */
  private think(text: string, sugg: string[], harder = false) {
    return think(this as unknown as ThinkHost, text, sugg, harder);
  }

  /** Never a dead end: say it, show the closest commands, and listen again without the wake phrase. */
  notFound(text: string, sugg: string[], why: string) {
    this.sound("error");
    this.store.update((b) => logFail(b, text, "notFound", this.timings.summary()).brain);
    const misheard = text.split(" ").length <= 3 && !why;
    const msg = misheard ? "Sorry, say that again?" : `I don't have that command.${sugg[0] ? ` Try “${sugg[0]}”.` : ""}`;
    this.set({ reply: msg, error: why, suggestions: sugg, plan: [] });
    watchFailure(text, () => this.host?.page ?? "", (l) => this.link(l));
    void import("./v3/propose").then((m) => m.proposeIfUnmet(text)).catch(() => {});
    this.againCount++;
    if (this.againCount > 2 || !switchOn("askAgain")) {
      this.againCount = 0;
      return void this.idle(false);
    }
    this.say(msg, "apologetic");
    void this.idle(true, "Say it again…");
  }

  /** Checks steps: refusals, a missing detail, what's on screen, confirms and countdowns; then runs them. */
  private async plan(steps: Step[], say: string) {
    this.timings.mark("understood");
    const bad = steps.find(isForbidden);
    const blocked = steps.some((s) => BLOCKED.test(JSON.stringify(s.args)));
    if (bad || blocked) {
      const msg = blocked ? "I don't open, find or act on anything called EverBetter by voice." : bad!.action.includes("press") ? "I don't press buy, pay or send-money buttons. Please do that yourself." : "I don't type passwords or card numbers. Please type that yourself.";
      this.set({ reply: msg, plan: [] });
      this.say(msg);
      return void this.idle(true);
    }
    // "close" with nothing named: the app just used, when there is one (guess smart, else ask).
    for (const st of steps) if (st.action === "window" && st.missing === "name" && this.memory.target && ["open_app", "switch_app", "window"].includes(this.memory.target.action)) Object.assign(st, { args: { ...st.args, name: this.memory.target.value }, missing: undefined, ask: undefined });
    const ask = steps.findIndex((s) => s.missing);
    if (ask >= 0) {
      const first = steps.slice(0, ask);
      if (first.length) await this.execute(first, "", false, false);
      this.slot = { step: steps[ask], rest: steps.slice(ask + 1), say, asked: 0 };
      this.set({ plan: [], reply: steps[ask].ask ?? "" });
      this.say(steps[ask].ask ?? "Which one?");
      return void this.listenForReply("slot");
    }
    for (const st of steps) {
      if (st.action === "press") {
        const found = previewPress(String(st.args.label));
        if (!found) {
          const msg = `I couldn't find “${st.args.label}” on screen.`;
          this.set({ reply: msg, plan: [] });
          this.say(msg);
          return void this.idle(true);
        }
        st.meta = { ...st.meta, ...found };
      }
      // Typing goes to another program when Omnex isn't the window in front.
      if (st.action === "type_text") st.meta = { ...st.meta, external: !document.hasFocus() };
    }
    if (steps.some(isForbidden)) return void this.plan(steps, say);
    this.set({ plan: steps.map(describeStep), suggestions: [] });
    if (steps.some((s) => asksFirst(s, this.v3.ask))) {
      this.pending = { steps, say, countdown: false };
      return void this.askConfirm();
    }
    await this.execute(steps, say, false);
  }

  /** Listens for a short answer (a confirm, a missing detail or a question), without the wake phrase. */
  private async listenForReply(mode: "confirm" | "slot" | "ask", prompt?: string) {
    if (prompt) this.say(prompt);
    const listening = !!this.engines.hearing && (await this.openMic());
    this.vad?.retime(REPLY_TIMING);
    this.guardUntil = performance.now() + 200;
    this.watchdog.disarm();
    const status = mode === "confirm" ? (listening ? "Say “yes” or “no”, or click" : "Click Confirm or Cancel") : listening ? "Listening for your answer…" : "Type your answer below";
    this.set({ phase: mode, status, panel: true });
    this.timer("confirm", CONFIRM_MS, () => {
      if (this.ui.phase === "confirm") void this.cancelPending("No answer, so nothing was done.");
      else if (this.ui.phase === "slot" || this.ui.phase === "ask") void this.idle();
    });
  }

  /** Risky steps ask once: "Sure? …" (owner's answers 7 and 9). */
  private async askConfirm() {
    if (!this.pending) return void this.idle();
    this.reasked = false;
    this.sound("ask");
    // First and last sentences come from the voice lab's reply cache (instant); the middle is generated meanwhile.
    this.say(`Are you sure? This will ${this.ui.plan.join(", then ").replace(/^./, (c) => c.toLowerCase())}. Yes or no?`, "neutral");
    await this.listenForReply("confirm");
  }

  async confirm() {
    const p = this.pending;
    if (!p) return;
    this.timer("confirm", null);
    // Sleep, restart and shut down count down, so "cancel" still stops them.
    if (!p.countdown && p.steps.some(needsCountdown)) {
      p.countdown = true;
      return void this.countdown();
    }
    this.pending = null;
    this.timer("tick", null);
    this.set({ countdown: null });
    this.token++;
    await this.execute(p.steps, p.say, true);
  }

  private async countdown() {
    const token = this.token;
    let left = COUNTDOWN_S;
    this.say(`In ${COUNTDOWN_S} seconds. Say cancel to stop.`);
    await this.listenForReply("confirm");
    this.timer("confirm", null);
    const tick = () => {
      if (token !== this.token || !this.pending) return;
      left--;
      this.set({ countdown: left, status: `In ${left} s — say “cancel” to stop` });
      if (left <= 0) return void this.confirm();
      this.timer("tick", 1000, tick);
    };
    this.set({ countdown: left, status: `In ${left} s — say “cancel” to stop` });
    this.timer("tick", 1000, tick);
  }

  async cancelPending(msg = "Cancelled. Nothing was done.") {
    this.clearAsks();
    this.timer("confirm", null);
    this.timer("tick", null);
    this.token++;
    this.set({ reply: msg, plan: [], countdown: null });
    this.say(msg);
    void this.idle(true);
  }

  private ctx(confirmed: boolean): RunCtx {
    const h = this.host!;
    return {
      ...h,
      confirmed,
      speak: (t) => this.speak(t, true),
      stopSpeaking: () => {
        this.stopSpeaking();
        this.clearAsks();
      },
      sleep: () => {
        this.sleepAfter = true;
      },
      showHelp: () => this.set({ help: true, panel: true }),
      voice: (what, value) => voiceSet(this, what, value),
      library: (op, query) => voiceLibrary(this, op, query),
      undo: () => this.undoLast(),
      macros: macroOps({ list: () => this.ui.macros, save: (l) => this.saveMacros(l), memory: () => this.memory, setMemory: (m) => void (this.memory = m) }),
      timers: { start: (s, label, text) => this.userTimers.start(s, label, text), cancel: () => this.userTimers.cancel(), status: () => this.userTimers.status() },
    };
  }

  private async undoLast(): Promise<string> {
    const e = this.ui.log.find((x) => x.undo);
    if (!e?.undo) return "There's nothing I can undo.";
    this.set({ log: this.ui.log.map((x) => (x === e ? { ...x, undo: undefined, text: `${x.text} (undone)` } : x)) });
    const r = await runStep(e.undo, this.ctx(true));
    return r.say.startsWith("That didn't work") ? r.say : "Undone.";
  }

  /** The Undo button in the panel's log. */
  async undoEntry(id: number) {
    const e = this.ui.log.find((x) => x.id === id);
    if (!e?.undo || !this.host) return;
    const undo = e.undo;
    this.set({ log: this.ui.log.map((x) => (x.id === id ? { ...x, undo: undefined, text: `${x.text} (undone)` } : x)) });
    const r = await runStep(undo, this.ctx(true));
    this.set({ reply: r.say.startsWith("That didn't work") ? r.say : "Undone." });
  }

  /** Closing an app: one saved window closes; several or unsaved work asks first (owner's answers C and D). */
  private async closeStep(st: Step): Promise<RunResult | "asked"> {
    const name = String(st.args.name ?? "");
    let wins: OpenWin[];
    try {
      wins = name ? await windowsOf(name) : [];
    } catch (e) {
      return { say: `That didn't work: ${errorText(e)}` };
    }
    if (!name) return runStep(st, this.ctx(true));
    const label = appLabel(name, wins);
    const plan = planClose(name, wins);
    const run = async (close: OpenWin[], mode: "close" | "save" | "discard") => {
      const r = await closeWindows(close.map((w) => w.id), mode).catch((e) => ({ closed: 0, asking: [errorText(e)], left: close.length }));
      return { say: closedSay(label, r.closed, r.asking) };
    };
    if (plan.kind === "none") return { say: plan.say };
    if (plan.kind === "one") return run([plan.win], "close");
    const unsavedAsk = (close: OpenWin[], unsaved: OpenWin[]) =>
      this.askFor(unsavedQuestion(unsaved), SAVE_CHOICE, opt([["save", "Save"], ["discard", "Don't save"], ["cancel", "Cancel"]]), async (id) => {
        if (id === "cancel") return this.cancelPending("Okay, nothing was closed.");
        await this.finish(await run(close, id as "save" | "discard"));
      });
    if (plan.kind === "unsaved") {
      await unsavedAsk(plan.wins, plan.wins);
      return "asked";
    }
    const pick = async (p: "all" | "front" | number) => {
      const c = choose(plan.wins, p);
      if (c.unsaved.length) return unsavedAsk(c.close, c.unsaved);
      await this.finish(await run(c.close, "close"));
    };
    const listAsk = () =>
      this.askFor(listQuestion(plan.wins), CLOSE_MANY.filter((o) => o.id === "all" || o.id === "cancel"), opt([["all", "All"], ["cancel", "Cancel"]]), (id) => (id === "all" ? pick("all") : this.cancelPending("Okay, nothing was closed.")), (text) => {
        const i = pickFromList(text, plan.wins.map((w) => w.title));
        if (i === null) return false;
        void pick(i);
        return true;
      });
    await this.askFor(plan.question, CLOSE_MANY, opt([["all", "All of them"], ["front", "Just the front one"], ["list", "List them"], ["cancel", "Cancel"]]), (id) =>
      id === "cancel" ? this.cancelPending("Okay, nothing was closed.") : id === "list" ? listAsk() : pick(id as "all" | "front"),
    );
    return "asked";
  }

  /** Shows and (for errors) says a close result, then listens again. */
  private async finish(r: RunResult) {
    this.set({ reply: r.say, plan: [] });
    if (FAILED.test(r.say) || r.say.includes("asking")) this.say(r.say);
    else this.sound("ok");
    void this.idle(true);
  }

  private async execute(steps: Step[], aiSay: string, confirmed: boolean, finish = true) {
    if (!this.host) return;
    const token = this.token;
    this.armWatchdog(token);
    this.set({ phase: "working", status: "Working…" });
    const sends = steps.some((s) => s.action === "send_message" || s.action === "regenerate" || (s.action === "new_chat" && s.args.text));
    const before = sends ? await chatStatus() : null;
    const said: string[] = [];
    const shown: string[] = [];
    let follow = false;
    let speakAnyway = false;
    const log: LogEntry[] = [];
    // A spoken answer that takes a moment gets an instant cached "One moment." (generated speech needs ~0.55 s).
    const ack = steps.some((s) => ALWAYS_SPOKEN.has(s.action)) ? window.setTimeout(() => token === this.token && this.say("One moment."), 350) : 0;
    for (const [i, st] of steps.entries()) {
      const r = st.action === "window" && st.args.op === "close" ? await this.closeStep(st) : await runStep(st, this.ctx(confirmed));
      window.clearTimeout(ack);
      if (r === "asked") {
        // The close question is up; the rest runs after the answer.
        const rest = steps.slice(i + 1);
        const a = this.askState;
        if (a && rest.length) {
          const orig = a.answer;
          a.answer = async (id, t) => {
            await orig(id, t);
            if (id !== "cancel") await this.execute(rest, "", confirmed);
          };
        }
        this.memory = remember(this.memory, steps.slice(0, i + 1));
        return;
      }
      if (token !== this.token) return;
      if (r.say) shown.push(r.say);
      if (r.say && !r.quiet) said.push(r.say);
      follow ||= !!r.follow;
      speakAnyway ||= ALWAYS_SPOKEN.has(st.action) || FAILED.test(r.say);
      if (actionDef(st.action)?.pc || r.undo) log.push({ id: ++this.logId, text: `${describeStep(st)} — ${r.say || "done"}`, undo: r.undo });
    }
    this.timings.mark("done");
    if (this.sayAll) (speakAnyway = true), (this.sayAll = false);
    this.memory = remember(this.memory, steps);
    const t = this.timings.summary();
    const times = formatTimes(t);
    if (times) console.debug(`[voice] ${times}`);
    this.learnRun(steps, t);
    this.set({ reply: shown.join(" ") || aiSay, times, log: [...log.reverse(), ...this.ui.log].slice(0, 8) });
    // Act first, talk second; simple commands only make a sound (owner's answer 10).
    const reply = said.length ? said.join(" ") : aiSay;
    if (reply && (speakAnyway || (this.prefs.replies !== "silent" && !steps.every((s) => actionDef(s.action)?.pc || s.action === "open_page")))) this.say(reply);
    else this.sound("ok");
    if (follow && this.engines.speaking !== "off" && token === this.token) void this.followAnswer(before?.lastId ?? null, token);
    if (finish && !(await this.offerRoutine())) void this.idle(true);
  }

  /** The readout, the mistake log, favorites and routines. */
  private learnRun(steps: Step[], t: StageTimes) {
    let id = 0;
    this.store.update((b) => {
      const r = logOk(b, this.lastHeard, steps, t);
      id = r.id;
      return r.brain;
    });
    this.lastRun = { id, at: Date.now() };
  }

  /** A morning routine noticed on 3 days: offered once ("start my morning"). */
  private async offerRoutine(): Promise<boolean> {
    const apps = noticedRoutine(this.store.brain);
    if (!apps) return false;
    this.store.update((b) => markOffered(b, apps));
    await this.askFor(`You often open ${apps.join(" and ")} in the morning. Want a “start my morning” command for that?`, YES_NO, opt([["yes", "Yes"], ["no", "No"]]), (id) => {
      if (id === "yes") this.saveMacros([...this.ui.macros.filter((m) => m.phrase !== "start my morning"), { phrase: "start my morning", commands: apps.map((a) => `open ${a}`) }]);
      const msg = id === "yes" ? "Done. Say “start my morning” any time." : "Okay, I won't ask again.";
      this.set({ reply: msg });
      this.say(msg);
      void this.idle(true);
    });
    return true;
  }

  /** "Test with my voice": hears the next utterance, decides, and reports it without running anything. */
  captureNext(): Promise<{ heard: string; ms: number; decision: Decision }> {
    return new Promise((res) => {
      this.capture = res;
      void this.listen();
    });
  }

  private captured(text: string) {
    const done = this.capture;
    this.capture = null;
    const d = this.decide(text);
    this.timings.mark("understood");
    const t = this.timings.summary();
    done?.({ heard: text, ms: (t.heardMs ?? 0) + (t.understoodMs ?? 0), decision: d });
    void this.idle(false);
  }

  /** "This was wrong → it should have been …" from the mistake log. */
  fixRun(id: number, shouldBe: string) {
    this.store.update((b) => markWrong(b, id, shouldBe));
  }

  /** After a question went to the AI: wait for the answer (still listening) and read it. */
  private async followAnswer(beforeId: string | null, token: number) {
    const started = Date.now();
    let sawBusy = false;
    await later(800);
    while (Date.now() - started < ANSWER_WAIT_MS) {
      if (token !== this.token) return;
      const s = await chatStatus();
      if (!s) return;
      sawBusy ||= s.busy;
      if (!s.busy && s.lastId && s.lastId !== beforeId) {
        if (token !== this.token) return;
        await this.speak(s.lastText, true);
        return;
      }
      // The send never started (blocked, or nothing to send): stop waiting.
      if (!sawBusy && !s.busy && Date.now() - started > 6000) return;
      await later(500);
    }
  }

  // ---------- speaking ----------

  stopSpeaking() {
    this.sp.stop();
    this.speaking = false;
  }

  /** A short reply, not waited for: barge-in allowed. */
  private say(text: string, tone?: string) {
    void this.speak(text, false, tone);
  }

  /** Says text with the chosen voice. Markdown and code are left out; resolves when done or stopped.
   *  Talking over it stops it (barge-in); its own voice never wakes it. */
  /** Makes a line ahead (lessons) in the voice speak() would use for it, so it plays whole without lag later.
   *  Resolves true when it's ready (at once for voices that need nothing made). */
  prepareSpeech(text: string, main = false): Promise<boolean> {
    const t = speakableText(splitCues(text).clean, 600);
    if (!t || this.engines.speaking === "off" || !this.prefs.enabled) return Promise.resolve(true);
    const mode = replyEngine({ speaking: this.engines.speaking, long: main, fastQuick: this.prefs.fastQuick, naturalReady: !!this.env.naturalVoice });
    return this.sp.prepare(t, mode);
  }

  /** Forgets the lines made ahead. */
  clearPrepared(): void {
    this.sp.clearPrepared();
  }

  /** `main`: a short line in the main voice when it was made ahead (lesson lines, so the slow main voice keeps
   *  pace); a line that wasn't made ahead stays on the quick voice so it doesn't wait. */
  async speak(text: string, long = false, tone?: string, main = false): Promise<void> {
    let t = speakableText(takeCues(text), long ? 4000 : 600);
    if (t && this.shapeSpeech) t = this.shapeSpeech(t, long);
    if (!t || this.engines.speaking === "off" || !this.prefs.enabled || quietNow()) return;
    speakStart();
    meterTone(tone); // the hologram companion shows the tone as speed and intensity
    // A slow main voice (Orpheus, Chatterbox) reads answers; quick replies stay on Kokoro when that's on.
    const mode = replyEngine({ speaking: this.engines.speaking, long: long || (main && this.sp.preparedMain(t, tone)), fastQuick: this.prefs.fastQuick, naturalReady: !!this.env.naturalVoice });
    if (this.pendingNotice) {
      t = `${this.pendingNotice} ${t}`;
      this.pendingNotice = null;
    }
    this.stopSpeaking();
    const my = this.sp.token;
    this.speaking = true;
    const prevPhase = this.ui.phase;
    if (long) this.set({ phase: "speaking", status: "Speaking (talk, Esc or the hotkey stops)" });
    this.lastSpoken = { text: t, until: Number.POSITIVE_INFINITY };
    try {
      if (mode === "cloud") {
        try {
          const url = await invoke<string>("voice_speak", { text: t, service: this.engines.cloudVoice });
          if (my === this.sp.token) await this.sp.play(url, my);
          return;
        } catch (e) {
          this.set({ error: `Cloud voice failed, using this computer's voice: ${errorText(e)}` });
        }
      }
      if (mode === "server") {
        try {
          await this.sp.server(t, my, tone);
          this.fallback = { told: false };
          return;
        } catch (e) {
          this.set({ error: `The speech server failed, using another voice: ${errorText(e)}` });
          if (!this.fallback.told) {
            this.fallback = { told: true };
            t = `${mainVoiceLabel(this.prefs)} isn't answering, so ${this.env.naturalVoice ? quickName(this) : "this computer's voice"} speaks for now. ${t}`;
          }
        }
      }
      if (mode === "natural" || mode === "server") {
        try {
          await this.sp.natural(t, my);
          return;
        } catch (e) {
          if (mode === "natural") this.set({ error: `The natural voice failed, using this computer's voice: ${errorText(e)}` });
        }
      }
      if (my === this.sp.token) await this.sp.local(t, my);
    } finally {
      if (my === this.sp.token) this.speaking = false;
      this.lastSpoken = { text: t, until: performance.now() + 2500 };
      this.guard.spoke(t, performance.now());
      this.echoUntil = performance.now() + 600;
      if (long && this.ui.phase === "speaking") this.set({ phase: prevPhase === "speaking" ? "working" : prevPhase, status: "" });
      if (long && this.ui.phase === "working" && this.pending === null && this.slot === null && this.askState === null) void this.idle(true);
    }
  }
}
