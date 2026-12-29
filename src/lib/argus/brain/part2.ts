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
import { decodeBrain } from "./settings";

type Ext = Record<string, (a: Args) => Promise<AbilityResult>>;
export interface Part2Host {
  /** A spoken yes or no. */
  confirm: (question: string) => Promise<boolean>;
  raw: Record<string, string>;
}

const IDLE_MS = 6000;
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
  return out;
}
