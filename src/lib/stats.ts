// Typed wrappers for the statistics and storage commands (src-tauri/src/stats.rs).

import { invoke } from "@tauri-apps/api/core";

export interface ProcessStats {
  pid: number;
  memoryBytes: number;
  virtualMemoryBytes: number;
  /** Share of the whole machine, 0-100. */
  cpuUsage: number;
  runTimeSecs: number;
}

export interface DataStats {
  dir: string;
  dbBytes: number;
  attachmentsBytes: number;
  attachmentsFiles: number;
  backupsBytes: number;
  backupsFiles: number;
  snapshotsBytes: number;
  snapshotsFiles: number;
  otherBytes: number;
  totalBytes: number;
}

export interface SystemStats {
  osName: string;
  osVersion: string;
  longOsVersion: string;
  kernelVersion: string;
  hostname: string;
  cpuArch: string;
  cpuBrand: string;
  cpuFrequencyMhz: number;
  logicalCores: number;
  physicalCores: number | null;
  cpuUsage: number;
  perCoreUsage: number[];
  memoryTotal: number;
  memoryUsed: number;
  memoryAvailable: number;
  swapTotal: number;
  swapUsed: number;
  uptimeSecs: number;
  bootTime: number;
  processCount: number;
  omnex: ProcessStats | null;
  data: DataStats;
  counts: { label: string; count: number }[];
}

export interface DriveInfo {
  mountPoint: string;
  name: string;
  fileSystem: string;
  kind: "SSD" | "HDD" | "unknown";
  removable: boolean;
  readOnly: boolean;
  totalBytes: number;
  availableBytes: number;
  usedBytes: number;
}

export interface KnownFolder {
  id: string;
  label: string;
  path: string;
}

export interface CategoryStat {
  category: string;
  bytes: number;
  files: number;
}

export interface FolderStat {
  name: string;
  path: string;
  bytes: number;
  files: number;
}

export interface Breakdown {
  path: string;
  categories: CategoryStat[];
  topFolders: FolderStat[];
  totalBytes: number;
  totalFiles: number;
  foldersScanned: number;
  skipped: number;
  truncated: boolean;
  elapsedMs: number;
}

export const stats = {
  system: () => invoke<SystemStats>("system_stats"),
  drives: () => invoke<DriveInfo[]>("drives"),
  knownFolders: () => invoke<KnownFolder[]>("known_folders"),
  breakdown: (path: string, maxFiles?: number, maxSeconds?: number) =>
    invoke<Breakdown>("storage_breakdown", { path, maxFiles: maxFiles ?? null, maxSeconds: maxSeconds ?? null }),
};

/** Binary units (1 GB = 1024^3 bytes), matching Windows Explorer. */
export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  const v = n / 1024 ** i;
  return `${v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}

export function formatPct(part: number, whole: number): string {
  return whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "0%";
}

export function formatDuration(secs: number): string {
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${Math.floor(secs % 60)}s`;
}

export function driveLabel(d: DriveInfo): string {
  return d.name ? `${d.name} (${d.mountPoint.replace(/\\$/, "")})` : d.mountPoint;
}
