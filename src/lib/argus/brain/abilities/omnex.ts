// Argus JARVIS brain, Task 1: Omnex, time, notes and web abilities. Each wraps a voice action or a Tauri command that
// Omnex already has (commands.ts, fastBrainCommands.ts, cameraCommands.ts, argus_mind's search and page reader).
// Pure. Tests: tests/ui/brainAbilities.test.mjs.
import { act, ext, look, NONE, schema, str, type Ability, type Args } from "../abilities.ts";
import { PAGE_IDS } from "../../../voice/commands.ts";

const s = (a: Args, k: string) => String(a[k] ?? "").trim();
/** The HUD panels Argus can show (argus/talk/morePanels.ts MORE_IDS). */
export const PANELS = ["reminders", "messages", "omnex", "pc", "music", "camera", "answers"];
const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

export const OMNEX_ABILITIES: Ability[] = [
  // Time
  act("set_timer", "Start a timer that rings when it's done.", schema([["duration", str("how long, like 5 minutes or 1 hour")], ["label", str("what it's for"), false]]),
    (a) => ({ action: "timer", args: { duration: s(a, "duration"), ...(s(a, "label") ? { label: s(a, "label") } : {}) } }), { words: ["timer", "countdown", "minutes", "ring me", "egg timer"], label: (a) => `Start a ${s(a, "duration")} timer` }),
  act("set_reminder", "Remind the owner of something after a while (a notification and Argus says it).", schema([["text", str("what to remind")], ["duration", str("how long from now, like 20 minutes")]]),
    (a) => ({ action: "reminder", args: { text: s(a, "text"), duration: s(a, "duration") } }), { words: ["remind", "reminder", "dont let me forget", "nudge me", "tell me in", "later"], label: (a) => `Remind you to ${s(a, "text")} in ${s(a, "duration")}` }),
  act("cancel_timers", "Cancel all running timers and reminders.", NONE, () => ({ action: "timers_cancel", args: {} }), { words: ["cancel the timer", "stop the timer", "cancel reminders", "no more timers"] }),
  look("timers_status", "Say how long is left on running timers and reminders.", NONE, () => "how much time is left", ["time left", "how long left", "timer status", "my timers", "time is left"], ["timers_status"]),

  // Notes
  act("save_note", "Save a note (a sentence to keep).", schema([["text", str("the note")]]), (a) => ({ action: "new_note", args: { text: s(a, "text") } }), { words: ["note", "write down", "jot", "remember to", "make a note", "add to my notes"], label: (a) => `Save a note: ${clip(s(a, "text"), 60)}` }),
  look("read_notes", "Read the newest notes aloud.", NONE, () => "read my notes", ["read my notes", "my notes"], ["read_notes"]),

  // Web
  act("web_search", "Open a web search in the browser (Google, YouTube or Bing).", schema([["query", str("what to search")], ["engine", str("search engine", ["google", "youtube", "bing"]), false]]),
    (a) => ({ action: "web_search", args: { query: s(a, "query"), ...(s(a, "engine") ? { engine: s(a, "engine") } : {}) } }), { words: ["google", "search", "look up online", "search the web", "youtube search", "bing"] }),
  act("open_website", "Open a website by name or address in the browser.", schema([["target", str("site name or address, like youtube or github.com")]]), (a) => ({ action: "open_website", args: { target: s(a, "target") } }),
    { words: ["website", "site", "go to", ".com", "browser", "chrome", "reddit", "youtube", "gmail", "netflix", "amazon", "order", "pizza"] }),
  {
    name: "web_lookup", description: "Search the web and read the top results' text (only when web lookups are allowed).", params: schema([["query", str("what to find out")]]), risk: "safe",
    words: ["news about", "latest", "online", "on the internet", "price of", "score", "who won"],
    run: async (a, ctx) => {
      const hits = await ctx.call<{ title: string; url: string; snippet: string }[]>("argus_search", { query: s(a, "query") }).catch(() => null);
      if (!hits?.length) return { ok: false, say: "The web search found nothing (or the web is off)." };
      const top = hits.slice(0, 4);
      return { ok: true, say: top.map((h) => `${h.title}: ${clip(h.snippet, 220)} (${h.url})`).join(" | "), panel: { id: "brain-answers", title: "Answers", lines: top.map((h) => clip(h.title, 70)), source: "Web search" } };
    },
  },
  {
    name: "read_web_page", description: "Read the text of a web page by its address.", params: schema([["url", str("the page address (https://…)")]]), risk: "safe",
    words: ["read this page", "what does the page say", "article"],
    run: async (a, ctx) => {
      const r = await ctx.call<{ title?: string; text?: string } | string>("argus_read_page", { url: s(a, "url") }).catch(() => null);
      const t = typeof r === "string" ? r : r?.text ?? "";
      return t ? { ok: true, say: clip(t.replace(/\s+/g, " "), 1500) } : { ok: false, say: "I couldn't read that page." };
    },
  },

  // Omnex
  act("open_omnex_page", "Open a page of Omnex (the app Argus lives in).", schema([["page", str("page id", PAGE_IDS)]]), (a) => ({ action: "open_page", args: { page: s(a, "page") } }),
    { words: ["omnex", "page", "open settings", "chat page", "code page", "library", "inbox", "notes page", "usage"] }),
  act("open_project", "Open one of the owner's projects in Omnex by name.", schema([["query", str("project name")]]), (a) => ({ action: "open_project", args: { query: s(a, "query") } }), { words: ["my project", "game project", "open project", "work on"] }),
  act("open_code_session", "Open a Code session (a coding agent's work) by its title.", schema([["query", str("session title")]]), (a) => ({ action: "code_open_session", args: { query: s(a, "query") } }), { words: ["code session", "coding agent", "the bug", "code"] }),
  act("tell_code_agent", "Send an instruction to a Code agent (the open or newest session, or one by title).", schema([["text", str("the instruction")], ["query", str("session title"), false]]),
    (a) => ({ action: "code_send", args: { text: s(a, "text"), ...(s(a, "query") ? { query: s(a, "query") } : {}) } }), { risk: "ask", words: ["tell the coding agent", "ask claude code", "have the agent", "fix the bug"] }),
  act("show_panel", "Show a HUD panel beside Argus: reminders, messages, omnex (changes), pc (details), music, camera, answers.", schema([["panel", str("which panel", PANELS)]]),
    (a) => ({ action: "argus_fast", args: { op: "panel", arg: `show|${s(a, "panel")}` } }), { covers: [], risk: "safe", words: ["show", "panel", "pc details", "my reminders", "messages", "pop up", "bring up"] }),
  act("hide_panel", "Hide a HUD panel beside Argus.", schema([["panel", str("which panel", PANELS)]]), (a) => ({ action: "argus_fast", args: { op: "panel", arg: `hide|${s(a, "panel")}` } }), { covers: [], words: ["hide", "dismiss", "close the panel"] }),
  ext("tidy_panels", "Put the HUD panels back in their columns (undo where they were dragged).", NONE, "undoable", ["tidy the panels", "reset panels", "put the panels back", "organize the panels"]),
  ext("hud_edit", "Edit the full HUD (move, resize, add and remove its pieces) or finish editing.", schema([["on", { type: "boolean", description: "true = start editing, false = done" }]]), "undoable", ["edit the hud", "move things on the hud", "rearrange the hud", "done editing"]),
  ext("hud_add", "Add something to the full HUD: clock, weather, CPU graph, calendar, notes, camera, music, reminders, messages, a website or a folder shortcut.", schema([["what", str("what to add, like the weather, a CPU graph, reddit.com or my downloads folder")]]), "undoable", ["add to the hud", "put on the hud", "pin to the hud"]),
  ext("hud_remove", "Take a piece off the full HUD (like the weather or the calendar).", schema([["what", str("which piece")]]), "undoable", ["remove from the hud", "take off the hud"]),
  ext("hud_reset", "Put the full HUD back the way it was at first.", NONE, "undoable", ["reset the hud", "default hud"]),
  act("full_hud", "Show or hide Argus's full HUD over every monitor.", schema([["op", str("on, off or toggle", ["on", "off", "toggle"])]]), (a) => ({ action: "argus_hud", args: { op: s(a, "op") } }), { words: ["hud", "heads up display", "overlay"] }),
  act("camera_power", "Turn the webcam on or off.", schema([["on", { type: "boolean", description: "true = on" }]]), (a) => ({ action: "camera", args: { op: "power", arg: a.on === false ? "off" : "on" } }), { covers: [], words: ["camera", "webcam", "watch me", "look at me"] }),
  act("hands_on_screen", "Turn hands-on-screen on or off (glowing hands that move windows with the camera).", schema([["on", { type: "boolean", description: "true = on" }]]), (a) => ({ action: "camera", args: { op: "hands", arg: a.on === false ? "off" : "on" } }), { covers: [], words: ["hands", "hand control", "hands on screen"] }),
  look("whats_new", "A quick briefing: time, reminders, what happened while away, Omnex changes, messages and alerts.", NONE, () => "whats new", ["whats new", "what did i miss", "catch me up", "anything new", "whats up", "updates", "briefing"]),
  look("omnex_status", "How Omnex is doing: sync, Claude and ChatGPT usage, what it's building.", NONE, () => "how is omnex doing", ["omnex status", "sync", "usage", "how much have i used"], ["omnex_status"]),
];
