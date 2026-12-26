// Voice control: what each action does in the app. One place, so voice (and the command palette) can
// drive pages, chats, settings, automation, notes, Code, the computer and anything visible on screen.
// The action list and its rules live in commands.ts; add the handler for a new action here.
import { invoke } from "@tauri-apps/api/core";
import { api, automation, errorText, NAVIGATE, notifyConversationsChanged, requestOpenConversation, workspaces } from "../api";
import { codeCall, openCodeSession, type Snapshot } from "../code";
import { isEmbeddingModel, loadModels, refreshProviders } from "../providers";
import { refreshEverything } from "../../components/RefreshButton";
import { OPEN_FEEDBACK } from "../../components/FeedbackDialog";
import { OPEN_TOUR } from "../../components/Tour";
import type { Settings } from "../settings";
import { pageLabel, siteUrl, tabUrl, webSearchUrl, type Step } from "./commands";
import { calculate, convertUnits, formatDuration, parseDuration } from "./everyday";
import { INSTALLS_OPEN_KEY, OPEN_PALETTE, VOICE_CHAT, type VoiceChatOp } from "./events";
import { VOICE_UPDATE_COMMANDS } from "./learned";
import type { Macro } from "./smart";
import { bestMatch } from "./text";
import { STUDIO_REQUEST_EVENT, STUDIO_REQUEST_KEY, studioRequest } from "./studioCommands";

export interface RunCtx {
  page: string;
  settings: Settings;
  setSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => Promise<void>;
  /** The owner confirmed this step (spoken or clicked). */
  confirmed: boolean;
  /** Reads text aloud with the chosen voice; resolves when done (or stopped). */
  speak: (text: string) => Promise<void>;
  stopSpeaking: () => void;
  /** Stop listening after this command. */
  sleep: () => void;
  showHelp: () => void;
  voice: (what: string, value?: string) => Promise<string>;
  /** The voice library: open, use, next, previous, list, preview, favorite, unfavorite. */
  library: (op: string, query?: string) => Promise<RunResult>;
  undo: () => Promise<string>;
  macros: { list: () => Macro[]; add: (st: Step) => string; rename: (phrase: string) => string; remove: (phrase: string) => string };
  timers: { start: (seconds: number, label: string, text?: string) => string; cancel: () => number; status: () => string };
}

export interface RunResult {
  /** A short reply, shown and (unless quiet) spoken. */
  say: string;
  quiet?: boolean;
  /** A message went to the AI: wait for its answer and read it aloud. */
  follow?: boolean;
  /** A step that undoes this one (run without asking again: the Undo click is the owner's say-so). */
  undo?: Step;
}

/** Roots that belong to voice control itself: never pressed, typed into or read. */
export const VOICE_ROOT = "[data-voice-ui]";

const later = (ms: number) => new Promise((r) => window.setTimeout(r, ms));
const go = (page: string) => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: page }));
const chat = (d: VoiceChatOp) => window.dispatchEvent(new CustomEvent(VOICE_CHAT, { detail: d }));
const quote = (s: string) => `“${s}”`;

async function toPage(current: string, page: string) {
  if (page && page !== current) {
    go(page);
    await later(350);
  }
}

/** The last finished answer in the open chat ("" when there is none). */
export function lastAnswer(): Promise<string> {
  return new Promise((res) => {
    const t = window.setTimeout(() => res(""), 300);
    chat({ op: "last", reply: (text) => { window.clearTimeout(t); res(text); } });
  });
}

function openConversation(): Promise<{ id: string | null; title: string }> {
  return new Promise((res) => {
    const t = window.setTimeout(() => res({ id: null, title: "" }), 300);
    chat({ op: "conv", reply: (c) => { window.clearTimeout(t); res(c); } });
  });
}

export function chatStatus(): Promise<{ busy: boolean; lastId: string | null; lastText: string } | null> {
  return new Promise((res) => {
    const t = window.setTimeout(() => res(null), 300);
    chat({ op: "status", reply: (s) => { window.clearTimeout(t); res(s); } });
  });
}

