// Voice control: the running part. Owns the microphone, decides when someone is talking, checks for the
// wake phrase (on this computer only), hears commands, understands them (built-in commands, follow-ups,
// several at once, your custom commands; the chosen AI only for the rest), asks for a missing detail or a
// confirm, runs the steps at once and answers while it already listens again.
// VoiceControl.tsx shows its state; nothing here is React, so the audio callbacks never see stale state.
import { Channel, invoke } from "@tauri-apps/api/core";
import { api, errorText, NAVIGATE } from "../api";
import { notifications } from "../notify";
import { isEmbeddingModel, loadModels, refreshProviders } from "../providers";
import { encodeWav, toBase64 } from "../speech";
import { downsample, rms, trimSilence, Vad } from "./audio";
import { actionDef, buildUnderstandSystem, buildUnderstandUser, describeStep, isForbidden, needsConfirm, needsCountdown, parseAiActions, suggestCommands, type Step } from "./commands";
import { catalogHelp } from "./catalog";
import { chooseEngines, DEFAULT_PREFS, encodePref, LOCAL_HEARING_HELP, PREF_KEYS, VOICE_PREFS_CHANGED, type EngineEnv, type Engines, type VoicePrefs } from "./engines";
import { formatDuration } from "./everyday";
import { currentVoiceKey, ENGINE_LABEL, fallbackNotice, findVoice, isSlowEngine, mainVoiceLabel, quickSid, quickVoiceName, replyEngine, serverChain, sortVoices, stepVoice, VOICE_LIBRARY_OPEN, VOICE_LIBRARY_OPEN_KEY, type LibraryVoice } from "./library";
import { WavStream } from "./wavStream";
import { loadLists, loadVoiceLibrary, playPreview, setFavorite, makeMainVoice } from "./libraryRuntime";
import { chatStatus, previewPress, runStep, visibleLabels, type RunCtx, type RunResult } from "./registry";
import { emptyStore, learnedPhrases, matchLearned, parseLearned, type LearnedStore } from "./learned";
import { fillSlot, isEcho, macroFrom, parseMacros, remember, understand, type Macro, type VoiceMemory } from "./smart";
import { cleanTranscript, confirmReply, matchWake, normalize, splitSentences } from "./text";
import { formatTimes, Timings } from "./timing";

export type Phase = "off" | "asleep" | "wake" | "command" | "working" | "confirm" | "slot" | "speaking";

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
}

/** What the page gives the controller each render. */
export type HostCtx = Pick<RunCtx, "page" | "settings" | "setSetting">;

// Speed: short pauses end a phrase; noisy rooms are handled by the VAD's own noise floor.
const WAKE_TIMING = { endSilenceMs: 500, minSpeechMs: 250, maxSpeechMs: 5000 };
const COMMAND_TIMING = { endSilenceMs: 550, minSpeechMs: 200, maxSpeechMs: 6000 };
const REPLY_TIMING = { endSilenceMs: 500, minSpeechMs: 150, maxSpeechMs: 4000 };
const PREROLL_MS = 300;
const NO_SPEECH_MS = 7000;
const FOLLOW_UP_MS = 8000;
const CONFIRM_MS = 25000;
const COUNTDOWN_S = 10;
const ANSWER_WAIT_MS = 180000;
/** Answers to questions are spoken even when replies are silent. */
const ALWAYS_SPOKEN = new Set(["tell_time", "tell_date", "calc", "convert", "random", "usage_today", "limit_reset", "timers_status", "automation_status", "describe_screen", "greet", "macro_list", "installs_check"]);
const LOCAL_ORDER = ["lmstudio", "llamacpp", "ollama", "jan", "gpt4all", "local-openai"];
const WARM = ["Done.", "Okay.", "Cancelled. Nothing was done.", "Opened Notes.", "Opened Settings.", "Noted.", "Asking.", "Say confirm or cancel."];

const later = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

function concat(parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function micError(e: unknown): string {
  const name = (e as { name?: string })?.name ?? "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Omnex isn't allowed to use the microphone. When Omnex asks, choose Allow. On Windows also check Settings → Privacy & security → Microphone → “Let desktop apps access your microphone”. On a Mac: System Settings → Privacy & Security → Microphone → Omnex.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone was found. Plug one in or pick a default microphone in your system's sound settings.";
  if (name === "NotReadableError") return "Another app is using the microphone. Close it and try again.";
  return `The microphone didn't start: ${errorText(e)}`;
}

/** The microphone as float blocks. */
class Mic {
  stream: MediaStream | null = null;
  ctx: AudioContext | null = null;
  private node: ScriptProcessorNode | null = null;
  rate = 48000;
  frameMs = 43;

  async open(onFrame: (s: Float32Array) => void) {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    const ctx = new AudioContext();
    this.ctx = ctx;
    if (ctx.state === "suspended") await ctx.resume().catch(() => {});
    this.rate = ctx.sampleRate;
    const src = ctx.createMediaStreamSource(this.stream);
    // 2048-sample blocks (~43 ms): the end of speech is noticed sooner than with bigger blocks.
    const node = ctx.createScriptProcessor(2048, 1, 1);
    this.frameMs = (2048 / this.rate) * 1000;
    node.onaudioprocess = (e) => onFrame(new Float32Array(e.inputBuffer.getChannelData(0)));
    const mute = ctx.createGain();
    mute.gain.value = 0;
    src.connect(node);
    node.connect(mute);
    mute.connect(ctx.destination);
    this.node = node;
  }

  close() {
    if (this.node) this.node.onaudioprocess = null;
    this.node?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close().catch(() => {});
    this.node = null;
    this.stream = null;
    this.ctx = null;
  }

  /** A short tone: "I'm listening". */
  beep(freq = 880) {
    const ctx = this.ctx;
    if (!ctx || ctx.state === "closed") return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    g.gain.value = 0.05;
    o.frequency.value = freq;
    o.connect(g);
    g.connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.07);
  }
}

