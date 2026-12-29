// Calibration limits fix 12: your own punch, dodge and freeze thresholds from Chapter 11 (calib/bodyLearn.ts), kept
// next to the body examples, per person and per setup, on this PC only (never synced). Boxing and freeze dance read
// them through body.ts ownThresholds.
import { personKey, SMART_KEY } from "./smart";
import type { BodyTune } from "../calib/bodyLearn";

const key = () => personKey(SMART_KEY) + ".bodyTune";
const ok = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);

export function bodyTune(): BodyTune {
  try {
    const o = JSON.parse(localStorage.getItem(key()) || "{}") as Record<string, unknown>;
    return { punchSpeed: ok(o.punchSpeed, 0.1, 10), dodgeShift: ok(o.dodgeShift, 0.05, 3), freezeMax: ok(o.freezeMax, 0.05, 5) };
  } catch {
    return {};
  }
}

export function setBodyTune(t: BodyTune) {
  try {
    localStorage.setItem(key(), JSON.stringify({ ...bodyTune(), ...t }));
  } catch {
    // private mode or full
  }
}

export function resetBodyTune() {
  try {
    localStorage.removeItem(key());
  } catch {
    // nothing saved
  }
}
