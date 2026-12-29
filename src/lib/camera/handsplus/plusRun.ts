// Hands on, the big update, running (main window; loaded when hands on screen or mouse mode starts). Shared by both
// modes (screenGlue.ts, mouseGlue.ts): the settings, the layer (layer.ts), doing what its events say (right-clicks,
// scrolling, zoom, Alt-Tab, volume, dictation, the gesture manager's actions for shortcuts, swipes, media and your
// moves), coaching, and the hints panel and flashes for the overlay (public/hand-screen-hints.js).
import { invoke } from "@tauri-apps/api/core";
import { api } from "../../api";
import { decodeGestures, itemOf, type GestureCfg } from "../gestureCfg";
import { routeFree } from "../gestureRun";
import { CAMERA_SETTINGS_EVENT } from "../settings";
import { decodePlus, DEFAULT_PLUS, type PlusCfg } from "./cfg";
import { handsDefault, isMove, HANDS_DEFS } from "./catalog";
import { Coach, type Trouble } from "./coach";
import { flashOf, hintLines, type Flash, type HintState } from "./hints";
import { HandsLayer, type LEv } from "./layer";
import { loadMoves, MOVES_EVENT } from "./store";
import type { Pt } from "../mouse/pointer";
import type { P3 } from "../gestures";
import { readPinch } from "../handscreen/pinch";

export let plusCfg: PlusCfg = DEFAULT_PLUS;
let gcfg: GestureCfg = { items: {} };
export const layer = new HandsLayer(DEFAULT_PLUS);
const coach = new Coach();
let flash: Flash | null = null;
let watching = false;

const apply = (raw: Record<string, string | undefined>) => {
  plusCfg = decodePlus(raw);
  layer.cfg = plusCfg;
  gcfg = decodeGestures(raw, []);
};

/** Reads the settings and moves (and keeps them fresh while it runs). */
let loaded = false;
export async function loadPlus(): Promise<PlusCfg> {
  loaded = true;
  apply(await api.settingsAll().catch(() => ({}) as Record<string, string>));
  layer.moves = loadMoves();
  if (!watching && typeof window !== "undefined") {
    watching = true;
    void import("@tauri-apps/api/event").then((ev) => ev.listen(CAMERA_SETTINGS_EVENT, () => void api.settingsAll().then(apply).catch(() => {}))).catch(() => {});
    window.addEventListener(MOVES_EVENT, () => (layer.moves = loadMoves()));
  }
  return plusCfg;
}

/** What a hands on gesture runs now (null: off, deleted, or nothing). */
export function actionFor(id: string): string | null {
  const it = itemOf(gcfg, id);
  if (!it.on || it.hidden) return null;
  const a = it.action === "" ? (handsDefault(id)?.action ?? null) : it.action;
  return a && a !== "none" ? a : null;
}

/** A gesture's name for its flash. */
const nameOf = (id: string) => (isMove(id) ? layer.moves.find((m) => `hands:move:${m.id}` === id)?.name ?? "Move" : HANDS_DEFS.find((d) => d.id === id)?.label ?? id);

const say = (text: string, voice: boolean) => void import("../botKit").then((b) => b.botLine(text, voice ? "voice" : "bubble")).catch(() => {});
const input = (op: string, at: Pt | null) => invoke("handscreen_input", { op, x: at ? Math.round(at.x) : -1, y: at ? Math.round(at.y) : -1 }).catch(() => {});

export function showFlash(t: string, at: Pt | null = null) {
  if (plusCfg.flashes) flash = flashOf(t, performance.now(), at);
}

/** Something went wrong (a refused click, a near miss): coach once it keeps happening. */
export function trouble(t: Trouble) {
  if (!plusCfg.coach) return;
  const tip = coach.note(t, performance.now());
  if (tip) say(tip, plusCfg.coachVoice);
}

