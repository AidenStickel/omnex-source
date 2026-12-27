// Argus Control: "pulse with Argus's voice" (optional, off by default). While Argus speaks, SignalRGB's global
// brightness follows the speaking level (speechMeter.ts), from the floor up to the brightness before it spoke,
// then goes back. Needs SignalRGB's local API: without it nothing happens. At most ~8 changes a second, and only
// when the change is big enough to see. Tests: tests/ui/argusControl.test.mjs.
import type { Invoke } from "./signalrgb.ts";

/** The brightness for a speaking level 0..1, between `floor` and `base` percent. */
export function pulseLevel(level: number, floor: number, base: number): number {
  const l = Math.max(0, Math.min(1, level));
  const top = Math.max(floor, base);
  return Math.round(floor + (top - floor) * Math.min(1, l * 1.6));
}

export interface PulseDeps {
  invoke: Invoke;
  port: number;
  floor: number;
  isSpeaking: () => boolean;
  level: () => number;
}

let timer: ReturnType<typeof setInterval> | null = null;

/** One step of the loop (exported for the tests): returns the new loop state. */
export async function pulseTick(d: PulseDeps, st: { base: number | null; last: number; noApi: boolean }) {
  const speaking = d.isSpeaking();
  if (speaking && st.base === null && !st.noApi) {
    const v = await d.invoke<{ data?: { attributes?: { global_brightness?: number } } }>("argus_rgb", { op: "state", port: d.port }).catch(() => null);
    const b = v?.data?.attributes?.global_brightness;
    if (typeof b !== "number") return { ...st, noApi: true };
    return { base: b, last: b, noApi: false };
  }
  if (speaking && st.base !== null) {
    const b = pulseLevel(d.level(), d.floor, st.base);
    if (Math.abs(b - st.last) < 4) return st;
    await d.invoke("argus_rgb", { op: "brightness", value: b, port: d.port }).catch(() => {});
    return { ...st, last: b };
  }
  if (!speaking && st.base !== null) {
    await d.invoke("argus_rgb", { op: "brightness", value: st.base, port: d.port }).catch(() => {});
    return { base: null, last: 0, noApi: false };
  }
  // No API during this line: wait for the next line to try again.
  return speaking ? st : { base: null, last: 0, noApi: false };
}

export function startPulse(d: PulseDeps) {
  stopPulse();
  let st = { base: null as number | null, last: 0, noApi: false };
  let busy = false;
  timer = setInterval(() => {
    if (busy) return;
    busy = true;
    void pulseTick(d, st).then((n) => void (st = n)).finally(() => void (busy = false));
  }, 120);
}

export function stopPulse() {
  if (timer) clearInterval(timer);
  timer = null;
}

export const pulsing = () => timer !== null;
