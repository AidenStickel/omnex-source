// Pill Tabs Home (Clean Slate A): the pure parts of the Home screen: the four suggestions, the "Tonight" list from
// scheduled prompts, the "Waiting for you" tags and the "This PC" meters. Tests: tests/ui/pillHome.test.mjs.
import type { Page } from "../components/Sidebar";

export interface When { every: "daily" | "weekdays" | "weekly"; at: string; weekday: number }
export interface Scheduled { name: string; when: When; enabled: boolean }

/** The next time a schedule runs after `now` (null when its time can't be read). */
export function nextRun(w: When, now: Date): Date | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(w.at.trim());
  if (!m) return null;
  for (let d = 0; d < 8; d++) {
    const t = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, Number(m[1]), Number(m[2]));
    if (t <= now) continue;
    const day = t.getDay();
    if (w.every === "weekdays" && (day === 0 || day === 6)) continue;
    if (w.every === "weekly" && day !== w.weekday) continue;
    return t;
  }
  return null;
}

export const clock = (d: Date) => d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** "Tonight": what runs in the next 24 hours, soonest first. */
export function tonight(list: Scheduled[], now: Date, n = 3): { at: Date; name: string }[] {
  const day = now.getTime() + 24 * 3600_000;
  return list
    .filter((s) => s.enabled)
    .map((s) => ({ at: nextRun(s.when, now), name: s.name }))
    .filter((x): x is { at: Date; name: string } => !!x.at && x.at.getTime() <= day)
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(0, n);
}

/** The short tag in front of a "Waiting for you" row. */
export function kindTag(kind: string): string {
  if (kind.startsWith("agent")) return "CODE";
  if (kind.startsWith("chrome")) return "BROWSER";
  if (kind.startsWith("usage") || ["pace", "spike", "budget", "reset"].includes(kind)) return "USAGE";
  if (kind === "task" || kind === "scheduled") return "QUEUE";
  if (kind === "models") return "AI";
  if (kind === "server" || kind === "sync" || kind === "heat") return "SYSTEM";
  if (kind === "update") return "UPDATE";
  if (kind === "auto" || kind === "auto_needs") return "WORKER";
  return "OMNEX";
}

export const ago = (ms: number, now = Date.now()) => {
  const s = Math.max(0, (now - ms) / 1000);
  return s < 90 ? "now" : s < 3600 ? `${Math.round(s / 60)} min` : s < 86400 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 86400)} d`;
};

export interface Hw { cpu: number; memUsed: number; memTotal: number; cpuTempC: number | null; gpus: { name: string; load: number | null; usedMb: number | null; totalMb: number | null; heatC: number | null }[] }
export interface PcRow { label: string; pct: number; value: string; warn: boolean }

/** "This PC": GPU, VRAM, RAM and CPU as meters (the rows the computer can read). */
export function pcRows(hw: Hw | null): PcRow[] {
  if (!hw) return [];
  const out: PcRow[] = [];
  const gpu = hw.gpus?.[0];
  if (gpu?.load != null) out.push({ label: "GPU", pct: gpu.load, value: gpu.heatC != null ? `${Math.round(gpu.heatC)} °C` : `${Math.round(gpu.load)}%`, warn: gpu.load > 90 });
  if (gpu?.usedMb != null && gpu.totalMb) out.push({ label: "VRAM", pct: (gpu.usedMb / gpu.totalMb) * 100, value: `${(gpu.usedMb / 1024).toFixed(1)} / ${Math.round(gpu.totalMb / 1024)} GB`, warn: gpu.usedMb / gpu.totalMb > 0.9 });
  if (hw.memTotal > 0) out.push({ label: "RAM", pct: (hw.memUsed / hw.memTotal) * 100, value: `${Math.round(hw.memUsed / 1024 ** 3)} / ${Math.round(hw.memTotal / 1024 ** 3)} GB`, warn: hw.memUsed / hw.memTotal > 0.9 });
  out.push({ label: "CPU", pct: hw.cpu, value: hw.cpuTempC != null ? `${Math.round(hw.cpuTempC)} °C` : `${Math.round(hw.cpu)}%`, warn: hw.cpu > 90 });
  return out.map((r) => ({ ...r, pct: Math.max(0, Math.min(100, r.pct)) }));
}

export interface Suggestion { icon: string; title: string; sub: string; page: Page; tab?: string; chat?: string }

/** Four suggestions from what Omnex already knows, with steady fallbacks so there are always four. */
export function suggestions(o: { lastChat?: { id: string; title: string } | null; needsYou?: number; firstTask?: string; next?: { name: string; at: Date } | null; news?: boolean; version?: string }): Suggestion[] {
  const out: Suggestion[] = [];
  if (o.lastChat) out.push({ icon: "chat", title: `Continue “${o.lastChat.title.slice(0, 32) || "your last chat"}”`, sub: "Chat · where you left off", page: "chat", chat: o.lastChat.id });
  if (o.needsYou && o.firstTask) out.push({ icon: "code", title: `Review “${o.firstTask.slice(0, 32)}”`, sub: `Code · needs you${o.needsYou > 1 ? ` · ${o.needsYou - 1} more` : ""}`, page: "automation" });
  else if (o.needsYou) out.push({ icon: "code", title: `${o.needsYou} task${o.needsYou === 1 ? "" : "s"} need${o.needsYou === 1 ? "s" : ""} you`, sub: "Code · queue and autopilot", page: "automation" });
  if (o.next) out.push({ icon: "moon", title: `Run “${o.next.name.slice(0, 32)}”`, sub: `Code · scheduled ${clock(o.next.at)}`, page: "schedules" });
  out.push({ icon: "hand", title: "Practice a gesture", sub: "Camera · guided drill", page: "camera", tab: "hub:practice" });
  if (o.news) out.push({ icon: "news", title: "See what's new", sub: `What's New${o.version ? ` · ${o.version}` : ""}`, page: "whatsnew" });
  const more: Suggestion[] = [
    { icon: "cap", title: "Continue a lesson", sub: "Argus · lessons", page: "companion" },
    { icon: "ai", title: "Best models for this PC", sub: "AI · one press", page: "models" },
    { icon: "moon", title: "Plan tonight", sub: "Code · schedules", page: "schedules" },
  ];
  for (const m of more) if (out.length < 4) out.push(m);
  return out.slice(0, 4);
}
