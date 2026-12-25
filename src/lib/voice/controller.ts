// Voice control: the running part. Owns the microphone, decides when someone is talking, checks for the
// wake phrase (on this computer only), hears commands with the chosen engine, understands them (built-in
// commands first, then the chosen AI), asks before risky actions, runs them and answers.
// VoiceControl.tsx shows its state; nothing here is React, so the audio callbacks never see stale state.
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../api";
import { firstLocalModel } from "../providers";
import { encodeWav, toBase64 } from "../speech";
import { downsample, rms, Vad } from "./audio";
import { buildUnderstandSystem, buildUnderstandUser, describeStep, matchCommand, needsConfirm, parseAiActions, type Step } from "./commands";
import { chooseEngines, DEFAULT_PREFS, LOCAL_HEARING_HELP, type EngineEnv, type Engines, type VoicePrefs } from "./engines";
import { chatStatus, previewPress, runStep, visibleLabels, type RunCtx } from "./registry";
import { cleanTranscript, confirmReply, matchWake, normalize } from "./text";

export type Phase = "off" | "asleep" | "wake" | "command" | "working" | "confirm" | "speaking";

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
}

/** What the page gives the controller each render. */
export type HostCtx = Pick<RunCtx, "page" | "settings" | "setSetting">;

const WAKE_TIMING = { endSilenceMs: 600, minSpeechMs: 250, maxSpeechMs: 6000 };
const COMMAND_TIMING = { endSilenceMs: 1000, minSpeechMs: 250, maxSpeechMs: 15000 };
const CONFIRM_TIMING = { endSilenceMs: 700, minSpeechMs: 200, maxSpeechMs: 5000 };
const PREROLL_MS = 400;
const NO_SPEECH_MS = 8000;
const CONFIRM_MS = 25000;
const ANSWER_WAIT_MS = 180000;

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

/** The microphone as 16-bit-ready float blocks. */
class Mic {
  stream: MediaStream | null = null;
  ctx: AudioContext | null = null;
  private node: ScriptProcessorNode | null = null;
  rate = 48000;
  frameMs = 85;

  async open(onFrame: (s: Float32Array) => void) {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    const ctx = new AudioContext();
    this.ctx = ctx;
    if (ctx.state === "suspended") await ctx.resume().catch(() => {});
    this.rate = ctx.sampleRate;
    const src = ctx.createMediaStreamSource(this.stream);
    // ScriptProcessor is old but runs in WebView2 and WKWebView without a separate worklet file.
    const node = ctx.createScriptProcessor(4096, 1, 1);
    this.frameMs = (4096 / this.rate) * 1000;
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
    o.stop(ctx.currentTime + 0.09);
  }
}

export class VoiceController {
  ui: VoiceUi = { phase: "off", micOn: false, status: "", heard: "", plan: [], reply: "", error: "", notes: [], level: 0, help: false, panel: false, wakePaused: false };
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
  private pending: { steps: Step[]; say: string } | null = null;
  private timers: Record<string, number> = {};
  private speakEnd: (() => void) | null = null;
  private audio: HTMLAudioElement | null = null;
  private token = 0;
  private guardUntil = 0;
  private sleepAfter = false;
  private lastLevelAt = 0;
  private lastWakeError = 0;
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

  /** New settings or a change on this computer (offline mode, speech server started or stopped). */
  configure(prefs: VoicePrefs, env: EngineEnv) {
    const phrase = this.prefs.wakePhrase;
    this.prefs = prefs;
    this.engines = chooseEngines(prefs, env);
    this.set({ notes: this.engines.notes });
    if (!prefs.enabled) return this.shutdown();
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
    Object.keys(this.timers).forEach((k) => this.timer(k, null));
    this.set({ phase: "off", status: "", panel: false, help: false, plan: [], level: 0, wakePaused: false });
  }

