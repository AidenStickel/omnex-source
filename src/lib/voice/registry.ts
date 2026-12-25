// Voice control: what each action does in the app. One place, so voice (and the command palette) can
// drive pages, chats, settings, automation, notes, Code and anything visible on screen.
// The action list and its rules live in commands.ts; add the handler for a new action here.
import { invoke } from "@tauri-apps/api/core";
import { api, automation, errorText, NAVIGATE, requestOpenConversation, workspaces } from "../api";
import { codeCall, openCodeSession, type Snapshot } from "../code";
import { isEmbeddingModel, loadModels, refreshProviders } from "../providers";
import { refreshEverything } from "../../components/RefreshButton";
import type { Settings } from "../settings";
import { pageLabel, type Step } from "./commands";
import { OPEN_PALETTE, VOICE_CHAT, type VoiceChatOp } from "./events";
import { bestMatch } from "./text";

export interface RunCtx {
  page: string;
  settings: Settings;
  setSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => Promise<void>;
  /** Reads text aloud with the chosen voice; resolves when done (or stopped). */
  speak: (text: string) => Promise<void>;
  stopSpeaking: () => void;
  /** Stop listening after this command. */
  sleep: () => void;
  showHelp: () => void;
}

export interface RunResult {
  /** A short reply, shown and (unless quiet) spoken. */
  say: string;
  quiet?: boolean;
  /** A message went to the AI: wait for its answer and read it aloud. */
  follow?: boolean;
}

/** Roots that belong to voice control itself: never pressed, typed into or read. */
export const VOICE_ROOT = "[data-voice-ui]";

const later = (ms: number) => new Promise((r) => window.setTimeout(r, ms));
const go = (page: string) => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: page }));
const chat = (d: VoiceChatOp) => window.dispatchEvent(new CustomEvent(VOICE_CHAT, { detail: d }));
const quote = (s: string) => `“${s}”`;

async function toChat(page: string) {
  if (page !== "chat") {
    go("chat");
    await later(250);
  }
}

/** The last finished answer in the open chat ("" when there is none). */
export function lastAnswer(): Promise<string> {
  return new Promise((res) => {
    const t = window.setTimeout(() => res(""), 300);
    chat({ op: "last", reply: (text) => { window.clearTimeout(t); res(text); } });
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

function findPressable(label: string): { el: HTMLElement; label: string } | null {
  return bestMatch(pressables(), (p) => p.label, label, 0.6);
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

function typeInto(text: string): boolean {
  let el = lastEditable && lastEditable.isConnected && visible(lastEditable) ? lastEditable : null;
  el ??= document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]');
  if (!el || !visible(el)) return false;
  el.focus();
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    const set = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    const v = el.value;
    const next = v && !/\s$/.test(v) ? `${v} ${text}` : v + text;
    set?.call(el, next);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  } else document.execCommand("insertText", false, text);
  return true;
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

// ---------- the actions ----------

interface Def { graph: { name: string }; input: string; projectId: string; model: string }
interface SPrompt { id: string; name: string }

type Handler = (args: Step["args"], ctx: RunCtx) => Promise<RunResult>;
const str = (v: unknown) => (typeof v === "string" ? v : "");

const HANDLERS: Record<string, Handler> = {
  async open_page(a, ctx) {
    const page = str(a.page);
    if (page === "developer" && !ctx.settings.devMode) return { say: "Developer tools need developer mode: tap the version in Settings seven times." };
    go(page);
    return { say: `Opening ${pageLabel(page)}.` };
  },
  async new_chat(a) {
    go("chat");
    await later(200);
    requestOpenConversation(null);
    const text = str(a.text);
    if (!text) return { say: "New chat." };
    await later(400);
    chat({ op: "send", text });
    return { say: "New chat. Asking now.", follow: true };
  },
  async send_message(a, ctx) {
    await toChat(ctx.page);
    const text = str(a.text);
    chat({ op: "send", text: text || undefined });
    return { say: text ? "Asking." : "Sent.", follow: true };
  },
  async type_text(a) {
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
    return { say: "You can say: open settings, new chat, ask a question, read the last answer, switch to Claude, dark mode, take a note, or click a button by its name." };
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
    await toChat(ctx.page);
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
  async set_theme(a, ctx) {
    const light = a.theme === "light";
    await ctx.setSetting("theme", light ? "light" : "carbon");
    return { say: light ? "Light look on." : "Dark look on." };
  },
  async set_offline(a, ctx) {
    await ctx.setSetting("offlineEnabled", a.on === true);
    return { say: a.on ? "Offline mode is on. Only local AI is used." : "Offline mode is off." };
  },
  async set_advanced(a, ctx) {
    await ctx.setSetting("advancedMode", a.on === true);
    return { say: a.on ? "Advanced mode on." : "Simple mode on." };
  },
  async run_automation(a) {
    const [defs, prompts] = await Promise.all([invoke<Def[]>("workflow_list").catch(() => [] as Def[]), invoke<SPrompt[]>("scheduled_prompts").catch(() => [] as SPrompt[])]);
    const items = [...defs.map((d) => ({ name: d.graph.name, d, p: null as SPrompt | null })), ...prompts.map((p) => ({ name: p.name, d: null as Def | null, p }))];
    const hit = bestMatch(items, (i) => i.name, str(a.query));
    if (!hit) return { say: `I couldn't find a workflow or scheduled prompt called ${quote(str(a.query))}.` };
    if (hit.d) {
      const r = await invoke<{ tasks: string[] }>("workflow_run", { input: { graph: hit.d.graph, input: hit.d.input, projectId: hit.d.projectId, model: hit.d.model, dryRun: false } });
      return { say: `Queued ${r.tasks.length} steps of ${quote(hit.name)}. They run in Automation.` };
    }
    await invoke<string>("scheduled_prompt_run", { id: hit.p!.id });
    return { say: `Running ${quote(hit.name)} now.` };
  },
  async pause_automation() {
    await automation.set(false);
    return { say: "Automation paused." };
  },
  async emergency_stop() {
    await automation.emergencyStop();
    return { say: "Emergency stop. Everything stopped." };
  },
  async new_note(a) {
    const text = str(a.text);
    if (!text) {
      go("notes");
      return { say: "Opening Notes." };
    }
    await invoke("note_save", { note: { id: null, title: text.split("\n")[0].slice(0, 60), body: text, items: [], pinned: false } });
    return { say: "Note saved." };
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
  async press(a) {
    const p = findPressable(str(a.label));
    if (!p) return { say: `I couldn't find ${quote(str(a.label))} on screen.` };
    p.el.click();
    return { say: `Pressed ${quote(p.label)}.`, quiet: true };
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
};

export function hasHandler(action: string): boolean {
  return action in HANDLERS;
}

/** Runs one checked step. Errors come back as a reply, so one failed step never breaks voice control. */
export async function runStep(st: Step, ctx: RunCtx): Promise<RunResult> {
  const h = HANDLERS[st.action];
  if (!h) return { say: `Omnex doesn't know how to ${st.action}.` };
  try {
    return await h(st.args, ctx);
  } catch (e) {
    return { say: `That didn't work: ${errorText(e)}` };
  }
}
