// Argus brain part 2: the running part (plan 2026-12-29-argus-brain-part2.md). Hands the part 2 abilities their
// Omnex code (`ctx.ext` handlers): the screen (Rust argus_do + Argus Hands), and what later tasks add. Loaded with the
// brain (take.ts, itself lazy), never at start-up. The Hands banner (Esc / corner / "stop" stop it) shows while
// Argus works on screen and goes away a few seconds after the last step.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { HUD_ACTION_EVENT } from "../talk/hud";
import type { AbilityResult, Args } from "./abilities";
import type { Obs } from "../hands/plan";
import { handsLive } from "../hands/live";
import { screenOps, type ScreenDeps, type ScreenOps } from "./screen";
import { visionOps, type FoundPoint, type LookAnswer } from "./vision";
import { WEB_OPS, webOps } from "./web";
import { FILE_OPS, filesOps, type Listing } from "./files";
import { AWARE_OPS, awareNote, awareOps, glanceDue, type Glance } from "./aware";
import { POINT_OPS, pointOps } from "./point";
import { pointHistory } from "../../camera/handscreen/pointed";
import { WATCH_OPS, watchOps, type Watched } from "./watch";
import { parseSkills, SKILLS_KEY, type SkillStep } from "./skills";
import { installedHint, keysHint, tidyApps } from "./appHints";
import { decodeBrain } from "./settings";

type Ext = Record<string, (a: Args) => Promise<AbilityResult>>;
export interface Part2Host {
  /** A spoken yes or no. */
  confirm: (question: string) => Promise<boolean>;
  raw: Record<string, string>;
}

const IDLE_MS = 6000;
/** Watched steps waiting for their name between "that's it" and "call it …". */
const watchHold: { steps: SkillStep[] | null } = { steps: null };
let idle = 0;
let live: ScreenOps | null = null;
const errText = (e: unknown) => (typeof e === "string" ? e : e instanceof Error ? e.message : String(e));

const look = (question: string, whole: boolean) => invoke<LookAnswer>("argus_do", { op: "look", args: { question, area: whole ? "screen" : "window" } });
const find = (what: string) => invoke<FoundPoint>("argus_do", { op: "find", args: { what } });

function screenDeps(h: Part2Host, vision: boolean): ScreenDeps {
  return {
    find: vision ? (what) => find(what).catch(() => null) : undefined,
    observe: (window) => invoke<Obs>("argus_do", { op: "observe", args: { window: window ?? "" } }),
    act: (act) => invoke<string>("argus_hands_act", { act }),
    begin: async (label) => {
      handsLive.working = true;
      await invoke("argus_hands_begin", { label });
    },
    end: async () => {
      handsLive.working = false;
      await invoke("argus_hands_end").catch(() => {});
    },
    focus: (name) => invoke<{ title: string }>("argus_do", { op: "focus", args: { name } }),
    confirm: h.confirm,
    sleep: (ms) => new Promise((r) => window.setTimeout(r, ms)),
    touched: () => {
      window.clearTimeout(idle);
      idle = window.setTimeout(() => void live?.close(), IDLE_MS);
    },
  };
}

// ---------- the Stop button on the steps panel (Task 3) ----------
let stopAt = 0;
let listening = false;
/** The steps panel's Stop button: the action it sends. */
export const STOP_ACTION = "act:brainstop";
/** Listens for the steps panel's Stop button (once). */
export function startPart2(): void {
  if (listening) return;
  listening = true;
  void listen<{ action?: string }>(HUD_ACTION_EVENT, (e) => {
    if (e.payload?.action !== STOP_ACTION) return;
    stopAt = Date.now();
    void invoke("argus_hands_stop", { reason: "button" }).catch(() => {});
  }).catch(() => (listening = false));
}
/** True when Stop was pressed after `since` (the request started then). */
export const stoppedSince = (since: number) => stopAt >= since;

/** An ext handler that turns a thrown error (Rust said no, Hands stopped) into a failed step in words. */
const safe = (f: (a: Args) => Promise<AbilityResult>) => (a: Args) => f(a).catch((e): AbilityResult => ({ ok: false, say: errText(e) }));

