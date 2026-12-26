// Camera: more than one person, running (main window; loaded by the vision loop). Each frame outside games it picks
// whose hands count (the main user's, mainUser.ts), watches for a guest (guest mode) and, with face recognition set
// up, checks about once a second who the main face is (faceId.ts, only then loaded). Gestures and mouse mode are
// stopped by a gate while a guest is here (guest mode) or the person isn't one you set up (face recognition).
import type { P3 } from "../gestures";
import { setGate } from "../gestureRun";
import { countPeople, GuestWatch, MainUser, mainHands, type FBox } from "./mainUser";
import { decodePeople, DEFAULT_PEOPLE, STRICT_SHIFT, type PeopleCfg } from "./peopleCfg";

export interface PeopleView {
  mode: PeopleCfg["mode"];
  people: number;
  guest: boolean;
  /** Face recognition: who the main face is now ("" = nobody known), and how alike (0..1). */
  who: string;
  score: number;
}

let cfg: PeopleCfg = DEFAULT_PEOPLE;
const mainU = new MainUser();
const guestW = new GuestWatch();
/** Face recognition: the last person matched and when (a match counts for a few seconds). */
let known = { id: "", name: "", score: 0, at: -Infinity };
let busy = false;
let lastCheck = 0;
let view: PeopleView = { mode: cfg.mode, people: 0, guest: false, who: "", score: 0 };
const subs = new Set<(v: PeopleView) => void>();
const KNOWN_MS = 4000;

export const peopleView = () => view;
export function onPeople(f: (v: PeopleView) => void): () => void {
  subs.add(f);
  f(view);
  return () => void subs.delete(f);
}
function publish(p: Partial<PeopleView>) {
  const next = { ...view, ...p };
  if ((Object.keys(p) as (keyof PeopleView)[]).every((k) => view[k] === next[k])) return;
  view = next;
  subs.forEach((f) => f(view));
}

async function setGuest(on: boolean) {
  const g = on ? cfg.guestBot : "";
  const [{ setGuestTalk }, { tell }] = await Promise.all([import("../../companion/talk"), import("../../companion/cmdKit")]);
  setGuestTalk(g);
  tell("guest", g);
  if (on && g === "polite") tell("say", "Oh, hi! I'll keep it down.");
  publish({ guest: on });
}

export function applyPeople(raw: Record<string, string | undefined>) {
  const before = cfg.mode;
  cfg = decodePeople(raw);
  if (before === "guest" && cfg.mode !== "guest" && guestW.guest) void setGuest(false);
  if (cfg.mode !== "guest") guestW.reset();
  if (cfg.mode !== "recognize") known = { id: "", name: "", score: 0, at: -Infinity };
  publish({ mode: cfg.mode });
  setGate("people", cfg.mode === "anyone" || cfg.mode === "lock" ? null : () => !blocked(Date.now()));
}

export const peopleCfg = () => cfg;
/** The camera must look for faces (every mode but "anyone"). */
export const facesNeeded = () => cfg.mode !== "anyone";
const knownNow = (now: number) => !!known.id && now - known.at < KNOWN_MS;

/** Nothing may steer now: a guest is here (guest mode) or the main face isn't someone you set up. */
export function blocked(now = Date.now()): boolean {
  if (cfg.mode === "guest") return guestW.guest;
  if (cfg.mode === "recognize") return !knownNow(now);
  return false;
}

/** One frame outside games: the hands that count (the main user's, biggest first). */
export function peopleStep(hands: P3[][], faces: FBox[], video: HTMLVideoElement | null, now: number): P3[][] {
  if (cfg.mode === "anyone") return hands;
  const people = countPeople(faces);
  const main = mainU.update(faces, now);
  if (cfg.mode === "guest") {
    const ev = guestW.update(people, now);
    if (ev) void setGuest(ev === "arrive");
  }
  if (cfg.mode === "recognize" && main && video && !busy && now - lastCheck >= 1000) {
    busy = true;
    lastCheck = now;
    const box = { x: main.x, y: main.y, w: main.w, h: main.h };
    void import("./faceId")
      .then((f) => f.recognize(video, box, STRICT_SHIFT[cfg.strict]))
      .then((r) => {
        if (r?.best) known = { id: r.best.id, name: r.best.name, score: r.best.score, at: Date.now() };
        publish({ who: knownNow(Date.now()) ? known.name : "", score: r?.scores[0]?.score ?? 0 });
      })
      .catch(() => {})
      .finally(() => void (busy = false));
  }
  publish({ people, who: cfg.mode === "recognize" && knownNow(now) ? known.name : "" });
  return mainHands(hands, main, faces);
}

/** Whether to greet someone who just sat down, and by what name. With face recognition only people you set up are
 *  greeted (by name when that's on); otherwise everyone, as before. */
export async function greetWho(video: HTMLVideoElement | null, faces: FBox[]): Promise<{ ok: boolean; name: string }> {
  if (cfg.mode !== "recognize") return { ok: true, name: "" };
  const main = mainU.update(faces, Date.now());
  if (!main || !video) return { ok: false, name: "" };
  const r = await import("./faceId").then((f) => f.recognize(video, main, STRICT_SHIFT[cfg.strict])).catch(() => null);
  if (!r?.best) return { ok: false, name: "" };
  known = { id: r.best.id, name: r.best.name, score: r.best.score, at: Date.now() };
  return { ok: true, name: cfg.greetName ? r.best.name : "" };
}