// ---------- the screen ----------

const PRESSABLE = 'button, a[href], [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="link"], [role="switch"], [role="checkbox"], input[type="submit"], input[type="button"], input[type="checkbox"], summary';

function visible(el: HTMLElement): boolean {
  if (el.closest(VOICE_ROOT) || el.closest("[hidden], [aria-hidden='true'], .app-hidden")) return false;
  if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth;
}

function labelOf(el: HTMLElement): string {
  let l = el.getAttribute("aria-label") || "";
  if (!l && el instanceof HTMLInputElement) l = el.type === "checkbox" ? (el.closest("label")?.innerText ?? "") : el.value;
  if (!l) l = el.innerText || el.title || "";
  return l.replace(/\s+/g, " ").trim().slice(0, 60);
}

function pressables(): { el: HTMLElement; label: string }[] {
  const out: { el: HTMLElement; label: string }[] = [];
  document.querySelectorAll<HTMLElement>(PRESSABLE).forEach((el) => {
    if (!visible(el)) return;
    const label = labelOf(el);
    if (label && /[\p{L}\p{N}]/u.test(label)) out.push({ el, label });
  });
  return out;
}

/** Labels of the buttons, tabs and links on screen (given to the AI as data). */
export function visibleLabels(max = 60): string[] {
  return [...new Set(pressables().map((p) => p.label))].slice(0, max);
}

function findPressable(label: string, last = false): { el: HTMLElement; label: string } | null {
  const list = pressables();
  // Exact labels first; for chats the newest (last) answer's button is the one meant.
  const exact = list.filter((p) => p.label.toLowerCase() === label.toLowerCase());
  if (exact.length) return last ? exact[exact.length - 1] : exact[0];
  return bestMatch(list, (p) => p.label, label, 0.6);
}

/** What "press" would press, found before asking for a confirm: its real label and whether it looks dangerous. */
export function previewPress(label: string): { label: string; danger: boolean } | null {
  const p = findPressable(label);
  if (!p) return null;
  return { label: p.label, danger: !!p.el.closest(".btn-danger, .danger, [data-danger], .tone-bad") };
}

let lastEditable: HTMLElement | null = null;
/** VoiceControl reports the last text box you clicked into, so "type ..." goes there. */
export function rememberEditable(el: EventTarget | null) {
  if (!(el instanceof HTMLElement) || el.closest(VOICE_ROOT)) return;
  if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && /^(text|search|email|url|tel|number|)$/.test(el.type)) || el.isContentEditable) lastEditable = el;
}

function setValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function typeInto(text: string): boolean {
  let el = lastEditable && lastEditable.isConnected && visible(lastEditable) ? lastEditable : null;
  el ??= document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]');
  if (!el || !visible(el)) return false;
  el.focus();
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const v = el.value;
    setValue(el, v && !/\s$/.test(v) ? `${v} ${text}` : v + text);
  } else document.execCommand("insertText", false, text);
  return true;
}

