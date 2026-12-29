// Voice control: what the controller shows and needs (types only, moved out of controller.ts, which is at its size cap).
import type { Step } from "./commands";
import type { RunCtx } from "./registry";
import type { Macro } from "./smart";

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
  muted: boolean; // the owner muted the mic: it stays closed until they unmute (v3/mute.ts)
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
