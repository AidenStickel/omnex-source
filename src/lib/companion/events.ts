// Companion: event names between the main window and the companion window (Tauri events) and in the main window.
import type { VoiceUi } from "../voice/controller";

/** Main → companion: voice state. */
export const VOICE_EVENT = "omnex://companion-voice";
/** Main → companion: gesture cues of a reply. */
export const CUES_EVENT = "omnex://companion-cues";
/** Companion → main: listen, typed text, stop. */
export const CMD_EVENT = "omnex://companion-cmd";
/** Main → companion: a voice command for it ({ op, arg }: come, corner, perch, hide, dance…). */
export const TELL_EVENT = "omnex://companion-tell";
/** Companion → main: its moods, the brain's last reason and whether it sleeps (every few seconds). */
export const STATE_EVENT = "omnex://companion-state";
/** Companion → main: his mood (moods build and fade, mood.ts), on every change and every few seconds. */
export const MOOD_EVENT = "omnex://companion-mood";
export interface MoodPayload { emo: string | null; k: number; why: string; mode: string; at: number }
/** Companion → main: it is showing (true) or hidden (false). */
export const VISIBLE_EVENT = "omnex://companion-visible";
/** Window event in the main window: the companion is showing (detail: boolean). The voice pill hides then. */
export const COMPANION_SHOWING = "omnex:companion-showing";

export interface VoicePayload {
  phase: VoiceUi["phase"];
  /** The mic is muted by the owner (voice/v3/mute.ts), and voice control is on at all: the mic button beside it. */
  muted: boolean;
  voiceOn: boolean;
  level: number;
  heard: string;
  partial: string;
  reply: string;
  error: string;
  speaking: boolean;
  speakLevel: number;
  /** Its voice's 12 frequency bands now, 0..1 (speechMeter.ts speechBands; [] = none, use the level). */
  speakBands: number[];
  /** The tone the line is spoken in (calm, excited, apologetic, neutral; "" = auto). */
  speakTone: string;
  quiet: boolean;
  at: number;
}
