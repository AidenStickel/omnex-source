// The welcome-home routine at run time (main window, lazy: talkOps.ts loads it on "wake up, daddy's home").
// The order and timings are welcomePlan.ts runWelcome(); this file gives it the real pieces: Argus's voice (the line
// is spoken and waited for, then the song), the song player (song.ts) with ducking while Argus listens or speaks,
// the celebration on his rings (a companion order, holo/celebrate.ts), the SignalRGB cyan sweep
// (control/welcomeSweep.ts) and the away briefing ("I'm back"'s "While you were away" plus lines held while away).
// It never changes the wallpaper: the owner's own wallpaper watcher sets Argus's wallpaper while Omnex runs.
import { emit } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { api } from "../../api";
import type { VoiceController } from "../../voice/controller";
import { TELL_EVENT } from "../../companion/events";
import { isSpeaking } from "../../voice/v3/speechMeter";
import { decodeControl } from "../control/settings.ts";
import { showPanel } from "./panels";
import { heldLines } from "./say";
import { playSong, setSongVolume, songPlaying, songVolume, stopSong } from "./song";
import { talk } from "./state";
import { speakText } from "./talkAnswer";
import { welcomeLine } from "./welcome";
import { awayBriefing, duckNow, easeGain, parseVolume, runWelcome, songGain, SONG_KEY, VOLUME_KEY } from "./welcomePlan";

let run = 0;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const ctlOf = async () => (await import("../../../components/VoiceControl")).voiceController() as VoiceController;
const bubble = (text: string) => void emit(TELL_EVENT, { op: "say", arg: text }).catch(() => {});

/** Keeps the song at the set volume, ducked while Argus listens or speaks, times the fade. */
class Mixer {
  fade = 1;
  ducked = false;
  private last = performance.now();
  private timer: ReturnType<typeof setInterval>;
  private un: () => void;
  private vol: number;
  constructor(ctl: VoiceController, vol: number) {
    this.vol = vol;
    const check = () => void (this.ducked = duckNow(ctl.ui, isSpeaking()));
    check();
    this.un = ctl.subscribe(check);
    this.timer = setInterval(() => {
      check();
      const now = performance.now();
      const dt = now - this.last;
      this.last = now;
      if (songPlaying()) setSongVolume(easeGain(songVolume(), this.target(), dt));
    }, 50);
  }
  target = () => songGain(this.vol, this.ducked, this.fade);
  stop() {
    clearInterval(this.timer);
    this.un();
  }
}

/** "Stop the song": stops it and the rest of the routine. False when nothing was playing. */
export function stopWelcome(): boolean {
  run++;
  return stopSong();
}

/** Starts the routine (not waited for) and returns the welcome line for the reply bubble. */
export async function startWelcome(): Promise<string> {
  const my = ++run;
  const raw: Record<string, string> = await api.settingsAll().catch(() => ({}));
  const line = welcomeLine(talk.s.address, talk.s.callName);
  const ctl = await ctlOf();
  const mix = new Mixer(ctl, parseVolume(raw[VOLUME_KEY]));
  const ctrl = decodeControl(raw);
  void runWelcome(
    {
      say: async (t) => void (await speakText(t, ctl).catch(() => "")),
      play: (path) => playSong(path, mix.target()),
      playing: songPlaying,
      setFade: (f) => void (mix.fade = f),
      stop: () => void stopSong(),
      celebrate: () => void emit(TELL_EVENT, { op: "celebrate", arg: "" }).catch(() => {}),
      lights: async () => (await import("../control/welcomeSweep.ts")).cyanSweep({ invoke: (cmd, args) => invoke(cmd, args), rgbOn: ctrl.rgbOn, port: ctrl.rgbPort, sleep }),
      brief: async () => {
        const away = await import("../../companion/ops1bMore").then((m) => m.whileAwayNow()).catch(() => "");
        const text = awayBriefing(away, heldLines());
        bubble(text);
        if (talk.s.panels) showPanel({ id: "welcome-away", title: "While you were away", lines: [text], ttlMs: 25000 });
        await speakText(text, ctl).catch(() => "");
      },
      sleep,
      now: () => performance.now(),
      cancelled: () => my !== run,
      log: (step, at) => step.startsWith("song:") && step !== "song: no song" && console.warn(`[argus] welcome ${step} (${Math.round(at)} ms)`),
    },
    line,
    raw[SONG_KEY] ?? "",
  ).finally(() => mix.stop());
  return line;
}
