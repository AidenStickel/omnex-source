// Model slots: every request goes through one Rust command (src-tauri/src/model_slots/service.rs).
import { invoke } from "@tauri-apps/api/core";
import type { Board, Job, ModelSettings, Offer, SlotKey, SlotNote, SwitchReport, TestResult } from "./voice/modelSlots";

/** Sent after a switch so open views reload the board. */
export const MODEL_SLOTS_CHANGED = "omnex:model-slots-changed";
/** Ask the Models section to open (and focus a slot): detail { slot?: SlotKey }. */
export const MODEL_SLOTS_OPEN = "omnex:model-slots-open";

export interface SwitchAnswer { report?: SwitchReport; changed?: string[]; needsDownload?: boolean; needsServer?: "lmstudio" | "ollama" }

const call = <T>(op: string, args?: Record<string, unknown>) => invoke<T>("model_slots_call", { op, args: args ?? null });

export const modelSlots = {
  board: (fresh = false) => call<Board>("board", { fresh }),
  offer: (slot: SlotKey, model: string) => call<{ offer?: Offer; unavailable?: string }>("offer", { slot, model }),
  switchTo: (slot: SlotKey, model: string, force = false) => call<SwitchAnswer>("switch", { slot, model, force }),
  download: (slot: SlotKey, model: string) => call<{ job: string }>("download", { slot, model }),
  jobs: () => call<Job[]>("jobs"),
  rollback: (slot: SlotKey) => call<{ model: string }>("rollback", { slot }),
  setBackup: (slot: SlotKey, model: string) => call<boolean>("backup", { slot, model }),
  promote: (slot: SlotKey) => call<SlotKey[]>("priority", { promote: slot }),
  resetPriority: () => call<SlotKey[]>("priority", {}),
  preset: (name: string) => call<{ preset: string; changed: number; missing: string[] }>("preset", { name }),
  presetSave: (name: string) => call<boolean>("presetSave", { name }),
  presetDelete: (name: string) => call<boolean>("presetDelete", { name }),
  settings: (slot: SlotKey, settings: ModelSettings) => call<boolean>("settings", { slot, settings }),
  auto: (a: Partial<{ onFailure: boolean; gameMode: boolean; byDifficulty: boolean }>) => call<Board["auto"]>("auto", a),
  benchmark: (slot: SlotKey, model: string) => call<TestResult & { needsServer?: string }>("benchmark", { slot, model }),
  dismiss: (id: string) => call<boolean>("dismiss", { id }),
  weekly: () => call<SlotNote[]>("weekly"),
  startServer: (provider: "lmstudio" | "ollama") => call<boolean>("startServer", { provider }),
};

/** Opens the Voice page's Models sheet (and scrolls to a slot). */
export function openModels(slot?: SlotKey) {
  sessionStorage.setItem("omnex.voicePage.sheet", "models");
  sessionStorage.setItem("omnex.modelSlotsFocus", slot ?? "");
  window.dispatchEvent(new CustomEvent("omnex:navigate", { detail: "voicecontrol" }));
  window.setTimeout(() => window.dispatchEvent(new CustomEvent(MODEL_SLOTS_OPEN, { detail: { slot } })), 400);
}

export function announceChange() {
  window.dispatchEvent(new CustomEvent(MODEL_SLOTS_CHANGED));
  // Thinking, Speaking and Fast voice write the voice settings: the running voice control reloads them.
  window.dispatchEvent(new CustomEvent("omnex:voice-prefs-changed"));
}
