// Voice control: the low-level voices, moved out of controller.ts (Voice control 3) so the controller keeps to
// deciding and listening. The gated clone API (streamed), the older clone servers, Kokoro sentence by sentence
// with a cache of short replies, and the system voice. Each call checks `token`: stop() cuts everything off.
import { Channel, invoke } from "@tauri-apps/api/core";
import { splitSentences, wantsQuickVoice } from "../text";
import { serverChain } from "../library";
import { WavStream } from "../wavStream";
import { PreRender, speechChunks, checkedChunks, speakPlan } from "./prerender";
import { routeOutput } from "./devices";
import { firstAudio } from "./turnLog";
import { meterFeed, meterPulse, meterStart, meterStop } from "./speechMeter";
import type { EngineEnv, VoicePrefs } from "../engines";

export const WARM = ["Done.", "One moment.", "Are you sure?", "Yes or no?", "Cancelled.", "Cancelled. Nothing was done.", "Opened Notes.", "Opened Settings.", "Noted.", "Asking.", "Sorry, say that again?", "Still thinking…", "I don't have that command.", "Did you mean",
  // Conversation (2026-12-27): the commonest small-talk replies, instant on the quick voice.
  "You're welcome.", "You're welcome, sir.", "My pleasure, sir.", "One moment, sir.", "Good night, sir.", "At your service, sir.", "All systems nominal, sir.", "You're welcome!", "Anytime!",
  // 2026-12-28: the short lines the main voice failed most often ("Okay.", "Opened.") now go to the quick voice.
  "Okay.", "Opened.", "Got it.", "Sure.",
  // Fast Brain step 1: said within a second while a harder answer is on its way.
  "Let me check.", "Let me think about that.", "Here's what's new."];

/** Replies up to this many characters are made whole (checked, retried, cached); longer ones stream. Was 200:
 *  live 2026-12-26 a 150-character PC-status reply waited for two whole takes (the first failed the gate's
 *  "odd pauses") before any sound, a long gap after the text. Streaming starts in about half a second and still
 *  checks the opening; short phrases ("Done.", "Good night.") stay whole and usually come from the cache. */
export const SHORT_REPLY = 60;

export interface SpeakerCfg { prefs: VoicePrefs; env: EngineEnv; quickSid: number }

/** Reply volume, 0..1 (Argus's whisper mode makes it softer; 1 = normal). */
let replyVolume = 1;
export const setReplyVolume = (v: number) => void (replyVolume = Math.max(0.05, Math.min(1, v)));

/** How a line is cut into requests: server voices join short sentences (fewer, costlier requests); Kokoro goes
 *  sentence by sentence (fast, so the first plays sooner). */
const partsFor = (voiceKey: string, text: string) => (voiceKey.startsWith("server:") ? speechChunks(text) : splitSentences(text));

export class SpeakerCore {
  token = 0;
  private end: (() => void) | null = null;
  private audio: HTMLAudioElement | null = null;
  private cache = new Map<string, string>();
  /** Quick-voice stand-ins for main-voice lines: played, never cached under the main voice (it may pass next time). */
  private standIns = new Set<string>();
  /** Lines made ahead (lessons): they play whole, at a normal pace, instead of streaming. */
  private pre = new PreRender();
  warmed = false;
  private cfg: () => SpeakerCfg;
  constructor(cfg: () => SpeakerCfg) {
    this.cfg = cfg;
  }

  /** Cuts off whatever is playing; the promise of the cut-off speech resolves. */
  stop() {
    this.token++;
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
    this.audio?.pause();
    this.audio = null;
    meterStop();
    const end = this.end;
    this.end = null;
    end?.();
  }

  /** The main voice's servers in order: the gated clone API (streamed), then the older clone on 8091. */
  /** Short replies go whole-file, sentence by sentence (the voice lab's reply cache answers known sentences at once,
   *  and streams still glitch after the opening); long reads stream. `tone`: calm, excited, apologetic, neutral or auto. */
  async server(text: string, my: number, tone?: string) {
    const { prefs, env } = this.cfg();
    const chain = serverChain(prefs);
    let last: unknown = new Error("No speech server answered.");
    for (const [i, s] of chain.entries()) {
      // The main server is known to be down: go straight to its fallback.
      if (i === 0 && chain.length > 1 && env.mainServerUp === false) continue;
      if (my !== this.token) return;
      try {
        const key = `server:${s.url}:${s.voice}:${tone ?? ""}`;
        const plan = speakPlan({ prepared: this.preparedAll(text, key), checked: !!env.naturalVoice, stream: s.stream, long: text.length > SHORT_REPLY });
        if (plan === "stream") await this.stream(text, my, s.url, s.voice, tone);
        else await this.pipelined(text, my, key, this.serverSynth(s, tone), plan === "checked" ? checkedChunks : undefined);
        return;
      } catch (e) {
        last = e;
      }
    }
    throw last;
  }

