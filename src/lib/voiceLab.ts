// Installs: the voice lab's servers and verified downloads, as the page shows them. The checks that
// matter (which script runs, what Omnex may stop, hashes) live in src-tauri/src/installs/voicelab.rs
// and downloads.rs; these only shape the text.
import { invoke, type Channel } from "@tauri-apps/api/core";
import type { Progress } from "./server";

export type ServerStatus = {
  key: string;
  name: string;
  port: number;
  running: boolean;
  script: string | null;
  startedByOmnex: boolean;
  canStart: boolean;
  canStop: boolean;
  waitingFor: number[];
};
export type LabStatus = { dir: string | null; applies: boolean; servers: ServerStatus[] };
/** A local service for the "Running services" list (voice lab, whisper.cpp server, LM Studio). */
export type Service = { key: string; name: string; item: string; port: number; running: boolean; canStart: boolean; canStop: boolean };
/** What Omnex installed itself; only these can be moved or uninstalled. */
export type InstallRecord = { how: "download" | "winget"; folder: string; files: string[]; at: number };

export function serverLine(s: ServerStatus): { text: string; tone: "ok" | "warn" | "muted" } {
  if (s.running) return { text: `● Running on port ${s.port}${s.startedByOmnex ? " (started by Omnex)" : ""}`, tone: "ok" };
  if (!s.script) return { text: "Stopped · no start script", tone: "muted" };
  if (s.waitingFor.length) return { text: `Stopped · needs port ${s.waitingFor.join(" and ")} first`, tone: "muted" };
  return { text: "Stopped", tone: "muted" };
}

export function labSummary(servers: ServerStatus[]): string {
  if (!servers.length) return "No voice servers found";
  return `${servers.filter((s) => s.running).length} of ${servers.length} voice servers running`;
}

/** The install dialog's line for a verified download. */
export function downloadNote(from: string): string {
  return `Omnex downloads it from ${from}, checks its size and SHA-256 against the official file and puts it in this folder. An interrupted download picks up where it stopped.`;
}

export const voiceLab = {
  status: () => invoke<LabStatus>("voicelab_status"),
  start: (key: string) => invoke<LabStatus>("voicelab_start", { key }),
  stop: (key: string) => invoke<LabStatus>("voicelab_stop", { key }),
  services: () => invoke<Service[]>("running_services"),
};

export const installActions = {
  mine: () => invoke<Record<string, InstallRecord>>("installs_mine"),
  /** Only for what Omnex installed; the page must ask first and pass confirmed: true. */
  uninstall: (id: string, confirmed: boolean) => invoke<string>("installs_uninstall", { id, confirmed }),
  /** Downloads only: copy, check every file, then remove the old copy. */
  move: (id: string, base: string, onProgress: Channel<Progress>) => invoke<string>("installs_move", { id, base, onProgress }),
};