/** The part 2 ability handlers for one request. */
export function part2Ext(h: Part2Host): Ext {
  const s = decodeBrain(h.raw);
  const out: Ext = {};
  if (s.screen) {
    void live?.close();
    live = screenOps({ ...screenDeps(h, s.vision), realWorld: s.realWorld });
    for (const k of ["screen_elements", "click_element", "type_text", "press_keys", "scroll_screen", "focus_window"] as const) out[k] = safe(live[k]);
  } else {
    const off = async (): Promise<AbilityResult> => ({ ok: false, say: "Using the screen is off (Companion → Argus → talk → Use my screen)." });
    for (const k of ["screen_elements", "click_element", "type_text", "press_keys", "scroll_screen", "focus_window"]) out[k] = off;
  }
  const v = visionOps({ look, find }, s.vision);
  out.look_at_screen = safe(v.look_at_screen);
  out.find_on_screen = safe(v.find_on_screen);
  // Task 4: websites in the owner's signed-in Chrome, and the accounts he named.
  const w = webOps({
    web: (op, args) => invoke<Record<string, unknown>>("argus_do", { op: `web.${op}`, args }),
    confirm: h.confirm,
    steam: async (what, name) => void (await invoke("argus_do", { op: "steam", args: { what, name } })),
    sleep: (ms) => new Promise((r) => window.setTimeout(r, ms)),
    now: () => new Date(),
  });
  for (const k of WEB_OPS) out[k] = safe(w[k]);
  // Task 5: files with undo (Recycle Bin only).
  const files = <T>(op: string, args: Record<string, unknown>) => invoke<T>("argus_do", { op: `files.${op}`, args });
  const f = filesOps({
    list: (folder) => files<Listing>("list", { folder }),
    move: (pairs) => files("move", { pairs }),
    recycle: (paths) => files("recycle", { paths }),
    restore: async (paths) => void (await files("restore", { paths })),
  });
  for (const k of FILE_OPS) out[k] = safe(f[k]);
  // Task 6: the clipboard, the selected text and recent files.
  const aw = awareOps({
    clipboard: async () => (await invoke<{ text: string }>("argus_do", { op: "aware.clipboard" })).text,
    selection: async () => (await invoke<{ text: string }>("argus_do", { op: "aware.selection" })).text,
    recent: async (n) => (await invoke<{ files: string[] }>("argus_do", { op: "aware.recent", args: { n } })).files,
  });
  for (const k of AWARE_OPS) out[k] = safe(aw[k]);
  // Task 7: pointing + voice (the hand on camera, else the mouse cursor).
  const p = pointOps({ history: pointHistory, now: () => Date.now(), point: (op, args) => invoke<Record<string, unknown>>("argus_do", { op: `point.${op}`, args }) });
  for (const k of POINT_OPS) out[k] = safe(p[k]);
  // Task 8: watch and learn (saved with part 1's skills; the settings API, never the database directly).
  const wt = watchOps({
    start: async () => void (await invoke("argus_do", { op: "watch.start" })),
    finish: () => invoke<{ steps: Watched[]; skipped: number }>("argus_do", { op: "watch.finish" }),
    skills: async () => parseSkills((await invoke<Record<string, string>>("settings_get_all").catch(() => ({} as Record<string, string>)))[SKILLS_KEY]),
    save: async (list) => void (await invoke("settings_set", { key: SKILLS_KEY, value: JSON.stringify(list) })),
    now: () => Date.now(),
    hold: watchHold,
  });
  for (const k of WATCH_OPS) out[k] = safe(wt[k]);
  return out;
}

// ---------- the light, always-on screen summary (Task 6) ----------
const GLANCE_MS = 8000;
let glance: Glance | null = null;
let glancing = 0;
async function glanceTick() {
  const front = await invoke<{ title?: string } | null>("argus_do", { op: "aware.front" }).catch(() => null);
  if (typeof front?.title !== "string" || !front.title) return void (glance = null);
  if (!glanceDue(glance, front.title, Date.now())) return;
  const g = await invoke<(Partial<Glance> & { skipped?: boolean }) | null>("argus_do", { op: "aware.glance" }).catch(() => null);
  glance = g && !g.skipped && typeof g.title === "string" ? { title: g.title, exe: String(g.exe ?? ""), names: Array.isArray(g.names) ? g.names : [], uac: !!g.uac, at: Date.now() } : null;
}
/** Starts (or stops) the summary: every 8 s, a new window title or a 30 s old reading is read again. */
export function glanceOn(on: boolean): void {
  if (!on) return void (window.clearInterval(glancing), (glancing = 0), (glance = null));
  if (glancing) return;
  glancing = window.setInterval(() => void glanceTick(), GLANCE_MS);
  void glanceTick();
}

// ---------- app hints (Task 9): installed apps (read once) and the front app's shortcuts ----------
let apps: string[] | null = null;
function installed(): string[] {
  if (!apps) {
    apps = [];
    void invoke<string[]>("argus_do", { op: "apps" })
      .then((n) => void (apps = tidyApps(Array.isArray(n) ? n : [])))
      .catch(() => void (apps = null));
  }
  return apps;
}

/** What Argus notices for this request (screen summary, clipboard, app hints), for the note next to the owner's
 *  words (never the system prompt). */
export async function part2Note(raw: Record<string, string>, said: string): Promise<string> {
  const s = decodeBrain(raw);
  glanceOn(s.glance);
  const hints = [installedHint(said, installed())];
  if (s.screen) hints.push(keysHint(glance?.exe ?? (await invoke<{ exe?: string } | null>("argus_do", { op: "aware.front" }).then((r) => r?.exe ?? "", () => ""))));
  if (!s.glance) return hints.filter(Boolean).join("\n");
  const clip = await invoke<{ text?: string } | null>("argus_do", { op: "aware.clipboard" }).then((r) => r?.text ?? "", () => "");
  return [awareNote(glance, clip, Date.now()), ...hints].filter(Boolean).join("\n");
}