  /** One line in a server voice. With the quick voice ready, the server is asked to check the line (voice.rs):
   *  a short line its reply cache doesn't have, or a take that failed its check (cut off, babble at the end),
   *  is said with Kokoro instead, for that line only. */
  private serverSynth(s: { url: string; voice: string }, tone?: string): (x: string) => Promise<string> {
    const { prefs, env, quickSid } = this.cfg();
    const checked = !!env.naturalVoice;
    return (x) =>
      invoke<string>("voice_speak_server", { url: s.url, voice: s.voice, text: x, speed: prefs.naturalSpeed, tone: tone ?? null, checked }).catch(async (e) => {
        if (!checked || !wantsQuickVoice(e)) throw e;
        console.debug(`[voice] quick voice for "${x.slice(0, 40)}": ${String((e as Error)?.message ?? e).slice(0, 160)}`);
        // The warm list ("Okay.", "Opened.") is already made in the quick voice: instant.
        const url = this.cache.get(`kokoro:${quickSid}:${prefs.naturalSpeed}|${x}`) ?? (await invoke<string>("voice_tts_local", { text: x, sid: quickSid, speed: prefs.naturalSpeed }));
        if (this.standIns.size > 16) this.standIns.clear();
        this.standIns.add(url);
        return url;
      });
  }

