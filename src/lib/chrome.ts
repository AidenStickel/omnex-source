// 5.11 Omnex in Chrome: the window side of src-tauri/src/chrome (browser tasks, shortcuts, schedules,
// page watching, the extension's settings and install).
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export interface BrowserSettings {
  mode: "native" | "ws";
  provider: string;
  model: string;
  signIn: "me" | "chrome" | "manager";
  /** 5.12: the password manager's fill shortcut, shown on sign-in cards. */
  passwordManager: string;
  /** 5.12: private details on pages: hidden from the AI ("redact") or sent as they are ("allow"). */
  privacy: "redact" | "allow";
  /** 5.12: close the tabs a task opened when it ends. */
  closeTabs: boolean;
  voice: "ptt" | "talk" | "off";
  memory: boolean;
  /** 5.14 (N189): Learn from pages I read (off by default), only listed sites or every site except blocked ones. */
  learnPages: boolean;
  learnScope: "listed" | "all";
  learnSites: string[];
  allowed: string[];
  blocked: string[];
  maxTasks: number;
  codeTools: boolean;
  profile: Record<string, string>;
}

export interface Step { at: number; thought: string; action: string; detail: string; ok: boolean; msg: string; url: string; shot?: string | null }
export interface Pending { kind: "risky" | "buy" | "signin" | "blocked" | "ask"; text: string; item: string; total: string; card: string; host: string }
export interface BrowserTask {
  id: string;
  goal: string;
  source: string;
  status: "queued" | "running" | "waiting" | "done" | "failed" | "stopped";
  steps: Step[];
  pending: Pending | null;
  tabId: number | null;
  provider: string;
  model: string;
  shortcutId: string | null;
  result: string;
  created: number;
  updated: number;
}
export interface Shortcut { id: string; name: string; goal: string; steps: { op?: string; kind?: string; label: string; text?: string; url?: string; masked?: boolean }[]; chain: string[]; created: number; trigger: string }
export interface When { every: "daily" | "weekdays" | "weekly"; at: string; weekday: number }
export interface Schedule { id: string; name: string; goal: string; shortcutId: string | null; when: When; enabled: boolean; lastRun: number; repeat?: string; onceAt?: number }
export interface Watch { id: string; name: string; url: string; selector: string; everyMin: number; enabled: boolean; lastCheck: number; lastHash: string; lastText: string; lastChange: number }
export interface ConnectedBrowser { browser: string; mode: "native" | "ws"; version: string; since: number }
export interface InstallStatus { folder: string | null; installed: boolean; version: string | null; shipped: string | null; serverError: string | null; browsers: string | null; extId: string }

export interface BrowserState {
  settings: BrowserSettings;
  shortcuts: Shortcut[];
  schedules: Schedule[];
  watches: Watch[];
  highlights: number;
  tasks: BrowserTask[];
  browsers: ConnectedBrowser[];
  kinds: { id: string; label: string }[];
  install: InstallStatus;
  port: number;
}

/** 5.14 (N189): a page Omnex learned from the owner's browsing. */
export interface LearnedPage { id: string; title: string; url: string; host: string; at: number }

/** A site typed by the owner as a plain host ("https://www.Docs.rs/x" → "docs.rs"), or "" (pure, for tests). */
export function siteHost(text: string): string {
  const t = text.trim();
  if (!t) return "";
  try {
    const h = new URL(t.includes("://") ? t : `https://${t}`).hostname.toLowerCase().replace(/\.$/, "");
    return h.startsWith("www.") ? h.slice(4) : h;
  } catch {
    return "";
  }
}

/** "3 pages from 2 sites" (pure, for tests). */
export function learnedSummary(list: LearnedPage[]): string {
  if (!list.length) return "No pages learned yet.";
  const sites = new Set(list.map((l) => l.host)).size;
  return `${list.length} page${list.length === 1 ? "" : "s"} from ${sites} site${sites === 1 ? "" : "s"}`;
}

export function chromeCall<T = unknown>(action: Record<string, unknown>): Promise<T> {
  return invoke<T>("chrome_call", { action });
}

/** Something changed (a task step, settings, a browser connected...). */
export function onBrowserChanged(cb: (what: string, data: unknown) => void): Promise<UnlistenFn> {
  return listen<{ what: string; data: unknown }>("omnex://chrome", (e) => cb(e.payload.what, e.payload.data));
}

/** Only Claude or ChatGPT drive the browser (owner's choice). */
export const BROWSER_AIS: { provider: string; label: string; models: { id: string; label: string }[] }[] = [
  { provider: "claude-cli", label: "Claude (your subscription)", models: [{ id: "sonnet", label: "Sonnet" }, { id: "opus", label: "Opus" }, { id: "haiku", label: "Haiku" }] },
  { provider: "codex-cli", label: "ChatGPT (your subscription)", models: [{ id: "default", label: "Plan default" }] },
  { provider: "anthropic", label: "Claude (API key)", models: [{ id: "claude-sonnet-5-5", label: "Sonnet 5.5" }, { id: "claude-opus-5-5", label: "Opus 5.5" }, { id: "claude-haiku-5-5", label: "Haiku 5.5" }] },
  { provider: "openai", label: "ChatGPT (API key)", models: [{ id: "gpt-5", label: "GPT-5" }, { id: "gpt-5-mini", label: "GPT-5 mini" }] },
];

export const STATUS_LABEL: Record<BrowserTask["status"], string> = { queued: "Queued", running: "Working", waiting: "Needs you", done: "Done", failed: "Stopped", stopped: "Stopped by you" };

export function ago(ms: number): string {
  if (!ms) return "never";
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString();
}