interface Timer { id: number; label: string; text?: string; endsAt: number; handle: number }

export class VoiceController {
  ui: VoiceUi = { phase: "off", micOn: false, status: "", heard: "", plan: [], reply: "", error: "", notes: [], level: 0, help: false, panel: false, wakePaused: false, suggestions: [], times: "", log: [], countdown: null, macros: [], learned: [] };
  prefs: VoicePrefs = DEFAULT_PREFS;
  engines: Engines = chooseEngines(DEFAULT_PREFS, { offline: false, localHearing: false, openaiKey: false, elevenlabsKey: false });
  host: HostCtx | null = null;

  private listeners = new Set<(u: VoiceUi) => void>();
  private mic: Mic | null = null;
  private opening: Promise<boolean> | null = null;
  private vad: Vad | null = null;
  private preroll: Float32Array[] = [];
  private seg: Float32Array[] | null = null;
  private wakeBusy = false;
  private pending: { steps: Step[]; say: string; countdown: boolean } | null = null;
  private slot: { step: Step; rest: Step[]; say: string; asked: number } | null = null;
  private timers: Record<string, number> = {};
  private speakEnd: (() => void) | null = null;
  private audio: HTMLAudioElement | null = null;
  private token = 0;
  private speakToken = 0;
  private guardUntil = 0;
  private sleepAfter = false;
  private lastLevelAt = 0;
  private lastWakeError = 0;
  private logId = 0;
  private memory: VoiceMemory = {};
  private timings = new Timings();
  /** A short reply is playing: speaking a new command interrupts it. Long reads can't be interrupted by voice. */
  private speakingShort = false;
  private lastSpoken = { text: "", until: 0 };
  private voiceCache = new Map<string, string>();
  private warmed = false;
  private env: EngineEnv = { offline: false, localHearing: false, openaiKey: false, elevenlabsKey: false };
  /** "The speech server isn't running" is said once (again after it was back). */
  private fallback = { told: false };
  private pendingNotice: string | null = null;
  private userTimers: Timer[] = [];
  onLocalHearingLost: (() => void) | null = null;