  /** Plays a streamed reply as it arrives. Fails only if no audio played at all (then the next voice tries). */
  private stream(text: string, my: number, url: string, voice: string, tone?: string): Promise<void> {
    const speed = this.cfg().prefs.naturalSpeed;
    return new Promise((resolve, reject) => {
      const ctx = new AudioContext();
      void routeOutput(ctx);
      let ws: WavStream | null = null;
      let at = 0;
      let started = false;
      let t0 = 0;
      let pending = 0;
      let finished = false;
      let settled = false;
      const end = (err?: unknown) => {
        if (settled) return;
        settled = true;
        meterStop();
        if (this.end === stop) this.end = null;
        void ctx.close().catch(() => {});
        if (err) reject(err);
        else resolve();
      };
      const stop = () => end();
      this.end = stop;
      const play = (samples: Float32Array) => {
        if (!ws || !samples.length || settled) return;
        const buf = ctx.createBuffer(1, samples.length, ws.sampleRate);
        buf.getChannelData(0).set(samples);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        if (replyVolume < 1) {
          const g = ctx.createGain();
          g.gain.value = replyVolume;
          src.connect(g).connect(ctx.destination);
        } else src.connect(ctx.destination);
        const startAt = Math.max(ctx.currentTime + 0.03, at);
        src.start(startAt);
        at = startAt + buf.duration;
        pending++;
        if (!started) (firstAudio(), meterStart(), (t0 = startAt));
        started = true;
        // The hologram's visualizer: the chunk's loudness and bands, in time with where it plays.
        meterFeed(samples, ws.sampleRate, startAt - t0);
        src.onended = () => {
          pending--;
          if (finished && pending === 0) end();
        };
      };
      const ch = new Channel<{ kind: "start"; mime: string; gate?: string | null; attempts?: string | null } | { kind: "chunk"; b64: string }>();
      ch.onmessage = (ev) => {
        if (my !== this.token || settled) return;
        if (ev.kind === "start") {
          ws = new WavStream({ rawPcm: /pcm|l16/i.test(ev.mime), sampleRate: 24000 });
          if (ev.gate) console.debug(`[voice] gate ${ev.gate}, attempts ${ev.attempts ?? "?"}`);
          return;
        }
        if (ws) play(ws.push(Uint8Array.from(atob(ev.b64), (c) => c.charCodeAt(0))));
      };
      invoke("voice_speak_stream", { url, voice, text, speed, onEvent: ch, tone: tone ?? null })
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

  /** Sentence by sentence with Kokoro: the first plays while the next is being made. */
  natural(text: string, my: number) {
    const { prefs, quickSid } = this.cfg();
    // The whole reply goes with its first sentence, so the voice learns all its new words at once (voice_tts.rs).
    let ahead: string | null = text;
    return this.pipelined(text, my, `kokoro:${quickSid}:${prefs.naturalSpeed}`, (s) => {
      const a = ahead;
      ahead = null;
      return invoke<string>("voice_tts_local", { text: s, sid: quickSid, speed: prefs.naturalSpeed, ahead: a });
    });
  }

  private async pipelined(text: string, my: number, voiceKey: string, synth: (s: string) => Promise<string>, chunk?: (t: string) => string[]) {
    const parts = chunk ? chunk(text) : partsFor(voiceKey, text);
    const make = (s: string): Promise<string> => {
      const key = `${voiceKey}|${s}`;
      const hit = this.cache.get(key);
      if (hit) return Promise.resolve(hit);
      // Made ahead (a lesson line): wait for it; if it failed, make it now.
      const ahead = this.pre.get(key);
      if (ahead) return ahead.then((url) => url ?? synth(s));
      return synth(s).then((url) => {
        if (!this.standIns.delete(url) && s.length <= 40) {
          if (this.cache.size > 60) this.cache.delete(this.cache.keys().next().value as string);
          this.cache.set(key, url);
        }
        return url;
      });
    };
    let next = parts.length ? make(parts[0]) : null;
    for (let i = 0; i < parts.length && next; i++) {
      const url = await next;
      next = i + 1 < parts.length ? make(parts[i + 1]) : null;
      if (my !== this.token) return;
      await this.play(url, my);
    }
  }

  /** Makes a line ahead (lessons) with the voice `mode` speaks it in ("server" or "natural"; others need nothing),
   *  one line at a time after the ones already queued. True when every sentence is ready to play whole. */
  prepare(text: string, mode: string, tone?: string): Promise<boolean> {
    const { prefs, env, quickSid } = this.cfg();
    let voiceKey: string;
    let synth: (s: string) => Promise<string>;
    if (mode === "server") {
      const chain = serverChain(prefs);
      const s = chain.length > 1 && env.mainServerUp === false ? chain[1] : chain[0];
      if (!s) return Promise.resolve(false);
      voiceKey = `server:${s.url}:${s.voice}:${tone ?? ""}`;
      synth = this.serverSynth(s, tone);
    } else if (mode === "natural") {
      voiceKey = `kokoro:${quickSid}:${prefs.naturalSpeed}`;
      synth = (x) => invoke<string>("voice_tts_local", { text: x, sid: quickSid, speed: prefs.naturalSpeed });
    } else return Promise.resolve(true);
    return Promise.all(partsFor(voiceKey, text).map((x) => this.pre.add(`${voiceKey}|${x}`, () => synth(x)))).then((urls) => urls.every(Boolean));
  }

  /** True when every sentence of `text` was queued ahead for the main server voice (ready or still being made). */
  preparedMain(text: string, tone?: string): boolean {
    const { prefs, env } = this.cfg();
    const chain = serverChain(prefs);
    const s = chain.length > 1 && env.mainServerUp === false ? chain[1] : chain[0];
    return !!s && this.preparedAll(text, `server:${s.url}:${s.voice}:${tone ?? ""}`);
  }

  /** Forgets the lines made ahead (a lesson ended). */
  clearPrepared() {
    this.pre.clear();
  }

  private preparedAll(text: string, voiceKey: string): boolean {
    const parts = partsFor(voiceKey, text);
    return parts.length > 0 && parts.every((x) => this.pre.has(`${voiceKey}|${x}`));
  }

  /** Makes the common short replies once in the background, so they play at once later (instant replies). */
  async warm() {
    this.warmed = true;
    let ahead: string | null = WARM.join(" ");
    for (const s of WARM) {
      const { prefs, quickSid } = this.cfg();
      const key = `kokoro:${quickSid}:${prefs.naturalSpeed}|${s}`;
      if (this.cache.has(key)) continue;
      try {
        const a = ahead;
        ahead = null;
        this.cache.set(key, await invoke<string>("voice_tts_local", { text: s, sid: quickSid, speed: prefs.naturalSpeed, ahead: a }));
      } catch {
        return;
      }
    }
  }

  play(url: string, my: number): Promise<void> {
    return new Promise((res) => {
      if (my !== this.token) return res();
      const a = new Audio(url);
      a.volume = replyVolume;
      this.audio = a;
      this.end = res;
      a.onended = a.onerror = () => {
        meterStop();
        if (this.end === res) this.end = null;
        res();
      };
      void routeOutput(a).then(() => a.play()).then(() => (firstAudio(), meterStart(url))).catch(() => res());
    });
  }

  local(t: string, my: number): Promise<void> {
    return new Promise((res) => {
      if (typeof window === "undefined" || !window.speechSynthesis || my !== this.token) return res();
      const u = new SpeechSynthesisUtterance(t);
      u.volume = replyVolume;
      this.end = res;
      u.onstart = () => meterStart();
      u.onboundary = meterPulse;
      u.onend = u.onerror = () => {
        meterStop();
        if (this.end === res) this.end = null;
        res();
      };
      window.speechSynthesis.speak(u);
    });
  }
}
