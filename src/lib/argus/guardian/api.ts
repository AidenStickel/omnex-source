// Argus Guardian: the Rust commands (src-tauri/src/argus/guardian.rs), typed. Lazy (the card and the watch).
import { invoke } from "@tauri-apps/api/core";
import type { Health, Level, LogEntry, LogKind, NewProgram, Signins, StartupReport } from "./types";

export const guardianApi = {
  health: () => invoke<Health>("guardian_health"),
  startup: () => invoke<StartupReport>("guardian_startup_check"),
  trust: (keys: string[], all = false) => invoke<number>("guardian_startup_trust", { keys, all }),
  newPrograms: () => invoke<NewProgram[]>("guardian_new_programs"),
  signins: (hours = 24) => invoke<Signins>("guardian_signins", { hours }),
  /** Only after the owner's OK (a click or a spoken yes) or for a program on the allow-to-close list. */
  close: (pid: number, name: string, confirmed: boolean) => invoke<string>("guardian_close", { pid, name, confirmed }),
  log: (limit = 100) => invoke<LogEntry[]>("guardian_log", { limit }),
  logAdd: (kind: LogKind, level: Level, text: string, briefed: boolean) => invoke<LogEntry>("guardian_log_add", { kind, level, text, briefed }),
  logMark: (ids: string[]) => invoke<number>("guardian_log_mark", { ids }),
  logClear: () => invoke<void>("guardian_log_clear"),
};