/** Does what the layer's events say. `mode`: where clicks go (screen: at the hand; mouse: where the cursor is). */
export function runEvents(evs: LEv[], mode: "screen" | "mouse") {
  const at = (p: Pt) => (mode === "screen" ? p : null);
  for (const e of evs) {
    switch (e.k) {
      case "click":
        void (mode === "screen" ? input("click", e.at) : invoke("mouse_button", { button: "left", op: "click" }).catch(() => {}));
        showFlash("Click", at(e.at));
        break;
      case "right":
        void (mode === "screen" ? input(plusCfg.snapAll ? "right" : "rright", e.at) : invoke("mouse_button", { button: "right", op: "click" }).catch(() => {}));
        showFlash("Right-click", at(e.at));
        break;
      case "scroll":
        void input(`wheel:${e.lines}`, at(e.at));
        break;
      case "zoomOn":
        showFlash("Zoom");
        break;
      case "zoom":
        void input(`zoom:${e.steps}`, at(e.at));
        break;
      case "rotate": {
        const keys = e.steps > 0 ? plusCfg.rotCw : plusCfg.rotCcw;
        if (keys) for (let n = 0; n < Math.abs(e.steps); n++) void input(`keys:${keys}`, null);
        showFlash(e.steps > 0 ? "Rotate right" : "Rotate left");
        break;
      }
      case "alt":
        if (e.op === "open") void input("keydown:alt", null).then(() => input("keys:tab", null));
        else if (e.op === "next") void input("keys:tab", null);
        else if (e.op === "prev") void input("keys:shift+tab", null);
        else void input("keyup:alt", null);
        if (e.op === "open") showFlash("Alt-Tab");
        break;
      case "volume":
        void invoke("pc_action", { kind: "volume", args: { op: e.steps > 0 ? "up" : "down" }, confirmed: true }).catch(() => {});
        showFlash(e.steps > 0 ? "Volume up" : "Volume down");
        break;
      case "dictate":
        void import("./dictate").then(async (d) => {
          const msg = e.op === "start" ? await d.startDictation() : await d.stopDictation();
          if (msg) showFlash(msg);
        });
        break;
      case "trouble":
        trouble(e.t);
        break;
      case "fire": {
        const a = actionFor(e.id);
        if (!a) break;
        if (routeFree(e.id, a, (x) => void import("./act").then((m) => m.runHandsAction(x)).catch(() => {}))) showFlash(nameOf(e.id).replace(/^Second hand: /, ""));
        break;
      }
    }
  }
}

/** The overlay's hints panel and flash, in the desk's 0..1 units (`unit` turns desk pixels into them). */
export function overlayX(s: HintState, unit: (p: Pt) => Pt): { h: string[] | null; f: { t: string; x: number; y: number } | null } {
  const now = performance.now();
  if (flash && now > flash.until) flash = null;
  const f = flash ? { t: flash.t, ...(flash.at ? unit(flash.at) : { x: -1, y: -1 }) } : null;
  return { h: plusCfg.hints ? hintLines(s, plusCfg) : null, f };
}

/** Hands on turned off: Alt comes up, dictation stops and types what it heard. */
export function endPlus(mode: "screen" | "mouse") {
  runEvents(layer.end(), mode);
  flash = null;
}

/** Try-it (Camera → Gestures) while hands on is off: the gestures it would run are reported; nothing runs or clicks. */
const tryLayer = new HandsLayer(DEFAULT_PLUS);
export function tryStep(hands: P3[][], aspect: number, now: number) {
  if (!loaded) void loadPlus();
  tryLayer.cfg = plusCfg;
  tryLayer.moves = layer.moves;
  const hs = hands.filter((h) => h.length >= 21).map((h, k) => {
    const t = h as P3[] & { id?: number; predicted?: boolean };
    return { id: t.id ?? k, pts: t, predicted: !!t.predicted, pinch: readPinch(t, aspect), at: { x: 0, y: 0 } };
  });
  for (const e of tryLayer.step({ mode: "screen", hands: hs, now, aspect, closeAt: 0.24, openAt: 0.4 }).evs) if (e.k === "fire") routeFree(e.id, actionFor(e.id) ?? "none", () => {});
}
