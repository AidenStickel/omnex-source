// Argus Mind: the Rust side (src-tauri/src/argus/mind*.rs) and the settings, in one small place. Loaded only when
// Argus's mind is used (voice, the Argus mind card, the turn recorder), never at start-up.
import { invoke } from "@tauri-apps/api/core";
import { api } from "../../api";
import { applyMindFlags, decodeMind, encodeMind, MIND_KEYS, type MindSettings } from "./settings.ts";
import type { Turn } from "./recall.ts";
import type { RawMail } from "./mail.ts";
import type { Toast } from "./toasts.ts";
import type { Source } from "./research.ts";

export const MIND_CHANGED = "omnex:argus-mind-changed";

let cache: { s: MindSettings; raw: Record<string, string>; at: number } | null = null;

export async function loadMind(fresh = false): Promise<{ s: MindSettings; raw: Record<string, string> }> {
  if (!fresh && cache && Date.now() - cache.at < 15_000) return cache;
  const raw = await api.settingsAll().catch(() => ({}) as Record<string, string>);
  const s = decodeMind(raw);
  applyMindFlags(s);
  cache = { s, raw, at: Date.now() };
  return cache;
}

export async function setMind<K extends keyof MindSettings>(k: K, v: MindSettings[K]) {
  await api.settingsSet(MIND_KEYS[k], encodeMind(v));
  cache = null;
  await loadMind(true);
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(MIND_CHANGED));
}

export const rawGet = async (key: string) => (await loadMind()).raw[key];
export async function rawSet(key: string, value: string) {
  await api.settingsSet(key, value);
  if (cache) cache.raw[key] = value;
}

export const mindApi = {
  ask: (modelKey: string, engine: "local" | "cloud", system: string, text: string, maxTokens = 900) => invoke<string>("argus_mind_ask", { modelKey, engine, system, text, maxTokens }),
  search: (query: string) => invoke<{ title: string; url: string; snippet: string }[]>("argus_search", { query }),
  web: (query: string) => invoke<Source[]>("argus_web", { query }),
  readPage: (url: string) => invoke<string>("argus_read_page", { url }),
  feed: (url: string) => invoke<string>("argus_feed", { url }),
  ics: (url: string) => invoke<string>("argus_ics", { url }),
  diagnose: () => invoke<{ events: string; facts: string }>("argus_pc_diagnose"),
  fixRun: (command: string, approved: boolean) => invoke<string>("argus_pc_fix_run", { command, approved }),
  toasts: (limit = 60) => invoke<Toast[]>("argus_toasts", { limit }),
  memAdd: (role: "you" | "argus", source: string, text: string, day: string) => invoke<number>("argus_mem_add", { role, source, text, day }),
  memSearch: (query: string, since = 0, until = 0, limit = 20) => invoke<Turn[]>("argus_mem_search", { query, since, until, limit }),
  memList: (day: string | null, limit = 200, offset = 0) => invoke<Turn[]>("argus_mem_list", { day, limit, offset }),
  memDays: () => invoke<{ day: string; count: number }[]>("argus_mem_days"),
  memDelete: (ids: number[]) => invoke<number>("argus_mem_delete", { ids }),
  memDeleteDay: (day: string) => invoke<number>("argus_mem_delete_day", { day }),
  memClear: () => invoke<number>("argus_mem_clear"),
  mailStatus: () => invoke<{ configured: boolean; hasPassword: boolean; user: string; imapHost: string; imapPort: number; smtpHost: string; smtpPort: number }>("argus_mail_status"),
  mailSave: (a: { user: string; imapHost: string; imapPort: number; smtpHost: string; smtpPort: number; password: string | null }) => invoke("argus_mail_save", a),
  mailForget: () => invoke<void>("argus_mail_forget"),
  mailFetch: (count = 10) => invoke<RawMail[]>("argus_mail_fetch", { count }),
  mailSend: (to: string, subject: string, body: string, inReplyTo: string | null, approved: boolean) => invoke<void>("argus_mail_send", { to, subject, body, inReplyTo, approved }),
  idle: () => invoke<{ idleSecs: number; gameMode: boolean }>("voice3_idle"),
  sense: () => invoke<{ fullscreen: boolean; game: boolean; idleSecs: number; frontExe: string; frontTitle: string }>("companion_sense"),
  saveDoc: (title: string, content: string) => invoke<{ id: string }>("doc_save", { id: null, title, format: "rich", content, projectId: null }),
};

/** This PC's day ("2026-12-27"), for the memory's day list. */
export const localDay = (t = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
