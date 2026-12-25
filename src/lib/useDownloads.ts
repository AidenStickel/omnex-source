// Downloads: the live list for the bar and the page. One subscription for the whole window (started by
// the always-visible bar), a ten-minute speed history for the graph, and the done/failed alerts:
// a pop-up note, a short sound, and `omnex:download-done` for the voice. Plain logic: lib/downloads.ts.
import { useEffect, useState } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { toast } from "./shellEvents";
import {
  DOWNLOAD_DONE_EVENT, DOWNLOADS_EVENT, EMPTY_SNAPSHOT, mergeSnapshot, pushSample, resumeCall, VOICE_DOWNLOAD_DONE,
  type DlJob, type DlSettings, type DlSnapshot, type Sample,
} from "./downloads";

let snapshot: DlSnapshot = EMPTY_SNAPSHOT;
let samples: Sample[] = [];
let lastSample = 0;
let started = false;
const subs = new Set<() => void>();

function publish(next: DlSnapshot) {
  snapshot = mergeSnapshot(snapshot, next);
  const now = Date.now();
  if (now - lastSample >= 1000) {
    lastSample = now;
    samples = pushSample(samples, { at: now, net: snapshot.net, disk: snapshot.disk });
  }
  subs.forEach((f) => f());
}

/** A short two-note chime (no file to load). */
export function chime(ok: boolean): void {
  try {
    const ctx = new AudioContext();
    const notes = ok ? [660, 880] : [440, 330];
    notes.forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.14);
      g.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + i * 0.14 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.14 + 0.22);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.14);
      o.stop(ctx.currentTime + i * 0.14 + 0.25);
    });
    setTimeout(() => void ctx.close(), 900);
  } catch {
    // no audio device
  }
}

/** Starts listening once for the whole window. */
export function startDownloads(): void {
  if (started) return;
  started = true;
  void invoke<DlSnapshot>("downloads_list").then(publish).catch(() => {});
  void listen<DlSnapshot>(DOWNLOADS_EVENT, (e) => publish(e.payload)).catch(() => {});
  void listen<{ id: string; name: string; ok: boolean; error?: string | null }>(DOWNLOAD_DONE_EVENT, (e) => {
    const d = e.payload;
    if (snapshot.settings.popup) toast(d.ok ? "Download finished" : "Download failed", d.ok ? `${d.name} is done.` : `${d.name}: ${d.error ?? "it stopped."}`);
    if (snapshot.settings.sound) chime(d.ok);
    window.dispatchEvent(new CustomEvent(VOICE_DOWNLOAD_DONE, { detail: { name: d.name, ok: d.ok, ...(d.error ? { error: d.error } : {}) } }));
  }).catch(() => {});
}

/** The live list and the graph's readings. */
export function useDownloads(): { snap: DlSnapshot; samples: Sample[] } {
  const [, tick] = useState(0);
  useEffect(() => {
    startDownloads();
    const f = () => tick((n) => n + 1);
    subs.add(f);
    return () => {
      subs.delete(f);
    };
  }, []);
  return { snap: snapshot, samples };
}

// ---------- actions ----------

export const dlControl = (id: string, action: "pause" | "resume" | "cancel" | "top" | "up" | "down") => invoke("downloads_control", { id, action });
export const dlPauseAll = (pause: boolean) => invoke<number>("downloads_pause_all", { pause });
export const dlSettings = (settings: DlSettings) => invoke<DlSettings>("downloads_settings_set", { settings });
export const dlClear = (which: "finished" | "failed" | "all") => invoke<number>("downloads_clear", { which });
export const dlForget = (id: string) => invoke<number>("downloads_clear", { id });
export const dlOpenFolder = (id: string) => invoke("downloads_open_folder", { id });

/** Resume a paused download, or start a failed or stopped one again with its own command. */
export async function dlResume(j: DlJob): Promise<void> {
  const call = resumeCall(j);
  if (!call) throw new Error("Start this one again from where it came from.");
  if (call.kind === "control") {
    await dlControl(j.id, "resume");
    return;
  }
  const args: Record<string, unknown> = { ...call.args };
  if (call.channel) args[call.channel] = new Channel();
  // The command waits for the whole download; the list shows its progress.
  void invoke(call.command, args).catch((e) => toast("Couldn't start it again", String(e)));
}

/**
 * A download the window runs itself (the Stable updater): `begin` waits its turn in the queue, `report`
 * sends progress about four times a second, `end` records how it ended. Reaching the tracker never
 * decides whether the download runs.
 */
export function windowDownload(meta: { kind: string; source: string; key: string; name: string; total?: number | null }) {
  let id: string | null = null;
  let last = 0;
  let ended = false;
  return {
    begin: async () => {
      id = await invoke<string>("downloads_begin", { ...meta, total: meta.total ?? null }).catch(() => null);
    },
    report: (done: number, total: number | null) => {
      const now = Date.now();
      if (!id || now - last < 250) return;
      last = now;
      void invoke("downloads_report", { id, done, total }).catch(() => {});
    },
    end: async (ok: boolean, error?: string) => {
      if (!id || ended) return;
      ended = true;
      await invoke("downloads_end", { id, ok, error: error ?? null }).catch(() => {});
    },
  };
}
