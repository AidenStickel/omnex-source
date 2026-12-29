// Hands on, the big update: its settings (raw `camera.handsPlus.*` keys, like activate.ts's; pure,
// tests/ui/handsPlusCfg.test.mjs). Every feature can be turned off; the defaults are on except where noted.
import { cameraKey } from "../settings.ts";

export type PalmStarts = "screen" | "mouse";

export interface PlusCfg {
  /** Ignore clicks while the hand moves fast, at the picture's edge, just back in view, or in a fist. */
  guard: boolean;
  /** A quick light pinch counts too. */
  soft: boolean;
  airTap: boolean;
  /** Thumb + middle finger = right-click. */
  right: boolean;
  /** Two fingers up and down = scroll (mouse mode had it; hands on screen too now). */
  scroll: boolean;
  /** Mouse mode: hold through a short loss of the hand, no jump when it comes back. */
  keep: boolean;
  /** The second hand's shapes run shortcuts while the other hand drives. */
  shortcuts: boolean;
  /** Both hands pinch together: zoom (Ctrl + wheel) and rotate. */
  zoom: boolean;
  /** Keys a rotate step presses ("" = rotate off): clockwise, counterclockwise. */
  rotCw: string;
  rotCcw: string;
  /** Your own and the library's moves. */
  moves: boolean;
  /** Open palm swipe = switch virtual desktop. */
  desktops: boolean;
  /** Four fingers held = Alt-Tab (move to pick, drop to switch). */
  altTab: boolean;
  /** The "L" held = type what you say. */
  dictate: boolean;
  /** Media: thumbs up held = play / pause, two-finger swipe = skip, an open palm turned in place = volume. */
  media: boolean;
  /** Argus suggests the right gesture when you struggle. */
  coach: boolean;
  /** Coaching out loud (otherwise in a bubble). */
  coachVoice: boolean;
  /** The gesture hints panel on screen. */
  hints: boolean;
  /** A short label when a gesture is recognized. */
  flashes: boolean;
  /** One open palm held 1 s starts hands on; which mode. */
  palmOn: boolean;
  palmStarts: PalmStarts;
  /** A fist held 1 s stops it. */
  fistOff: boolean;
  /** Snap to buttons for hands on screen's right-clicks, air taps and drag starts too. */
  snapAll: boolean;
}

export const DEFAULT_PLUS: PlusCfg = {
  guard: true,
  soft: true,
  airTap: true,
  right: true,
  scroll: true,
  keep: true,
  shortcuts: true,
  zoom: true,
  rotCw: "ctrl+r",
  rotCcw: "ctrl+shift+r",
  moves: true,
  desktops: true,
  altTab: true,
  dictate: true,
  media: true,
  coach: true,
  coachVoice: false,
  hints: true,
  flashes: true,
  palmOn: true,
  palmStarts: "screen",
  fistOff: true,
  snapAll: true,
};

export const PLUS_FLAGS = ["guard", "soft", "airTap", "right", "scroll", "keep", "shortcuts", "zoom", "moves", "desktops", "altTab", "dictate", "media", "coach", "coachVoice", "hints", "flashes", "palmOn", "fistOff", "snapAll"] as const;

const flag = (v: string | undefined, d: boolean) => (v === "1" || v === "true" ? true : v === "0" || v === "false" ? false : d);
const KEYS = /^[a-z0-9]+(\+[a-z0-9]+){0,3}$/;
const keys = (v: string | undefined, d: string) => (v === undefined ? d : v === "" || KEYS.test(v.trim().toLowerCase()) ? v.trim().toLowerCase() : d);

export const plusKey = (k: keyof PlusCfg) => cameraKey(`handsPlus.${k}`);

export function decodePlus(raw: Record<string, string | undefined>): PlusCfg {
  const d = DEFAULT_PLUS;
  const r = (k: keyof PlusCfg) => raw[plusKey(k)];
  const out = { ...d };
  for (const k of PLUS_FLAGS) out[k] = flag(r(k), d[k]);
  out.rotCw = keys(r("rotCw"), d.rotCw);
  out.rotCcw = keys(r("rotCcw"), d.rotCcw);
  out.palmStarts = r("palmStarts") === "mouse" ? "mouse" : "screen";
  return out;
}