  subscribe(l: (u: VoiceUi) => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private set(patch: Partial<VoiceUi>) {
    this.ui = { ...this.ui, ...patch };
    this.listeners.forEach((l) => l(this.ui));
  }

  private timer(name: string, ms: number | null, fn?: () => void) {
    window.clearTimeout(this.timers[name]);
    if (ms !== null && fn) this.timers[name] = window.setTimeout(fn, ms);
  }

  /** Custom commands from settings (device.voice.macros). */
  loadMacros(raw: string | undefined) {
    this.set({ macros: parseMacros(raw) });
  }

  private learnedStore: LearnedStore = emptyStore();
  /** Commands Omnex made for this computer and the owner approved (device.voice.learned). */
  loadLearned(raw: string | undefined) {
    this.learnedStore = parseLearned(raw);
    this.set({ learned: learnedPhrases(this.learnedStore) });
  }

  private saveMacros(list: Macro[]) {
    this.set({ macros: list });
    void api.settingsSet("device.voice.macros", JSON.stringify(list)).catch(() => {});
  }

  /** New settings or a change on this computer (offline mode, speech server started or stopped). */
  configure(prefs: VoicePrefs, env: EngineEnv) {
    const phrase = this.prefs.wakePhrase;
    this.prefs = prefs;
    this.env = env;
    this.engines = chooseEngines(prefs, env);
    this.set({ notes: this.engines.notes });
    if (!prefs.enabled) return this.shutdown();
    const fb = fallbackNotice(this.fallback, { wantServer: prefs.speaking === "server", serverUp: this.engines.speaking === "server", serverName: mainVoiceLabel(prefs), naturalReady: !!env.naturalVoice, fallbackName: this.quickName() });
    this.fallback = fb.state;
    if (fb.say) this.pendingNotice = fb.say;
    const quickOnKokoro = this.engines.speaking === "server" && prefs.fastQuick && env.naturalVoice;
    if ((this.engines.speaking === "natural" || quickOnKokoro) && !this.warmed) void this.warmVoice();
    // Only when the waiting state should change, so a status refresh never cuts off someone talking.
    const wantWake = this.engines.wake && !this.ui.wakePaused;
    const p = this.ui.phase;
    if (p === "off" || (p === "asleep" && wantWake) || (p === "wake" && (!wantWake || phrase !== prefs.wakePhrase))) void this.idle();
  }

  shutdown() {
    this.token++;
    this.stopSpeaking();
    this.closeMic();
    this.pending = null;
    this.slot = null;
    Object.keys(this.timers).forEach((k) => this.timer(k, null));
    this.set({ phase: "off", status: "", panel: false, help: false, plan: [], level: 0, wakePaused: false, countdown: null });
  }

  hidePanel() {
    this.set({ panel: false, help: false });
  }

  /** Back to waiting. Right after an action, first a short follow-up window without the wake phrase. */
  async idle(followUp = false) {
    if (!this.prefs.enabled) return this.shutdown();
    this.pending = null;
    this.slot = null;
    this.timer("command", null);
    this.timer("confirm", null);
    this.set({ countdown: null });
    if (this.sleepAfter) {
      this.sleepAfter = false;
      this.set({ wakePaused: this.engines.wake });
      followUp = false;
    }
    if (followUp && this.prefs.followUp && this.engines.hearing && (await this.openMic())) {
      this.vad?.retime(COMMAND_TIMING);
      this.seg = null;
      const token = this.token;
      this.set({ phase: "command", status: "Listening for a follow-up…" });
      this.timer("command", FOLLOW_UP_MS, () => {
        if (this.ui.phase === "command" && !this.seg && token === this.token) void this.idle();
      });
      return;
    }
    if (this.engines.wake && !this.ui.wakePaused) {
      if (!(await this.openMic())) return;
      this.vad?.retime(WAKE_TIMING);
      this.seg = null;
      this.set({ phase: "wake", status: `Listening for “${this.prefs.wakePhrase}”` });
    } else {
      this.closeMic();
      this.set({ phase: "asleep", status: "" });
    }
  }

  /** "Mic off" / "stop listening": no wake phrase until the hotkey, the mic button or Resume. */
  pauseWake() {
    this.token++;
    this.stopSpeaking();
    this.set({ wakePaused: true });
    void this.idle();
  }

  resumeWake() {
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
    this.pending = null;
    this.slot = null;
    if (!(await this.openMic())) return;
    this.vad?.retime(COMMAND_TIMING);
    this.seg = null;
    if (beep) this.mic?.beep();
    this.guardUntil = performance.now() + 120;
    this.set({ phase: "command", status: "Listening… speak now", heard: "", plan: [], reply: "", error: "", help: false, panel: true, suggestions: [], countdown: null });
    this.timer("command", NO_SPEECH_MS, () => {
      if (this.ui.phase === "command" && !this.seg) {
        this.set({ reply: "I didn't hear anything." });
        void this.idle();
      }
    });
  }

  /** The hotkey: start listening, or finish what is being said now. */
  hotkey() {
    if (this.ui.phase === "command" && this.seg) return void this.finishNow();
    if (this.ui.phase === "confirm" || this.ui.phase === "slot") return;
    void this.listen();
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
    if (s?.length) void this.onSegment(concat(s), this.ui.phase, performance.now());
  }

  private onFrame(samples: Float32Array) {
    const now = performance.now();
    const level = rms(samples);
    if (now - this.lastLevelAt > 120) {
      this.lastLevelAt = now;
      this.set({ level: Math.min(1, level * 12) });
    }
    const phase = this.ui.phase;
    const hearing = phase === "wake" || phase === "command" || phase === "confirm" || phase === "slot";
    if (!hearing || now < this.guardUntil || !this.vad || !this.mic) {
      this.preroll = [];
      return;
    }
    this.preroll.push(samples);
    while (this.preroll.length * this.mic.frameMs > PREROLL_MS) this.preroll.shift();
    const ev = this.vad.push(level, now);
    if (ev === "start") {
      this.seg = [...this.preroll];
      if (phase === "command") this.timer("command", null);
      // Barge-in: talking over a short reply stops it.
      if (this.speakingShort) this.stopSpeaking();
    } else if (this.seg) this.seg.push(samples);
    if (ev === "end" && this.seg) {
      const s = concat(this.seg);
      this.seg = null;
      void this.onSegment(s, phase, now);
    } else if (ev === "cancel") this.seg = null;
  }

  private wav(samples: Float32Array, maxSec: number): string {
    const rate = this.mic?.rate ?? 48000;
    const trimmed = trimSilence(samples, rate);
    const use = trimmed.length ? trimmed : samples;
    const s16 = downsample(use.length > rate * maxSec ? use.subarray(0, rate * maxSec) : use, rate, 16000);
    return toBase64(encodeWav(s16, 16000));
  }

  private async onSegment(samples: Float32Array, phase: Phase, endedAt: number) {
    this.timings = new Timings();
    this.timings.mark("speechEnd");
    void endedAt;
    if (phase === "wake") {
      if (this.wakeBusy) return;
      this.wakeBusy = true;
      const token = this.token;
      try {
        // Local only, by design: audio never leaves this computer while waiting for the wake phrase.
        // One transcription: if the command came in the same breath, it's used straight away.
        const text = await invoke<string>("voice_wake_check", { wavBase64: this.wav(samples, 5) });
        this.timings.mark("heard");
        if (token !== this.token || this.ui.phase !== "wake") return;
        const m = matchWake(text, this.prefs.wakePhrase);
        if (!m.matched) return;
        if (normalize(m.rest).length > 1) {
          this.mic?.beep();
          this.set({ heard: m.rest, plan: [], reply: "", error: "", help: false, panel: true, suggestions: [] });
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
    if (phase !== "command" && phase !== "confirm" && phase !== "slot") return;
    const token = ++this.token;
    this.timer("confirm", null);
    if (phase === "command") this.set({ phase: "working", status: "Hearing…" });
    try {
      const wavBase64 = this.wav(samples, phase === "command" ? 6 : 4);
      if (this.prefs.saveAudio) void invoke("voice_save_clip", { wavBase64 }).catch(() => {});
      const text = await invoke<string>("speech_transcribe", { wavBase64, engine: this.engines.hearing });
      this.timings.mark("heard");
      if (token !== this.token) return;
      await this.handle(text, phase);
    } catch (e) {
      if (token !== this.token) return;
      this.set({ error: errorText(e), panel: true });
      void this.idle();
    }
  }

  /** Typed in the panel instead of spoken (also handy without a microphone), or a clicked suggestion. */
  async handleTyped(text: string) {
    this.token++;
    this.stopSpeaking();
    this.timings = new Timings();
    this.timings.mark("speechEnd");
    this.timings.mark("heard");
    const mode = this.ui.phase === "confirm" ? "confirm" : this.ui.phase === "slot" ? "slot" : "command";
    this.set({ heard: text, plan: [], reply: "", error: "", help: false, panel: true, suggestions: [] });
    await this.handle(text, mode);
  }

  private async handle(raw: string, mode: Phase) {
    const token = this.token;
    const text = cleanTranscript(raw);
    if (!text) {
      if (mode === "confirm" || mode === "slot") return void this.listenForReply(mode, "Sorry?");
      this.set({ reply: "I didn't catch that." });
      return void this.idle(true);
    }
    // Our own voice coming back through the speakers is not a command.
    if (performance.now() < this.lastSpoken.until && isEcho(text, this.lastSpoken.text)) return void this.idle(true);
    this.set({ heard: text, panel: true });
    if (mode === "confirm" && this.pending) {
      const r = confirmReply(text);
      if (r === "yes") return void this.confirm();
      if (r === "no") return void this.cancelPending();
      if (this.pending.countdown) return void this.listenForReply("confirm");
      this.say("Say confirm or cancel.");
      return void this.listenForReply("confirm");
    }
    if (mode === "slot" && this.slot) {
      const s = this.slot;
      const filled = fillSlot(s.step, text);
      if (!filled) {
        if (confirmReply(text) === "no" || s.asked >= 2) {
          this.set({ reply: "Okay, never mind." });
          return void this.idle(true);
        }
        s.asked++;
        this.say(s.step.ask ?? "Sorry?");
        return void this.listenForReply("slot");
      }
      this.slot = null;
      return void this.plan([filled, ...s.rest], s.say);
    }
    let u = understand(text, this.memory, this.ui.macros);
    // Your own commands first, then the ones Omnex made for this computer, then built-ins.
    if (u.source !== "macro") {
      const l = matchLearned(text, this.learnedStore);
      if (l) u = { steps: l.steps, source: "macro", macro: l.phrase };
    }
    this.timings.via = u.source === "none" ? "" : u.source === "macro" ? `your command “${u.macro}”` : "built-in";
    if (u.steps.length) return void this.plan(u.steps, "");
    if (this.engines.understanding) {
      this.set({ phase: "working", status: "Understanding…" });
      try {
        const eng = this.engines.understanding;
        const modelKey = eng.model === "auto" ? await this.localModel() : eng.model;
        if (!modelKey) throw new Error("NO_LOCAL_AI");
        const answer = await invoke<string>("voice_understand", {
          modelKey,
          engine: eng.engine,
          system: buildUnderstandSystem(),
          text: buildUnderstandUser(text, { page: this.host?.page ?? "", labels: visibleLabels(), recent: this.memory.last ? describeStep(this.memory.last.step) : undefined }),
        });
        if (token !== this.token) return;
        const parsed = parseAiActions(answer);
        if (!parsed.ok) throw new Error(parsed.error);
        this.timings.via = `${eng.engine} AI`;
        if (!parsed.steps.length) {
          this.timings.mark("understood");
          this.set({ reply: parsed.say || "I can't do that yet.", suggestions: suggestCommands(text, 3, catalogHelp().map((c) => c.example)) });
          this.say(parsed.say || "I can't do that yet.");
          return void this.idle(true);
        }
        return void this.plan(parsed.steps, parsed.say);
      } catch (e) {
        if (token !== this.token) return;
        const noAi = (e as Error)?.message === "NO_LOCAL_AI";
        return void this.noMatch(text, noAi ? "No local AI is running to understand that." : errorText(e));
      }
    }
    return void this.noMatch(text, "");
  }

  /** Never a dead end: what was close, and how to turn on AI understanding. */
  private noMatch(text: string, why: string) {
    const sugg = suggestCommands(text, 3, catalogHelp().map((c) => c.example));
    const how = this.engines.understanding
      ? "For anything else, start a local model in LM Studio or Ollama (it's free)."
      : "To understand anything else, turn on Local AI in Settings → General → Voice control and start a model in LM Studio or Ollama (free).";
    this.set({ reply: `I didn't understand that. Try one of these, or say “help”.`, error: why ? `${why} ${how}` : how, suggestions: sugg });
    this.say("I didn't get that. Here are some ideas.");
    void this.idle(true);
  }

  /** The running local model, LM Studio first (the owner's), then llama.cpp, Ollama and the others. */
  private async localModel(): Promise<string | null> {
    const list = await refreshProviders().catch(() => []);
    const local = list.filter((s) => s.kind === "local" && s.available).sort((a, b) => (LOCAL_ORDER.indexOf(a.id) + 1 || 99) - (LOCAL_ORDER.indexOf(b.id) + 1 || 99));
    for (const p of local) {
      const models = await loadModels(p.id).catch(() => []);
      const m = models.find((x) => !x.cloud && !isEmbeddingModel(x.id));
      if (m) return `${p.id}::${m.id}`;
    }
    return null;
  }

  /** Checks steps: refusals, a missing detail, what's on screen, confirms and countdowns; then runs them. */
  private async plan(steps: Step[], say: string) {
    this.timings.mark("understood");
    const bad = steps.find(isForbidden);
    if (bad) {
      const msg = bad.action.includes("press") ? "I don't press buy, pay or send-money buttons. Please do that yourself." : "I don't type passwords or card numbers. Please type that yourself.";
      this.set({ reply: msg, plan: [] });
      this.say(msg);
      return void this.idle(true);
    }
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
    if (steps.some(needsConfirm)) {
      this.pending = { steps, say, countdown: false };
      return void this.askConfirm();
    }
    await this.execute(steps, say, false);
  }

  /** Listens for a short answer (a confirm or a missing detail), without the wake phrase. */
  private async listenForReply(mode: "confirm" | "slot", prompt?: string) {
    if (prompt) this.say(prompt);
    const listening = !!this.engines.hearing && (await this.openMic());
    this.vad?.retime(REPLY_TIMING);
    this.seg = null;
    this.guardUntil = performance.now() + 200;
    this.set({ phase: mode, status: mode === "confirm" ? (listening ? "Say “confirm” or “cancel”, or click" : "Click Confirm or Cancel") : listening ? "Listening for your answer…" : "Type your answer below", panel: true });
    this.timer("confirm", CONFIRM_MS, () => {
      if (this.ui.phase === "confirm") void this.cancelPending("No answer, so nothing was done.");
      else if (this.ui.phase === "slot") void this.idle();
    });
  }

  /** Risky steps wait for a spoken or clicked "confirm". */
  private async askConfirm() {
    if (!this.pending) return void this.idle();
    this.say(`This will ${this.ui.plan.join(", then ").replace(/^./, (c) => c.toLowerCase())}. Say confirm or cancel.`);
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
    this.pending = null;
    this.slot = null;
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
      stopSpeaking: () => this.stopSpeaking(),
      sleep: () => { this.sleepAfter = true; },
      showHelp: () => this.set({ help: true, panel: true }),
      voice: (what, value) => this.voiceSet(what, value),
      library: (op, query) => this.voiceLibrary(op, query),
      undo: () => this.undoLast(),
      macros: {
        list: () => this.ui.macros,
        add: (st) => {
          const m = macroFrom(st);
          if (!m) return "I couldn't use those steps. Say for example: when I say work mode, open VS Code and open Chrome.";
          this.saveMacros([...this.ui.macros.filter((x) => x.phrase !== m.phrase), m]);
          return `Okay. When you say “${m.phrase}”, I'll ${m.commands.join(", then ")}.`;
        },
        rename: (phrase) => {
          const old = this.memory.lastMacro;
          const m = this.ui.macros.find((x) => x.phrase === old);
          const to = normalize(phrase);
          if (!m || !to) return "There's no new custom command to rename.";
          this.saveMacros(this.ui.macros.map((x) => (x === m ? { ...x, phrase: to } : x)));
          this.memory = { ...this.memory, lastMacro: to };
          return `It's called “${to}” now.`;
        },
        remove: (phrase) => {
          const to = normalize(phrase);
          const left = this.ui.macros.filter((x) => x.phrase !== to);
          if (left.length === this.ui.macros.length) return `There's no custom command called “${to}”.`;
          this.saveMacros(left);
          return `Forgot “${to}”.`;
        },
      },
      timers: {
        start: (seconds, label, text) => this.startTimer(seconds, label, text),
        cancel: () => {
          const n = this.userTimers.length;
          this.userTimers.forEach((t) => window.clearTimeout(t.handle));
          this.userTimers = [];
          return n;
        },
        status: () =>
          this.userTimers.length
            ? this.userTimers.map((t) => `${t.text ? `“${t.text}”` : t.label}: ${formatDuration(Math.max(0, Math.round((t.endsAt - Date.now()) / 1000)))} left`).join(". ") + "."
            : "There are no timers running.",
      },
    };
  }

  private startTimer(seconds: number, label: string, text?: string): string {
    const id = ++this.logId;
    const fire = () => {
      this.userTimers = this.userTimers.filter((t) => t.id !== id);
      const msg = text ? `Reminder: ${text}` : `${label} is done.`;
      void notifications.add("info", text ? "Reminder" : "Timer done", msg).catch(() => {});
      this.set({ reply: msg, panel: true });
      if (this.prefs.enabled) void this.speak(msg);
    };
    this.userTimers.push({ id, label, text, endsAt: Date.now() + seconds * 1000, handle: window.setTimeout(fire, seconds * 1000) });
    return text ? `Okay, I'll remind you in ${formatDuration(seconds)}.` : `Timer set for ${formatDuration(seconds)}.`;
  }

  private async voiceSet(what: string, value?: string): Promise<string> {
    const save = async <K extends keyof VoicePrefs>(k: K, v: VoicePrefs[K]) => {
      this.prefs = { ...this.prefs, [k]: v };
      await api.settingsSet(PREF_KEYS[k], encodePref(v));
      window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
    };
    // "Use a female voice" picks a Kokoro voice as the main voice (also when a speech-server voice was on).
    const sid = async (n: number, name: string) => {
      await save("naturalSid", n);
      if (this.prefs.speaking === "server") await save("speaking", "natural");
      return this.env.naturalVoice ? `Okay, this is ${name}.` : `Okay. ${name} plays once the natural voice is set up.`;
    };
    switch (what) {
      case "faster": await save("naturalSpeed", Math.min(2, Math.round((this.prefs.naturalSpeed + 0.15) * 100) / 100)); return "Okay, faster.";
      case "slower": await save("naturalSpeed", Math.max(0.5, Math.round((this.prefs.naturalSpeed - 0.15) * 100) / 100)); return "Okay, slower.";
      case "voice_female": return sid(3, "Heart");
      case "voice_male": return sid(16, "Michael");
      case "voice_british_female": return sid(21, "Emma");
      case "voice_british_male": return sid(26, "George");
      case "wake_phrase": {
        const p = (value ?? "").trim().slice(0, 40);
        if (!p) return "What should the wake phrase be?";
        await save("wakePhrase", p);
        return `Okay. Say “${p}” to wake me.`;
      }
      case "off": await save("enabled", false); return "Voice control is off. Turn it on again in Settings.";
      default: return "I can't change that.";
    }
  }

  // ---------- the voice library ----------

  /** Kokoro speaker id for quick replies and fallbacks (the main voice's fast twin when it has one). */
  private quickSid(): number {
    return quickSid(this.prefs, this.env.kokoroVoices ?? []);
  }

  private quickName(): string {
    return quickVoiceName(this.quickSid(), this.env.kokoroVoices ?? []);
  }

  private async voiceLibrary(op: string, query?: string): Promise<RunResult> {
    if (op === "open") {
      sessionStorage.setItem(VOICE_LIBRARY_OPEN_KEY, "1");
      window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "settings" }));
      window.setTimeout(() => window.dispatchEvent(new Event(VOICE_LIBRARY_OPEN)), 400);
      return { say: "Here's the voice library." };
    }
    const lib = await loadVoiceLibrary(this.prefs.serverUrl);
    const list = sortVoices(lib.voices, "name", []);
    const curKey = currentVoiceKey(this.prefs, lib.kokoroIds);
    const pick = (q?: string) => (q ? findVoice(list, q) : (list.find((v) => v.key === curKey) ?? null));
    const missing = (q?: string) => ({ say: q ? `I couldn't find a voice called “${q}”. Say “list voices” to hear them.` : "I don't know which voice is on right now." });
    switch (op) {
      case "list": {
        const { favorites } = await loadLists();
        const ready = list.filter((v) => v.available);
        const shown = [...ready.filter((v) => favorites.includes(v.key)), ...ready.filter((v) => !favorites.includes(v.key))].slice(0, 8);
        if (!ready.length) return { say: `${list.length} voices, but none can speak right now. Open the voice library to see why.` };
        return { say: `${list.length} voices, ${ready.length} ready now: ${shown.map((v) => v.name).join(", ")}${ready.length > shown.length ? ", and more" : ""}. Say “switch to the” and a name.` };
      }
      case "use": {
        const v = pick(query);
        return v ? { say: await this.switchVoice(v) } : missing(query);
      }
      case "next":
      case "previous": {
        const v = stepVoice(list, curKey, op === "next" ? 1 : -1);
        return v ? { say: await this.switchVoice(v) } : { say: "No other voice can speak right now." };
      }
      case "preview": {
        const v = pick(query);
        if (!v) return missing(query);
        try {
          await playPreview(v, this.prefs.naturalSpeed);
        } catch (e) {
          return { say: `I couldn't play ${v.name}: ${errorText(e)}` };
        }
        return { say: `Preview: ${v.name}.`, quiet: true };
      }
      case "favorite":
      case "unfavorite": {
        const v = pick(query);
        if (!v) return missing(query);
        await setFavorite(v.key, op === "favorite");
        return { say: op === "favorite" ? `${v.name} is a favorite now.` : `${v.name} isn't a favorite any more.` };
      }
      default:
        return { say: "I can't do that with the voice library." };
    }
  }