  /** Back to waiting: listening for the wake phrase, or microphone off until the hotkey. */
  async idle() {
    if (!this.prefs.enabled) return this.shutdown();
    this.pending = null;
    this.timer("command", null);
    this.timer("confirm", null);
    if (this.sleepAfter) {
      this.sleepAfter = false;
      this.set({ wakePaused: this.engines.wake });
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

  /** Hides the panel only; the microphone indicator stays while the microphone is on. */
  hidePanel() {
    this.set({ panel: false, help: false });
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
  async listen() {
    if (!this.prefs.enabled) return;
    if (!this.engines.hearing) {
      this.set({ error: LOCAL_HEARING_HELP, panel: true });
      return;
    }
    this.token++;
    this.stopSpeaking();
    this.pending = null;
    if (!(await this.openMic())) return;
    this.vad?.retime(COMMAND_TIMING);
    this.seg = null;
    this.mic?.beep();
    this.guardUntil = performance.now() + 150;
    this.set({ phase: "command", status: "Listening… speak now", heard: "", plan: [], reply: "", error: "", help: false, panel: true });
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
    if (this.ui.phase === "command") return void this.idle();
    if (this.ui.phase === "confirm") return;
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
    if (s?.length) void this.onSegment(concat(s), this.ui.phase);
  }

  private onFrame(samples: Float32Array) {
    const now = performance.now();
    const level = rms(samples);
    if (now - this.lastLevelAt > 120) {
      this.lastLevelAt = now;
      this.set({ level: Math.min(1, level * 12) });
    }
    const phase = this.ui.phase;
    const hearing = phase === "wake" || phase === "command" || phase === "confirm";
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
    } else if (this.seg) this.seg.push(samples);
    if (ev === "end" && this.seg) {
      const s = concat(this.seg);
      this.seg = null;
      void this.onSegment(s, phase);
    } else if (ev === "cancel") this.seg = null;
  }

  private wav(samples: Float32Array, maxSec: number): string {
    const rate = this.mic?.rate ?? 48000;
    const s16 = downsample(samples.length > rate * maxSec ? samples.subarray(0, rate * maxSec) : samples, rate, 16000);
    return toBase64(encodeWav(s16, 16000));
  }

  private async onSegment(samples: Float32Array, phase: Phase) {
    if (phase === "wake") {
      if (this.wakeBusy) return;
      this.wakeBusy = true;
      const token = this.token;
      try {
        // Local only, by design: audio never leaves this computer while waiting for the wake phrase.
        const text = await invoke<string>("voice_wake_check", { wavBase64: this.wav(samples, 6) });
        if (token !== this.token || this.ui.phase !== "wake") return;
        const m = matchWake(text, this.prefs.wakePhrase);
        if (!m.matched) return;
        if (normalize(m.rest).length > 1) {
          this.mic?.beep();
          this.set({ heard: m.rest, plan: [], reply: "", error: "", help: false, panel: true });
          await this.handle(m.rest, false);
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
    if (phase !== "command" && phase !== "confirm") return;
    const token = ++this.token;
    this.timer("confirm", null);
    this.set({ phase: "working", status: "Writing down what you said…" });
    try {
      const wavBase64 = this.wav(samples, 15);
      if (this.prefs.saveAudio) void invoke("voice_save_clip", { wavBase64 }).catch(() => {});
      const text = await invoke<string>("speech_transcribe", { wavBase64, engine: this.engines.hearing });
      if (token !== this.token) return;
      await this.handle(text, phase === "confirm");
    } catch (e) {
      if (token !== this.token) return;
      this.set({ error: errorText(e), panel: true });
      void this.idle();
    }
  }

  /** Typed in the panel instead of spoken (also handy without a microphone). */
  async handleTyped(text: string) {
    this.token++;
    this.stopSpeaking();
    this.set({ heard: text, plan: [], reply: "", error: "", help: false, panel: true });
    await this.handle(text, this.ui.phase === "confirm");
  }

  private async handle(raw: string, confirming: boolean) {
    const token = this.token;
    const text = cleanTranscript(raw);
    if (!text) {
      this.set({ reply: "I didn't catch that." });
      return void (confirming ? this.askConfirm() : this.idle());
    }
    this.set({ heard: text, panel: true });
    if (confirming && this.pending) {
      const r = confirmReply(text);
      if (r === "yes") return void this.confirm();
      if (r === "no") return void this.cancelPending();
      this.set({ reply: "Say “confirm” or “cancel”." });
      return void this.askConfirm(false);
    }
    let steps: Step[] = [];
    let say = "";
    const known = matchCommand(text);
    if (known) steps = [known];
    else if (this.engines.understanding) {
      this.set({ phase: "working", status: "Understanding…" });
      try {
        const u = this.engines.understanding;
        let modelKey = u.model;
        if (modelKey === "auto") {
          const m = await firstLocalModel();
          if (!m) throw new Error("No local AI is running for voice control. Start Ollama or LM Studio, or pick a cloud AI in Settings → General → Voice control.");
          modelKey = `${m.providerId}::${m.model}`;
        }
        const answer = await invoke<string>("voice_understand", { modelKey, engine: u.engine, system: buildUnderstandSystem(), text: buildUnderstandUser(text, { page: this.host?.page ?? "", labels: visibleLabels() }) });
        if (token !== this.token) return;
        const parsed = parseAiActions(answer);
        if (!parsed.ok) throw new Error(`${parsed.error} Try saying it another way.`);
        steps = parsed.steps;
        say = parsed.say;
      } catch (e) {
        if (token !== this.token) return;
        this.set({ error: errorText(e) });
        await this.speak("Sorry, that didn't work.");
        return void this.idle();
      }
    } else {
      this.set({ reply: "I didn't understand that. Say “help” to hear what I can do." });
      await this.speak("I didn't understand that.");
      return void this.idle();
    }
    if (!steps.length) {
      this.set({ reply: say || "I can't do that yet." });
      await this.speak(say || "I can't do that yet.");
      return void this.idle();
    }
    for (const st of steps) {
      if (st.action !== "press") continue;
      const found = previewPress(String(st.args.label));
      if (!found) {
        const msg = `I couldn't find “${st.args.label}” on screen.`;
        this.set({ reply: msg, plan: [] });
        await this.speak(msg);
        return void this.idle();
      }
      st.meta = found;
    }
    this.set({ plan: steps.map(describeStep) });
    if (steps.some(needsConfirm)) {
      this.pending = { steps, say };
      return void this.askConfirm();
    }
    await this.execute(steps, say);
  }

  /** Risky steps wait for a spoken or clicked "confirm". */
  private async askConfirm(sayIt = true) {
    if (!this.pending) return void this.idle();
    const token = this.token;
    this.set({ phase: "speaking", status: "Waiting for your OK" });
    if (sayIt) await this.speak(`This will ${this.ui.plan.join(", then ").replace(/^./, (c) => c.toLowerCase())}. Say confirm or cancel.`);
    if (token !== this.token || !this.pending) return;
    const listening = !!this.engines.hearing && (await this.openMic());
    this.vad?.retime(CONFIRM_TIMING);
    this.seg = null;
    this.guardUntil = performance.now() + 250;
    this.set({ phase: "confirm", status: listening ? "Say “confirm” or “cancel”, or click" : "Click Confirm or Cancel", panel: true });
    this.timer("confirm", CONFIRM_MS, () => {
      if (this.ui.phase === "confirm") void this.cancelPending("No answer, so nothing was done.");
    });
  }

  async confirm() {
    const p = this.pending;
    if (!p) return;
    this.pending = null;
    this.timer("confirm", null);
    this.token++;
    await this.execute(p.steps, p.say);
  }

  async cancelPending(msg = "Cancelled. Nothing was done.") {
    this.pending = null;
    this.timer("confirm", null);
    this.token++;
    this.set({ reply: msg, plan: [] });
    await this.speak(msg);
    void this.idle();
  }

  private ctx(): RunCtx {
    const h = this.host!;
    return {
      ...h,
      speak: (t) => this.speak(t, true),
      stopSpeaking: () => this.stopSpeaking(),
      sleep: () => { this.sleepAfter = true; },
      showHelp: () => this.set({ help: true, panel: true }),
    };
  }

  private async execute(steps: Step[], aiSay: string) {
    if (!this.host) return;
    const token = this.token;
    this.set({ phase: "working", status: "Working…" });
    const sends = steps.some((s) => s.action === "send_message" || (s.action === "new_chat" && s.args.text));
    const before = sends ? await chatStatus() : null;
    const said: string[] = [];
    const shown: string[] = [];
    let follow = false;
    for (const st of steps) {
      const r = await runStep(st, this.ctx());
      if (token !== this.token) return;
      if (r.say) shown.push(r.say);
      if (r.say && !r.quiet) said.push(r.say);
      follow ||= !!r.follow;
    }
    const reply = said.length ? said.join(" ") : aiSay;
    this.set({ reply: shown.join(" ") || aiSay });
    await this.speak(reply);
    if (follow && this.engines.speaking !== "off" && token === this.token) void this.followAnswer(before?.lastId ?? null, token);
    void this.idle();
  }

  /** After a question went to the AI: wait for the answer (still listening for the wake phrase) and read it. */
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
        if (token !== this.token || !(this.ui.phase === "wake" || this.ui.phase === "asleep")) return;
        await this.speak(s.lastText, true);
        return void this.idle();
      }
      // The send never started (blocked, or nothing to send): stop waiting.
      if (!sawBusy && !s.busy && Date.now() - started > 6000) return;
      await later(600);
    }
  }

  // ---------- speaking ----------

  stopSpeaking() {
    window.speechSynthesis?.cancel();
    this.audio?.pause();
    this.audio = null;
    const end = this.speakEnd;
    this.speakEnd = null;
    end?.();
  }

  /** Says text with the chosen voice. Markdown and code are left out; resolves when done or stopped. */
  async speak(text: string, long = false): Promise<void> {
    const t = speakableText(text, long ? 4000 : 600);
    if (!t || this.engines.speaking === "off" || !this.prefs.enabled) return;
    this.stopSpeaking();
    const prev = this.ui.phase;
    const token = this.token;
    this.set({ phase: "speaking", status: "Speaking (Esc or the hotkey stops)" });
    try {
      if (this.engines.speaking === "cloud") {
        try {
          const url = await invoke<string>("voice_speak", { text: t, service: this.engines.cloudVoice });
          if (token !== this.token) return;
          await this.play(url);
          return;
        } catch (e) {
          this.set({ error: `Cloud voice failed, using this computer's voice: ${errorText(e)}` });
        }
      }
      await this.say(t);
    } finally {
      // Keep the microphone from hearing the end of our own voice.
      this.guardUntil = performance.now() + 400;
      if (this.ui.phase === "speaking") this.set({ phase: prev === "speaking" ? "working" : prev, status: "" });
    }
  }

  private play(url: string): Promise<void> {
    return new Promise((res) => {
      const a = new Audio(url);
      this.audio = a;
      this.speakEnd = res;
      a.onended = a.onerror = () => { if (this.speakEnd === res) this.speakEnd = null; res(); };
      void a.play().catch(() => res());
    });
  }

  private say(t: string): Promise<void> {
    return new Promise((res) => {
      if (!window.speechSynthesis) return res();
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
