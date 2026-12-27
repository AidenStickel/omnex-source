// Argus Talk's live state in the main window (no browser calls, so ops and tests can read it): the settings, whether
// Argus is the companion, the style speaking now, what's in front, whispering, the voiceprint and the gate's memory.
import type { AppKind } from "../../companion/appKinds.ts";
import { GateLog } from "./gate.ts";
import type { Style } from "./personality.ts";
import { TALK_DEFAULTS, type TalkSettings } from "./settings.ts";

export const talk = {
  s: { ...TALK_DEFAULTS } as TalkSettings,
  /** Argus is the companion and it is on. */
  argus: false,
  style: "butler" as Style,
  front: "" as AppKind | "",
  fullscreen: false,
  /** Seconds since the last keyboard or mouse input. */
  idle: 0,
  userName: "",
  replyLen: "normal",
  /** The last utterance was whispered. */
  whisperNow: false,
  /** "Whisper mode on": forced until this time (ms). */
  whisperUntil: 0,
  print: null as number[] | null,
  /** Ollama's models (refreshed now and then). */
  models: [] as string[],
  /** "device.argus.briefDone". */
  briefDone: "",
};

export const gateLog = new GateLog();

/** Whisper mode applies now: the owner whispered, said "whisper mode", or it's inside the quiet hours. */
export const whispering = (quietHours: boolean, now = Date.now()) => talk.s.whisper && (talk.whisperNow || talk.whisperUntil > now || quietHours);