  private async switchVoice(v: LibraryVoice): Promise<string> {
    const patch = await makeMainVoice(v);
    this.prefs = { ...this.prefs, ...patch };
    let say = `Okay, this is ${v.name}.`;
    if (isSlowEngine(v.engine)) {
      if (!v.available) say += ` ${ENGINE_LABEL[v.engine]} isn't running, so ${this.quickName()} speaks until it starts.`;
      else if (this.prefs.fastQuick) say += ` Quick replies stay on the fast voice; answers are read with ${v.name}.`;
    }
    return say;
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

  private async execute(steps: Step[], aiSay: string, confirmed: boolean, finish = true) {
    if (!this.host) return;
    const token = this.token;
    this.set({ phase: "working", status: "Working…" });
    const sends = steps.some((s) => s.action === "send_message" || s.action === "regenerate" || (s.action === "new_chat" && s.args.text));
    const before = sends ? await chatStatus() : null;
    const said: string[] = [];
    const shown: string[] = [];
    let follow = false;
    let speakAnyway = false;
    const log: LogEntry[] = [];
    for (const st of steps) {
      const r: RunResult = await runStep(st, this.ctx(confirmed));
      if (token !== this.token) return;
      if (r.say) shown.push(r.say);
      if (r.say && !r.quiet) said.push(r.say);
      follow ||= !!r.follow;
      speakAnyway ||= ALWAYS_SPOKEN.has(st.action);
      if (actionDef(st.action)?.pc || r.undo) log.push({ id: ++this.logId, text: `${describeStep(st)} — ${r.say || "done"}`, undo: r.undo });
    }
    this.timings.mark("done");
    this.memory = remember(this.memory, steps);
    const times = formatTimes(this.timings.summary());
    if (times) console.debug(`[voice] ${times}`);
    this.set({ reply: shown.join(" ") || aiSay, times, log: [...log.reverse(), ...this.ui.log].slice(0, 8) });
    // Act first, talk second: the reply plays while Omnex already listens for the next command.
    const reply = said.length ? said.join(" ") : aiSay;
    if (reply && (this.prefs.replies !== "silent" || speakAnyway)) this.say(reply);
    if (follow && this.engines.speaking !== "off" && token === this.token) void this.followAnswer(before?.lastId ?? null, token);
    if (finish) void this.idle(true);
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
    this.speakToken++;
    window.speechSynthesis?.cancel();
    this.audio?.pause();
    this.audio = null;
    this.speakingShort = false;
    const end = this.speakEnd;
    this.speakEnd = null;
    end?.();
  }

  /** A short reply, not waited for: barge-in allowed. */
  private say(text: string) {
    void this.speak(text, false);
  }

  /** Says text with the chosen voice. Markdown and code are left out; resolves when done or stopped.
   *  `long` (answers, pages) blocks listening (so a page read aloud is never taken as a command). */
  async speak(text: string, long = false): Promise<void> {
    let t = speakableText(text, long ? 4000 : 600);
    if (!t || this.engines.speaking === "off" || !this.prefs.enabled) return;
    // A slow main voice (Orpheus, Chatterbox) reads answers; quick replies stay on Kokoro when that's on.
    const mode = replyEngine({ speaking: this.engines.speaking, long, fastQuick: this.prefs.fastQuick, naturalReady: !!this.env.naturalVoice });
    if (this.pendingNotice) {
      t = `${this.pendingNotice} ${t}`;
      this.pendingNotice = null;
    }
    this.stopSpeaking();
    const my = this.speakToken;
    this.speakingShort = !long;
    const prevPhase = this.ui.phase;
    if (long) this.set({ phase: "speaking", status: "Speaking (Esc or the hotkey stops)" });
    this.lastSpoken = { text: t, until: Number.POSITIVE_INFINITY };
    try {
      if (mode === "cloud") {
        try {
          const url = await invoke<string>("voice_speak", { text: t, service: this.engines.cloudVoice });
          if (my === this.speakToken) await this.play(url, my);
          return;
        } catch (e) {
          this.set({ error: `Cloud voice failed, using this computer's voice: ${errorText(e)}` });
        }
      }
      if (mode === "server") {
        try {
          await this.speakServer(t, my);
          this.fallback = { told: false };
          return;
        } catch (e) {
          this.set({ error: `The speech server failed, using another voice: ${errorText(e)}` });
          // Said once: e.g. the clone server behind the British Assistant isn't running.
          if (!this.fallback.told) {
            this.fallback = { told: true };
            t = `${mainVoiceLabel(this.prefs)} isn't answering, so ${this.env.naturalVoice ? this.quickName() : "this computer's voice"} speaks for now. ${t}`;
          }
        }
      }
      if (mode === "natural" || mode === "server") {
        try {
          await this.speakNatural(t, my);
          return;
        } catch (e) {
          if (mode === "natural") this.set({ error: `The natural voice failed, using this computer's voice: ${errorText(e)}` });
        }
      }
      if (my === this.speakToken) await this.sayLocal(t, my);
    } finally {
      if (my === this.speakToken) this.speakingShort = false;
      this.lastSpoken = { text: t, until: performance.now() + 2500 };
      // Keep the microphone from hearing the end of our own voice.
      if (long) this.guardUntil = performance.now() + 300;
      if (long && this.ui.phase === "speaking") this.set({ phase: prevPhase === "speaking" ? "working" : prevPhase, status: "" });
      if (long && this.ui.phase === "working" && this.pending === null && this.slot === null) void this.idle(true);
    }
  }

  /** The main voice's servers in order: the gated clone API (streamed), then the older clone on 8091. */
  private async speakServer(text: string, my: number) {
    const chain = serverChain(this.prefs);
    let last: unknown = new Error("No speech server answered.");
    for (const [i, s] of chain.entries()) {
      // The main server is known to be down: go straight to its fallback.
      if (i === 0 && chain.length > 1 && this.env.mainServerUp === false) continue;
      if (my !== this.speakToken) return;
      try {
        if (s.stream) await this.speakStream(text, my, s.url, s.voice);
        else await this.speakPipelined(text, my, `server:${s.url}:${s.voice}`, (x) => invoke<string>("voice_speak_server", { url: s.url, voice: s.voice, text: x, speed: this.prefs.naturalSpeed }));
        return;
      } catch (e) {
        last = e;
      }
    }
    throw last;
  }

  /** Plays a streamed reply as it arrives. Fails only if no audio played at all (then the next voice tries). */
  private speakStream(text: string, my: number, url: string, voice: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const ctx = new AudioContext();
      let ws: WavStream | null = null;
      let at = 0;
      let started = false;
      let pending = 0;
      let finished = false;
      let settled = false;
      const end = (err?: unknown) => {
        if (settled) return;
        settled = true;
        if (this.speakEnd === stop) this.speakEnd = null;
        void ctx.close().catch(() => {});
        if (err) reject(err);
        else resolve();
      };
      const stop = () => end();
      this.speakEnd = stop;
      const play = (samples: Float32Array) => {
        if (!ws || !samples.length || settled) return;
        const buf = ctx.createBuffer(1, samples.length, ws.sampleRate);
        buf.getChannelData(0).set(samples);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        const startAt = Math.max(ctx.currentTime + 0.03, at);
        src.start(startAt);
        at = startAt + buf.duration;
        pending++;
        started = true;
        src.onended = () => {
          pending--;
          if (finished && pending === 0) end();
        };
      };
      const ch = new Channel<{ kind: "start"; mime: string; gate?: string | null; attempts?: string | null } | { kind: "chunk"; b64: string }>();
      ch.onmessage = (ev) => {
        if (my !== this.speakToken || settled) return;
        if (ev.kind === "start") {
          ws = new WavStream({ rawPcm: /pcm|l16/i.test(ev.mime), sampleRate: 24000 });
          if (ev.gate) console.debug(`[voice] gate ${ev.gate}, attempts ${ev.attempts ?? "?"}`);
          return;
        }
        if (ws) play(ws.push(Uint8Array.from(atob(ev.b64), (c) => c.charCodeAt(0))));
      };
      invoke("voice_speak_stream", { url, voice, text, speed: this.prefs.naturalSpeed, onEvent: ch })
        .then(async () => {
          finished = true;
          const w = ws as WavStream | null;
          if (w?.state === "whole") {
            // Not WAV or PCM (MP3…): play it whole.
            const bytes = w.whole();
            let bin = "";
            for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
            void ctx.close().catch(() => {});
            settled = true;
            await this.play(`data:audio/mpeg;base64,${btoa(bin)}`, my);
            return resolve();
          }
          if (!started) end(new Error("The speech server sent no audio."));
          else if (pending === 0) end();
        })
        .catch((e) => {
          finished = true;
          if (!started) end(e);
          else if (pending === 0) end();
        });
    });
  }

  /** Sentence by sentence: the first plays while the next is being made. Short common replies are cached. */
  private speakNatural(text: string, my: number) {
    const sid = this.quickSid();
    return this.speakPipelined(text, my, `kokoro:${sid}:${this.prefs.naturalSpeed}`, (s) => invoke<string>("voice_tts_local", { text: s, sid, speed: this.prefs.naturalSpeed }));
  }

  private async speakPipelined(text: string, my: number, voiceKey: string, synth: (s: string) => Promise<string>) {
    const parts = splitSentences(text);
    const make = (s: string): Promise<string> => {
      const key = `${voiceKey}|${s}`;
      const hit = this.voiceCache.get(key);
      if (hit) return Promise.resolve(hit);
      return synth(s).then((url) => {
        if (s.length <= 40) {
          if (this.voiceCache.size > 60) this.voiceCache.delete(this.voiceCache.keys().next().value as string);
          this.voiceCache.set(key, url);
        }
        return url;
      });
    };
    let next = parts.length ? make(parts[0]) : null;
    for (let i = 0; i < parts.length && next; i++) {
      const url = await next;
      next = i + 1 < parts.length ? make(parts[i + 1]) : null;
      if (my !== this.speakToken) return;
      await this.play(url, my);
    }
  }

  /** Makes the common short replies once in the background, so they play at once later. */
  private async warmVoice() {
    this.warmed = true;
    for (const s of WARM) {
      const sid = this.quickSid();
      const key = `kokoro:${sid}:${this.prefs.naturalSpeed}|${s}`;
      if (this.voiceCache.has(key)) continue;
      try {
        this.voiceCache.set(key, await invoke<string>("voice_tts_local", { text: s, sid, speed: this.prefs.naturalSpeed }));
      } catch {
        return;
      }
    }
  }

  private play(url: string, my: number): Promise<void> {
    return new Promise((res) => {
      if (my !== this.speakToken) return res();
      const a = new Audio(url);
      this.audio = a;
      this.speakEnd = res;
      a.onended = a.onerror = () => { if (this.speakEnd === res) this.speakEnd = null; res(); };
      void a.play().catch(() => res());
    });
  }

  private sayLocal(t: string, my: number): Promise<void> {
    return new Promise((res) => {
      if (!window.speechSynthesis || my !== this.speakToken) return res();
      const u = new SpeechSynthesisUtterance(t);
      this.speakEnd = res;
      u.onend = u.onerror = () => { if (this.speakEnd === res) this.speakEnd = null; res(); };
      window.speechSynthesis.speak(u);
    });
  }
}

/** Markdown and code out, so the voice reads sentences, not symbols. */
export function speakableText(md: string, max: number): string {
  return md
    .replace(/```[\s\S]*?```/g, " (code is on screen) ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#+\s*/gm, "")
    .replace(/[*_>|#~]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}
