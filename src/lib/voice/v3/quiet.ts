// Voice extras: quiet hours (set times with no spoken replies, text only) and the panel's "Mute replies for
// 1 hour". The controller checks quietNow() before speaking. In the start-up bundle, so it stays small.
// Tests: tests/ui/voicePanelExtras.test.mjs.
export const QUIET_KEY = "device.voice.quietHours";
export interface Quiet { on: boolean; from: string; to: string }
const OFF: Quiet = { on: false, from: "22:00", to: "07:00" };
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const MUTE_KEY = "omnex.voice.muteUntil";

export function parseQuiet(raw: string | undefined | null): Quiet {
  try {
    const v = JSON.parse(raw || "{}") ?? {};
    const ok = TIME.test(v.from) && TIME.test(v.to);
    return ok ? { on: v.on === true, from: v.from, to: v.to } : { ...OFF };
  } catch {
    return { ...OFF };
  }
}

const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

/** Inside the quiet hours (they may cross midnight: 22:00–07:00). */
export function inHours(q: Quiet, now = Date.now()): boolean {
  if (!q.on || !TIME.test(q.from) || !TIME.test(q.to)) return false;
  const d = new Date(now);
  const m = d.getHours() * 60 + d.getMinutes();
  const a = mins(q.from);
  const b = mins(q.to);
  return a === b ? false : a < b ? m >= a && m < b : m >= a || m < b;
}

let hours: Quiet = { ...OFF };
let until = 0;
try {
  until = Number(globalThis.localStorage?.getItem(MUTE_KEY)) || 0;
} catch {
  until = 0;
}
const keep = () => {
  try {
    globalThis.localStorage?.setItem(MUTE_KEY, String(until));
  } catch {
    // no storage: muting lasts until Omnex closes
  }
};

export const setQuiet = (q: Quiet) => void (hours = q);
export const quietHours = () => hours;
export const mutedUntil = () => until;
export function muteFor(ms: number, now = Date.now()) {
  until = now + ms;
  keep();
}
export function unmute() {
  until = 0;
  keep();
}
// The companion's "How much it talks" slider at Silent (companion on): answers show in its bubble, never out loud.
let silentCompanion = false;
export const setSilentCompanion = (on: boolean) => void (silentCompanion = on);
// Argus's whisper mode (owner's answer 4): inside the quiet hours Argus speaks softer and shorter instead of not at all.
let hoursWhisper = false;
export const setHoursWhisper = (on: boolean) => void (hoursWhisper = on);
/** No spoken replies now (muted, inside the quiet hours unless Argus whispers then, or the companion set to Silent). */
export const quietNow = (now = Date.now()) => silentCompanion || until > now || (!hoursWhisper && inHours(hours, now));
