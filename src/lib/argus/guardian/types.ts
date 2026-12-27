// Argus Guardian: what the Rust side reports (src-tauri/src/argus/guardian*.rs, camelCase) and what the rules
// produce. Types only.

export interface Proc {
  pid: number;
  name: string;
  mb: number;
}
export interface CpuProc {
  pid: number;
  name: string;
  pct: number;
}
export interface GameNow {
  pid: number;
  name: string;
  exe: string;
  launcher: string;
}
export interface GpuNow {
  name: string;
  load: number | null;
  usedMb: number | null;
  totalMb: number | null;
  heatC: number | null;
  hotspotC: number | null;
}
export interface Health {
  at: number;
  cpuLoad: number | null;
  cpuC: number | null;
  /** Where the temperatures came from ("LibreHardwareMonitor", "nvidia-smi", "Windows thermal zone", ""). */
  tempSource: string;
  gpu: GpuNow | null;
  ramUsedMb: number;
  ramTotalMb: number;
  disks: { mount: string; freeGb: number; totalGb: number }[];
  /** Graphics memory per program, biggest first. */
  gpuProcs: Proc[];
  ramProcs: Proc[];
  cpuProcs: CpuProc[];
  game: GameNow | null;
  fullscreen: boolean;
  /** Why some numbers are missing (no temperature source…). */
  tempNote: string | null;
}

export type Level = "info" | "warn" | "urgent";
export interface Hog {
  pid: number;
  name: string;
  mb: number;
  /** On the owner's allow-to-close list. */
  allowed: boolean;
}
export interface GAlert {
  key: string;
  level: Level;
  text: string;
  hogs?: Hog[];
}

export type LogKind = "health" | "security" | "away" | "game";
export interface LogEntry {
  id: string;
  at: number;
  kind: LogKind;
  level: Level;
  text: string;
  /** Already told to the owner (spoken, or in a briefing). */
  briefed: boolean;
}

export interface StartupItem {
  key: string;
  /** "run", "runonce", "folder", "service", "task". */
  kind: string;
  name: string;
  command: string;
  path: string;
  /** "signed", "unsigned", "unknown" (file missing or couldn't be checked). */
  sig: string;
  signer: string;
}
export interface StartupReport {
  /** The first look: the baseline was saved, nothing is new. */
  first: boolean;
  total: number;
  /** New since the last check (not reported before). */
  fresh: StartupItem[];
  /** Every item not in the baseline, waiting for the owner's "looks fine". */
  pending: StartupItem[];
  note: string | null;
}
export interface NewProgram {
  path: string;
  name: string;
  sig: string;
  signer: string;
}
export interface FailedSignin {
  at: number;
  user: string;
  kind: string;
  from: string;
}
export interface Signins {
  /** "ok", "denied" (needs Omnex run as administrator), "none" (not Windows). */
  access: string;
  failed: FailedSignin[];
}
