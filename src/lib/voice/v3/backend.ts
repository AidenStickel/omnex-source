// Voice control 3: the Rust commands it uses (src-tauri/src/voice3/*), in one place with their types.
import { invoke } from "@tauri-apps/api/core";

export interface Heard {
  text: string;
  /** "parakeet" (sherpa-onnx), "whisper" (whisper.cpp) or "cloud". */
  engine: string;
  ms: number;
  /** 0..1 from the recognizer's token probabilities, when it gives them. */
  confidence: number | null;
  /** whisper.cpp's text too, when Parakeet wasn't sure (the two-model check). */
  alt?: string | null;
}

export interface OpenWin { id: number; title: string; exe: string; unsaved: boolean }
export interface CloseResult { closed: number; asking: string[]; left: number }
export interface HearingStatus { parakeet: boolean; live: boolean; whisper: boolean; started: string[]; problem: string | null; gpu: string }

/** Speech to text on this computer: Parakeet first (fast), whisper.cpp as the fallback. */
export const hearText = (wavBase64: string, purpose: "command" | "wake") => invoke<Heard>("hearing_transcribe", { wavBase64, purpose });
export const hearingStatus = () => invoke<HearingStatus>("hearing_control", { op: "status" });
export const hearingStart = () => invoke<HearingStatus>("hearing_control", { op: "start" });
/** The words to listen for (command words, app and project names, learned phrases, facts). */
export const hearingVocab = (words: string[], wakes: string[] = []) => invoke<number>("hearing_vocab_set", { words, wakes });

export const storeGet = (kind: string) => invoke<string>("voice3_store", { kind }).catch(() => "");
export const storeSet = (kind: string, json: string) => invoke<string>("voice3_store", { kind, json });
/** The PC questions and actions (voice3/windows.rs voice3_pc). */
export const pcAsk = <T>(op: string, args: { name?: string; side?: string; query?: string; appName?: string } = {}) => invoke<T>("voice3_pc", { op, args });
export const appNames = () => invoke<string[]>("voice3_app_names").catch(() => [] as string[]);

export const windowsOf = (name: string) => invoke<OpenWin[]>("voice3_windows", { name });
/** mode: "close" (like clicking X), "save" (Ctrl+S, then close), "discard" (close and answer "Don't save"). */
export const closeWindows = (ids: number[], mode: "close" | "save" | "discard") => invoke<CloseResult>("voice3_close", { ids, mode });
