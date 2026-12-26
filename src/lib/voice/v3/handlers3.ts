// Voice control 3: running the extra commands (actions3.ts). Everything on the computer goes through
// src-tauri/src/voice3/windows.rs (plain Windows APIs, never a command line). Anything with EverBetter in its
// name or path is never opened or found (owner's limit).
import { invoke } from "@tauri-apps/api/core";
import { errorText, workspaces } from "../../api";
import { EXTRA, type RunResult } from "../registry";
import "./actions3";
import { pcAsk } from "./backend";

/** What the controller lends the handlers (its memory of facts). */
export const hooks3: { remember: (key: string, value: string) => string; forget: (key: string) => string } = {
  remember: () => "I can't remember things right now.",
  forget: () => "I can't forget things right now.",
};

const str = (v: unknown) => (typeof v === "string" ? v : v === undefined || v === null ? "" : String(v));
export const BLOCKED = /everbetter/i;

interface PcStatus { cpu: number; memUsedGb: number; memTotalGb: number; gpu: string | null; disks: { name: string; freeGb: number; totalGb: number }[]; tempC: number | null }
interface OpenApp { exe: string; label: string; count: number }

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** "What apps are open?" → "Chrome (3 windows), Notepad, VS Code." */
export function openAppsSay(apps: OpenApp[], name = ""): string {
  if (name) {
    const n = name.toLowerCase().replace(/\s+/g, "");
    const hit = apps.filter((a) => a.exe.includes(n) || a.label.toLowerCase().replace(/\s+/g, "").includes(n));
    const count = hit.reduce((s, a) => s + a.count, 0);
    return count ? `${plural(count, `${hit[0].label} window`)} open.` : `No ${name} windows are open.`;
  }
  if (!apps.length) return "No other apps are open.";
  return `${apps.length === 1 ? "One app is" : `${apps.length} apps are`} open: ${apps.map((a) => (a.count > 1 ? `${a.label} (${a.count} windows)` : a.label)).join(", ")}.`;
}

export function pcStatusSay(s: PcStatus): string {
  const parts = [`The processor is at ${Math.round(s.cpu)} percent`, `memory ${s.memUsedGb.toFixed(1)} of ${Math.round(s.memTotalGb)} gigabytes`];
  if (s.gpu) parts.push(`graphics card ${s.gpu}`);
  if (s.tempC !== null) parts.push(`${Math.round(s.tempC)} degrees`);
  const low = s.disks.filter((d) => d.totalGb > 0 && d.freeGb / d.totalGb < 0.1);
  parts.push(low.length ? `low space on ${low.map((d) => d.name).join(", ")}` : "disks have room");
  return `${parts.join(", ")}.`;
}

const pc = pcAsk;

Object.assign(EXTRA, {
  async remember_fact(a): Promise<RunResult> {
    const say = hooks3.remember(str(a.key), str(a.value));
    // Also in Omnex's own Memory, so chats know it (owner: "A+C").
    void workspaces.memorySave({ projectId: null, kind: "fact", content: `${str(a.key).replace(/^my /, "The owner's ")} is ${str(a.value)}.`, access: "all", source: "voice" }).catch(() => {});
    return { say };
  },
  async forget_fact(a): Promise<RunResult> {
    const say = hooks3.forget(str(a.key));
    const key = str(a.key).replace(/^my /, "The owner's ").toLowerCase();
    void workspaces.memories(null, true).then((list) => list.filter((m) => m.source === "voice" && m.content.toLowerCase().startsWith(key)).forEach((m) => void workspaces.memoryDelete(m.id))).catch(() => {});
    return { say };
  },
  async whats_open(a): Promise<RunResult> {
    return { say: openAppsSay(await pc<OpenApp[]>("open_apps"), str(a.name)) };
  },
  async pc_status(): Promise<RunResult> {
    return { say: pcStatusSay(await pc<PcStatus>("pc_status")) };
  },
  async omnex_status(): Promise<RunResult> {
    return { say: await omnexStatus() };
  },
  async whats_playing(): Promise<RunResult> {
    // Windows' now-playing info and the lyrics match first (opsLyrics.ts), then the window titles.
    const song = await import("../../companion/opsLyrics").then((m) => m.songAnswer()).catch(() => null);
    if (song) return { say: song };
    const t = await pc<string | null>("now_playing");
    return { say: t ? `Playing: ${t}.` : "I can't tell what's playing. Spotify and YouTube in the browser show it when they're open." };
  },
  async latest_download(): Promise<RunResult> {
    return { say: await pc<string>("latest_download") };
  },
  async find_file(a): Promise<RunResult> {
    const name = str(a.name);
    if (BLOCKED.test(name)) return { say: "I don't look for that by voice." };
    const hit = await pc<{ name: string; folder: string } | null>("find_file", { name });
    return { say: hit ? `Found ${hit.name} in ${hit.folder}. Say “open it” to open it.` : `I couldn't find a file called “${name}” in your usual folders.` };
  },
  async snap_window(a): Promise<RunResult> {
    return { say: await pc<string>("snap", { name: str(a.name), side: str(a.side) }) };
  },
  async close_others(_a, ctx): Promise<RunResult> {
    if (!ctx.confirmed) return { say: "That needs a yes first." };
    return { say: await pc<string>("close_others") };
  },
  async play_media(a): Promise<RunResult> {
    const q = str(a.query);
    if (BLOCKED.test(q)) return { say: "I don't open that by voice." };
    return { say: await pc<string>("play", { query: q, appName: str(a.app) }) };
  },
} satisfies typeof EXTRA);

/** Sync health, plan usage and what Build itself / Improve is doing, in one or two sentences. */
async function omnexStatus(): Promise<string> {
  const out: string[] = [];
  try {
    const checks = await invoke<{ name: string; ok: boolean }[]>("server_health");
    const bad = checks.filter((c) => !c.ok).map((c) => c.name);
    out.push(!checks.length ? "Sync isn't set up" : bad.length ? `Sync has a problem with ${bad.join(" and ")}` : "Sync is healthy");
  } catch {
    out.push("Sync isn't answering");
  }
  try {
    const plans = await invoke<{ label: string; windows: { label: string; percent: number }[] }[]>("plan_usage", { force: false });
    for (const p of plans.slice(0, 2)) {
      const w = [...p.windows].sort((x, y) => y.percent - x.percent)[0];
      if (w) out.push(`${p.label} is at ${Math.round(w.percent)} percent of its ${w.label.toLowerCase()} limit`);
    }
  } catch {
    // usage is optional
  }
  try {
    const imp = await invoke<{ running?: boolean; working?: string }>("improve_status");
    out.push(imp.running ? `Build itself is working on ${imp.working || "a change"}` : "Build itself is paused");
  } catch {
    // optional
  }
  return `${out.join(". ")}.`;
}

export const errorSay = (e: unknown) => `That didn't work: ${errorText(e)}`;