function findField(label: string): HTMLInputElement | HTMLTextAreaElement | null {
  const all = [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")].filter((el) => visible(el));
  const name = (el: HTMLElement) => el.getAttribute("aria-label") || el.getAttribute("placeholder") || "";
  return all.find((el) => name(el).toLowerCase() === label.toLowerCase()) ?? bestMatch(all, name, label, 0.6);
}

function scrollPage(direction: string) {
  let el: HTMLElement | null = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2) as HTMLElement | null;
  while (el && !(el.scrollHeight > el.clientHeight + 10 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
  const box = el ?? (document.scrollingElement as HTMLElement | null);
  if (!box) return;
  if (direction === "top") box.scrollTo({ top: 0, behavior: "smooth" });
  else if (direction === "bottom") box.scrollTo({ top: box.scrollHeight, behavior: "smooth" });
  else box.scrollBy({ top: (direction === "up" ? -0.8 : 0.8) * box.clientHeight, behavior: "smooth" });
}

/** The visible text of the page (voice control's own panel left out). */
export function pageText(max = 1500): string {
  const main = document.querySelector<HTMLElement>("main.content");
  return (main?.innerText ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

// ---------- the computer ----------

interface PcResult { say: string; undo: { kind: string; args: Record<string, unknown> } | null }

async function pc(kind: string, args: Record<string, unknown>, confirmed: boolean): Promise<RunResult> {
  const r = await invoke<PcResult>("pc_action", { kind, args, confirmed });
  return { say: r.say, undo: r.undo ? { action: "pc_raw", args: { kind: r.undo.kind, args: JSON.stringify(r.undo.args) } } : undefined };
}

// ---------- the actions ----------

interface Def { graph: { name: string }; input: string; projectId: string; model: string }
interface SPrompt { id: string; name: string }
interface NoteRow { id: string; title: string; body: string; updatedAt: number; pinned: boolean }
interface PlanWindow { label: string; percent: number; resetsAt: number | null }
interface PlanUsage { providerId: string; label: string; windows: PlanWindow[] }

export type Handler = (args: Step["args"], ctx: RunCtx, st: Step) => Promise<RunResult>;
/** Voice control 3 adds its actions here (v3/handlers.ts). */
export const EXTRA: Record<string, Handler> = {};
const str = (v: unknown) => (typeof v === "string" ? v : "");
const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

const HANDLERS: Record<string, Handler> = {
  async open_page(a, ctx) {
    const page = str(a.page);
    if (page === "developer" && !ctx.settings.devMode) return { say: "Developer tools need developer mode: tap the version in Settings seven times." };
    go(page);
    return { say: `Opened ${pageLabel(page)}.` };
  },
  async new_chat(a) {
    go("chat");
    await later(200);
    requestOpenConversation(null);
    const text = str(a.text);
    if (!text) return { say: "New chat." };
    await later(400);
    chat({ op: "send", text });
    return { say: "Asking.", follow: true };
  },
  async send_message(a, ctx) {
    await toPage(ctx.page, "chat");
    const text = str(a.text);
    chat({ op: "send", text: text || undefined });
    return { say: text ? "Asking." : "Sent.", follow: true };
  },
  async type_text(a, ctx, st) {
    if (st.meta?.external) return pc("type_text", { text: str(a.text) }, ctx.confirmed);
    return typeInto(str(a.text)) ? { say: "Typed.", quiet: true } : { say: "There's no text box to type into. Click one first." };
  },
  async read_last_answer(_a, ctx) {
    const t = await lastAnswer();
    if (!t.trim()) return { say: "There's no answer to read yet." };
    await ctx.speak(t);
    return { say: "", quiet: true };
  },
  async read_page(_a, ctx) {
    const t = pageText();
    if (!t) return { say: "There's no text on this page." };
    await ctx.speak(t);
    return { say: "", quiet: true };
  },
  async companion(a, ctx) {
    return (await import("../companion/voiceOps")).companionVoice(String(a.op), String(a.arg ?? ""), ctx);
  },
  async copy_last_answer() {
    const t = await lastAnswer();
    if (!t.trim()) return { say: "There's no answer to copy yet." };
    await navigator.clipboard.writeText(t);
    return { say: "Copied." };
  },
  async regenerate(_a, ctx) {
    await toPage(ctx.page, "chat");
    chat({ op: "regenerate" });
    return { say: "Asking again.", follow: true };
  },
  async chat_rename(a) {
    const c = await openConversation();
    if (!c.id) return { say: "Open a chat first." };
    await api.conversationRename(c.id, str(a.title));
    await notifyConversationsChanged();
    return { say: `Renamed to ${quote(str(a.title))}.`, undo: c.title ? { action: "chat_rename", args: { title: c.title } } : undefined };
  },
  async chat_delete() {
    const c = await openConversation();
    if (!c.id) return { say: "Open a chat first." };
    await api.conversationDelete(c.id);
    await notifyConversationsChanged({ deletedIds: [c.id] });
    return { say: "Deleted the chat." };
  },
  async stop(_a, ctx) {
    ctx.stopSpeaking();
    chat({ op: "stop" });
    return { say: "Stopped.", quiet: true };
  },
  async voice_sleep(_a, ctx) {
    ctx.sleep();
    return { say: "Okay, I've stopped listening." };
  },
  async help(_a, ctx) {
    ctx.showHelp();
    return { say: "Here's what you can say." };
  },
  async voice_set(a, ctx) {
    return { say: await ctx.voice(str(a.what), str(a.value) || undefined) };
  },
  async voice_library(a, ctx) {
    return ctx.library(str(a.op), str(a.query) || undefined);
  },
  async undo(_a, ctx) {
    return { say: await ctx.undo() };
  },
  async repeat() {
    return { say: "There's nothing to repeat yet." };
  },
  async macro_create(_a, ctx, st) {
    return { say: ctx.macros.add(st) };
  },
  async macro_rename(a, ctx) {
    return { say: ctx.macros.rename(str(a.phrase)) };
  },
  async macro_list(_a, ctx) {
    const list = ctx.macros.list();
    return { say: list.length ? `Your custom commands: ${list.map((m) => m.phrase).join(", ")}.` : "You haven't taught me any custom commands yet. Say: when I say work mode, open VS Code and open Chrome." };
  },
  async voice_update_commands() {
    window.dispatchEvent(new CustomEvent(VOICE_UPDATE_COMMANDS));
    return { say: "Looking for new commands on this computer. The list opens in a moment." };
  },
  /** A command Omnex made for this computer: Rust checks it's an approved app or folder before opening. */
  async open_target(a) {
    const say = await invoke<string>("voice_learned_open", { target: str(a.target), editor: str(a.app) || null });
    return { say };
  },
  async macro_delete(a, ctx) {
    return { say: ctx.macros.remove(str(a.phrase)) };
  },
  async switch_model(a, ctx) {
    const statuses = await refreshProviders();
    const items: { key: string; label: string }[] = [];
    for (const p of statuses.filter((s) => s.available && !s.blockedByOffline)) {
      const models = await loadModels(p.id).catch(() => []);
      for (const m of models) if (!isEmbeddingModel(m.id)) items.push({ key: `${p.id}::${m.id}`, label: `${p.label} ${m.label} ${m.id}` });
    }
    const best = bestMatch(items, (i) => i.label, str(a.query), 0.5);
    if (!best) return { say: `I couldn't find an AI called ${quote(str(a.query))} that is ready to use.` };
    await toPage(ctx.page, "chat");
    chat({ op: "model", key: best.key });
    return { say: `Switched to ${best.label.split(" ").slice(0, 6).join(" ")}.` };
  },
  async open_chat(a) {
    const convs = (await api.conversations()).filter((c) => !c.temporary);
    const c = bestMatch(convs, (x) => x.title, str(a.query));
    if (!c) return { say: `I couldn't find a chat called ${quote(str(a.query))}.` };
    go("chat");
    await later(150);
    requestOpenConversation(c.id);
    return { say: `Opened ${quote(c.title)}.` };
  },
  async open_project(a, ctx) {
    const p = bestMatch(await workspaces.projects(), (x) => x.name, str(a.query));
    if (!p) return { say: `I couldn't find a project called ${quote(str(a.query))}.` };
    await ctx.setSetting("activeProject", p.id);
    go("projects");
    return { say: `Opened the project ${quote(p.name)}.` };
  },
  async search(a) {
    window.dispatchEvent(new CustomEvent(OPEN_PALETTE, { detail: { query: str(a.query) } }));
    return { say: `Searching for ${quote(str(a.query))}.`, quiet: true };
  },
  async press(a) {
    const p = findPressable(str(a.label));
    if (!p) return { say: `I couldn't find ${quote(str(a.label))} on screen.` };
    p.el.click();
    return { say: `Pressed ${quote(p.label)}.`, quiet: true };
  },
  async ui_press(a, ctx) {
    await toPage(ctx.page, str(a.page));
    for (const label of str(a.labels).split("|")) {
      const p = findPressable(label.trim(), true);
      if (p) {
        p.el.click();
        return { say: "Done.", quiet: true };
      }
    }
    return { say: `I couldn't find ${quote(str(a.labels).split("|")[0])} on this page.` };
  },
  async ui_type(a, ctx) {
    await toPage(ctx.page, str(a.page));
    const el = findField(str(a.field));
    if (!el) return { say: `I couldn't find the ${str(a.field).toLowerCase()} box.` };
    el.focus();
    setValue(el, str(a.text));
    return { say: "Done.", quiet: true };
  },
  async scroll(a) {
    scrollPage(str(a.direction));
    return { say: "", quiet: true };
  },
  async refresh() {
    void refreshEverything();
    return { say: "Refreshing.", quiet: true };
  },
  async mini_mode() {
    window.dispatchEvent(new CustomEvent("omnex:mini-mode"));
    return { say: "", quiet: true };
  },
  async app_command(a, ctx) {
    switch (str(a.name)) {
      case "fullscreen": window.dispatchEvent(new KeyboardEvent("keydown", { key: "F11" })); return { say: "", quiet: true };
      case "new_window": await api.windowOpen(); return { say: "Opened a new window." };
      case "quick_entry": await invoke("quick_open"); return { say: "", quiet: true };
      case "wallboard": await invoke("wallboard_open"); return { say: "Opened the wallboard." };
      case "tutorial": window.dispatchEvent(new Event(OPEN_TOUR)); return { say: "Here's the tutorial." };
      case "feedback": window.dispatchEvent(new Event(OPEN_FEEDBACK)); return { say: "Tell me what went wrong in the form." };
      case "toggle_menu": window.dispatchEvent(new KeyboardEvent("keydown", { key: "b", ctrlKey: true })); return { say: "", quiet: true };
      case "check_updates": await toPage(ctx.page, "settings"); return HANDLERS.ui_press({ labels: "Check for updates|Check now" }, { ...ctx, page: "settings" }, { action: "ui_press", args: {} });
      case "send_files_to_phone": await invoke("send_files_to_phone"); return { say: "Pick the files to send." };
      case "natural_voice": sessionStorage.setItem(INSTALLS_OPEN_KEY, "voice-kokoro"); go("installs"); return { say: "Here's the natural voice. Pick a folder and install it." };
      default: return { say: "Unknown window command." };
    }
  },
  async set_theme(a, ctx) {
    const light = a.theme === "light";
    // Redesign 2026-12: Linear Pro and Notion Workspace switch between their dark and light variants.
    const look = ctx.settings.theme === "linear" || ctx.settings.theme === "notion";
    const wasLight = look ? ["snow", "paper", "sepia"].includes(ctx.settings.themeVariant) : ctx.settings.theme === "light";
    if (look) await ctx.setSetting("themeVariant", light ? (ctx.settings.theme === "notion" ? "paper" : "snow") : ctx.settings.theme === "notion" ? "soft" : "graphite");
    else await ctx.setSetting("theme", light ? "light" : "carbon");
    return { say: light ? "Light look on." : "Dark look on.", undo: { action: "set_theme", args: { theme: wasLight ? "light" : "dark" } } };
  },
  async set_offline(a, ctx) {
    const before = ctx.settings.offlineEnabled;
    await ctx.setSetting("offlineEnabled", a.on === true);
    return { say: a.on ? "Offline mode is on. Only local AI is used." : "Offline mode is off.", undo: { action: "set_offline", args: { on: before } } };
  },
  async set_advanced(a, ctx) {
    const before = ctx.settings.advancedMode;
    await ctx.setSetting("advancedMode", a.on === true);
    return { say: a.on ? "Advanced mode on." : "Simple mode on.", undo: { action: "set_advanced", args: { on: before } } };
  },
  async run_automation(a) {
    const [defs, prompts] = await Promise.all([invoke<Def[]>("workflow_list").catch(() => [] as Def[]), invoke<SPrompt[]>("scheduled_prompts").catch(() => [] as SPrompt[])]);
    const items = [...defs.map((d) => ({ name: d.graph.name, d, p: null as SPrompt | null })), ...prompts.map((p) => ({ name: p.name, d: null as Def | null, p }))];
    const hit = bestMatch(items, (i) => i.name, str(a.query));
    if (!hit) return { say: `I couldn't find a workflow or scheduled prompt called ${quote(str(a.query))}.` };
    if (hit.d) {
      const r = await invoke<{ tasks: string[] }>("workflow_run", { input: { graph: hit.d.graph, input: hit.d.input, projectId: hit.d.projectId, model: hit.d.model, dryRun: false } });
      return { say: `Queued ${r.tasks.length} steps of ${quote(hit.name)}.` };
    }
    await invoke<string>("scheduled_prompt_run", { id: hit.p!.id });
    return { say: `Running ${quote(hit.name)} now.` };
  },
  async pause_automation() {
    await automation.set(false);
    return { say: "Automation paused.", undo: { action: "resume_automation", args: {} } };
  },
  async resume_automation() {
    await automation.set(true);
    return { say: "Automation is on." };
  },
  async automation_status() {
    const s = await automation.status();
    const c = s.counts ?? {};
    const n = (k: string) => c[k] ?? 0;
    return { say: `${s.enabled ? "Automation is on" : "Automation is paused"}: ${n("running")} running, ${n("queued")} queued, ${n("waiting") + n("needs_approval")} waiting for you.` };
  },
  async emergency_stop() {
    await automation.emergencyStop();
    return { say: "Emergency stop. Everything stopped." };
  },
  async new_note(a) {
    const text = str(a.text);
    if (!text) {
      go("notes");
      return { say: "Opened Notes." };
    }
    await invoke("note_save", { note: { id: null, title: text.split("\n")[0].slice(0, 60), body: text, items: [], pinned: false } });
    return { say: `Noted: ${quote(text.slice(0, 60))}.` };
  },
  async read_notes(_a, ctx) {
    const notes = (await invoke<NoteRow[]>("notes_list")).sort((x, y) => y.updatedAt - x.updatedAt).slice(0, 3);
    if (!notes.length) return { say: "You have no notes yet." };
    await ctx.speak(notes.map((n) => `${n.title || "Untitled"}. ${n.body.slice(0, 200)}`).join(" Next: "));
    return { say: "", quiet: true };
  },
  async delete_last_note() {
    const n = (await invoke<NoteRow[]>("notes_list")).sort((x, y) => y.updatedAt - x.updatedAt)[0];
    if (!n) return { say: "You have no notes." };
    await invoke("note_delete", { id: n.id });
    return { say: `Deleted the note ${quote(n.title || "Untitled")}.` };
  },
  async code_open_session(a) {
    const s = bestMatch((await codeCall<Snapshot>({ type: "state" })).sessions, (x) => x.title, str(a.query));
    if (!s) return { say: `I couldn't find a Code session called ${quote(str(a.query))}.` };
    openCodeSession(s.id);
    return { say: `Opened ${quote(s.title)}.` };
  },
  async code_stop(a) {
    const s = bestMatch((await codeCall<Snapshot>({ type: "state" })).sessions, (x) => x.title, str(a.query));
    if (!s) return { say: `I couldn't find a Code session called ${quote(str(a.query))}.` };
    await codeCall({ type: "stop", id: s.id });
    return { say: `Stopped ${quote(s.title)}.` };
  },
  async code_send(a) {
    const sessions = (await codeCall<Snapshot>({ type: "state" })).sessions;
    const s = str(a.query)
      ? bestMatch(sessions, (x) => x.title, str(a.query))
      : [...sessions].filter((x) => ["running", "idle", "waiting"].includes(x.status)).sort((x, y) => y.updatedAt - x.updatedAt)[0] ?? null;
    if (!s) return { say: "There's no Code session to send that to." };
    await codeCall({ type: "send", id: s.id, text: str(a.text) });
    return { say: `Sent to ${quote(s.title)}.` };
  },
  async installs_check() {
    const list = await invoke<{ id: string; installed: boolean | null }[]>("installs_status");
    const yes = list.filter((x) => x.installed === true).length;
    return { say: `${yes} of ${list.length} tools are installed. The Installs page has the details.` };
  },
  async tell_time() {
    return { say: `It's ${time(Date.now())}.` };
  },
  async tell_date() {
    return { say: `Today is ${new Date().toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}.` };
  },
  async timer(a, ctx) {
    const sec = parseDuration(str(a.duration));
    if (!sec) return { say: "How long should the timer run?" };
    return { say: ctx.timers.start(sec, str(a.label) || `${formatDuration(sec)} timer`) };
  },
  async reminder(a, ctx) {
    const sec = parseDuration(str(a.duration));
    if (!sec) return { say: "When should I remind you?" };
    return { say: ctx.timers.start(sec, "Reminder", str(a.text)) };
  },
  async timers_cancel(_a, ctx) {
    const n = ctx.timers.cancel();
    return { say: n ? `Cancelled ${n} timer${n === 1 ? "" : "s"}.` : "There are no timers running." };
  },
  async timers_status(_a, ctx) {
    return { say: ctx.timers.status() };
  },
  async calc(a) {
    const v = calculate(str(a.expr));
    return { say: v === null ? "I couldn't work that out." : `That's ${Number.isInteger(v) ? v : v.toFixed(4).replace(/0+$/, "").replace(/\.$/, "")}.` };
  },
  async convert(a) {
    const r = convertUnits(str(a.query));
    return { say: r ? `${r.text}.` : "I can't convert those units." };
  },
  async random(a) {
    if (a.kind === "coin") return { say: Math.random() < 0.5 ? "Heads." : "Tails." };
    if (a.kind === "die") return { say: `You rolled a ${1 + Math.floor(Math.random() * 6)}.` };
    const lo = Number(a.min ?? 1) || 1;
    const hi = Number(a.max ?? 100) || 100;
    const [min, max] = lo <= hi ? [lo, hi] : [hi, lo];
    return { say: `${min + Math.floor(Math.random() * (max - min + 1))}.` };
  },
  async usage_today() {
    const [sum, days] = await Promise.all([api.usageSummary(), automation.usageDaily(1).catch(() => [] as { day: string; tokens: number }[])]);
    const today = days[days.length - 1]?.tokens ?? 0;
    const b = sum.budget;
    const money = `$${b.spentUsd.toFixed(2)} spent this month${b.limitUsd ? ` of your $${b.limitUsd.toFixed(0)} budget` : ""}`;
    return { say: `Today you've used about ${today.toLocaleString()} tokens. ${money}.` };
  },
  async limit_reset(a) {
    const list = await invoke<PlanUsage[]>("plan_usage", { force: false });
    const want = str(a.provider).toLowerCase();
    const pick = want ? list.filter((p) => `${p.label} ${p.providerId}`.toLowerCase().includes(want.replace("chatgpt", "codex").split(" ")[0]) || `${p.label}`.toLowerCase().includes(want)) : list;
    const lines = pick.flatMap((p) => p.windows.filter((w) => w.resetsAt).map((w) => `${p.label} ${w.label}: ${Math.round(w.percent)}% used, resets at ${time(w.resetsAt!)}`));
    return { say: lines.length ? `${lines.slice(0, 3).join(". ")}.` : "I don't have limit times yet. Open Usage & Stats to check." };
  },
  async describe_screen(_a, ctx) {
    const heads = [...document.querySelectorAll<HTMLElement>("main.content h1, main.content h2, main.content h3")].filter((h) => visible(h)).map((h) => h.innerText.trim()).filter(Boolean).slice(0, 5);
    return { say: `You're on ${pageLabel(ctx.page)}${heads.length ? `. It shows: ${heads.join(", ")}` : ""}.` };
  },
  async greet() {
    return { say: "Hi! What can I do for you?" };
  },
  // ---- the computer ----
  async new_tab(a, ctx) {
    return pc("open_url", { url: tabUrl(str(a.target)), browser: str(a.browser) }, ctx.confirmed);
  },
  async open_website(a, ctx) {
    const url = siteUrl(str(a.target));
    if (!url) return { say: `I don't know the website ${quote(str(a.target))}.` };
    return pc("open_url", { url, browser: str(a.browser) }, ctx.confirmed);
  },
  async web_search(a, ctx) {
    return pc("open_url", { url: webSearchUrl(str(a.query), str(a.engine) || "google"), browser: str(a.browser) }, ctx.confirmed);
  },
  async open_app(a, ctx) { return pc("open_app", { name: str(a.name) }, ctx.confirmed); },
  async switch_app(a, ctx) { return pc("switch_app", { name: str(a.name) }, ctx.confirmed); },
  async window(a, ctx) { return pc("window", { op: str(a.op), name: str(a.name) }, ctx.confirmed); },
  async show_desktop(_a, ctx) { return pc("show_desktop", {}, ctx.confirmed); },
  async volume(a, ctx) { return pc("volume", { op: str(a.op), level: str(a.level) }, ctx.confirmed); },
  async media(a, ctx) { return pc("media", { op: str(a.op) }, ctx.confirmed); },
  async open_folder(a, ctx) { return pc("open_folder", { place: str(a.place) }, ctx.confirmed); },
  async open_file(a, ctx) { return pc("open_file", { name: str(a.name) }, ctx.confirmed); },
  async create_folder(a, ctx) { return pc("create_folder", { name: str(a.name), place: str(a.place) }, ctx.confirmed); },
  async press_keys(a, ctx) { return pc("press_keys", { keys: str(a.keys) }, ctx.confirmed); },
  async windows_settings(a, ctx) { return pc("windows_settings", { page: str(a.page) }, ctx.confirmed); },
  async screenshot(_a, ctx) { return pc("screenshot", {}, ctx.confirmed); },
  async power(a, ctx) { return pc("power", { op: str(a.op) }, ctx.confirmed); },
  /** Undo of a computer action (never planned by the AI; only from the Undo button or "undo that"). */
  async pc_raw(a) {
    const args = JSON.parse(str(a.args) || "{}") as Record<string, unknown>;
    return pc(str(a.kind), args, true);
  },
  // Voice models: loaded when first used (modelSlotsRun.ts).
  async model_slots(a) { return (await import("./modelSlotsRun")).runModelSlots(a); },
  // Voice Studio: the page picks the request up (now, or when it opens). "read" brings the last answer along.
  async voice_studio(a, ctx) {
    const req = studioRequest(a);
    if (!req) return { say: "Opened Voice Studio." };
    const text = req.op === "read" ? await lastAnswer() : "";
    if (req.op === "read" && !text.trim()) return { say: "There's no answer to read yet." };
    sessionStorage.setItem(STUDIO_REQUEST_KEY, JSON.stringify({ ...req, text, at: Date.now() }));
    await toPage(ctx.page, "voice");
    window.dispatchEvent(new CustomEvent(STUDIO_REQUEST_EVENT));
    return { say: req.op === "read" ? "Reading it in Voice Studio." : req.op === "lines" ? `Writing ${req.count} lines for ${req.character || "your character"} in Voice Studio.` : "Done in Voice Studio." };
  },
};

export function hasHandler(action: string): boolean {
  return action in HANDLERS || action in EXTRA;
}

/** Runs one checked step. Errors come back as a reply, so one failed step never breaks voice control. */
/** Companion: told about every step that ran (it reacts: screenshot flash, timer sign…). */
export const ranHooks: ((st: Step, r: RunResult) => void)[] = [];
export async function runStep(st: Step, ctx: RunCtx): Promise<RunResult> {
  const h = EXTRA[st.action] ?? HANDLERS[st.action];
  if (!h) return { say: `Omnex doesn't know how to ${st.action}.` };
  try {
    const r = await h(st.args, ctx, st);
    ranHooks.forEach((f) => f(st, r));
    return r;
  } catch (e) {
    return { say: `That didn't work: ${errorText(e)}` };
  }
}
