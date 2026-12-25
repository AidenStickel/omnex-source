// N206: Home AI on every device. Plain helpers for the Connections card (src-tauri/src/home_queue.rs).

export interface HomeLimits { slots: number; perDeviceOpen: number; perDeviceHour: number }
export interface HomeQueueView { limits: HomeLimits; running: string[]; waiting: string[]; answerSeconds: number }

/** Phone ids are long ("phone-1b2c…"); show a short one. */
export function deviceLabel(id: string): string {
  if (id.startsWith("phone-")) return `Phone ${id.slice(6, 10)}`;
  return id.length > 24 ? `${id.slice(0, 24)}…` : id;
}

/** One line: who is being answered and who waits. */
export function queueSummary(v: HomeQueueView): string {
  if (!v.running.length && !v.waiting.length) return "Nobody is waiting. Devices ask through the live link or the sync server.";
  const now = v.running.length ? `Answering ${v.running.map(deviceLabel).join(", ")}` : "Nothing answering";
  const wait = v.waiting.length ? `${v.waiting.length} waiting (${v.waiting.map(deviceLabel).join(", ")})` : "nobody waiting";
  return `${now} · ${wait} · answers take about ${v.answerSeconds} s`;
}

/** Limits from the form, kept in the ranges the PC accepts. */
export function cleanLimits(f: { slots: string | number; perDeviceOpen: string | number; perDeviceHour: string | number }): HomeLimits {
  const n = (v: string | number, lo: number, hi: number, d: number) => {
    const x = Math.round(Number(v));
    return Number.isFinite(x) && String(v).trim() !== "" ? Math.min(hi, Math.max(lo, x)) : d;
  };
  return { slots: n(f.slots, 1, 4, 1), perDeviceOpen: n(f.perDeviceOpen, 1, 10, 2), perDeviceHour: n(f.perDeviceHour, 1, 1000, 60) };
}
