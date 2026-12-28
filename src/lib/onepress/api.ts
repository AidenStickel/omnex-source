// One-press local AI setup: every request goes through one Rust command (src-tauri/src/onepress/service.rs).
import { invoke } from "@tauri-apps/api/core";
import type { Choices, Monthly, Run, ScanAnswer, Settings, Upgrade } from "./types.ts";

/** Tauri event with the run's progress. */
export const ONEPRESS_EVENT = "omnex://onepress";
/** Window event: open the panel on the Local AI Center (detail { scan?: boolean, from?: string }). */
export const ONEPRESS_OPEN = "omnex:onepress-open";
/** Set before navigating, so the page opens the panel once it mounts. */
export const ONEPRESS_FLAG = "omnex.onepress.open";

const call = <T>(op: string, args?: Record<string, unknown>) => invoke<T>("onepress_call", { op, args: args ?? null });

export const onePress = {
  scan: (online = true, choices?: Choices) => call<ScanAnswer>("scan", { online, ...(choices ?? {}) }),
  plan: (choices: Choices) => call<ScanAnswer>("plan", { ...choices }),
  install: (choices: Choices, from = "button") => call<{ started: boolean }>("install", { ...choices, from }),
  status: () => call<{ run: Run | null; running: boolean }>("status"),
  settings: (settings: Settings) => call<Settings>("settings", { settings }),
  history: () => call<Run[]>("history"),
  upgrade: (yes: boolean) => call<{ started?: boolean; snoozed?: boolean }>("upgrade", { yes }),
  monthly: () => call<Upgrade[]>("monthly"),
};

export type { Monthly };

/** Opens the Local AI Center with the panel (and starts a scan when asked). */
export function openOnePress(scan = true, from = "button") {
  sessionStorage.setItem(ONEPRESS_FLAG, JSON.stringify({ scan, from }));
  window.dispatchEvent(new CustomEvent("omnex:navigate", { detail: "models" }));
  window.setTimeout(() => window.dispatchEvent(new CustomEvent(ONEPRESS_OPEN, { detail: { scan, from } })), 300);
}
