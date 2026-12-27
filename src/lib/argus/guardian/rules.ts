// Argus Guardian, health (answer 7a): which readings deserve a word, the graphics-memory hogs (today SignalRGB held
// 3 GB of the 8 GB card and slowed the home AI 10x), the cool-down that keeps alerts from repeating, and how each
// alert is delivered under the proactivity setting. Pure: tests/ui/argusGuardian.test.mjs.
import { progKey, type GuardianCfg, type Proactivity } from "./settings.ts";
import type { GAlert, Health, Hog, Level } from "./types.ts";

/** The home AI and Omnex itself: holding graphics memory is their job, never a hog. */
const AI = /^(ollama|ollama_llama_server|llama-server|llama|lm studio|lms|lmstudio|koboldcpp|whisper-server|omnex)$/;
/** Windows parts that must never be closed. */
const SYSTEM = /^(system|idle|dwm|csrss|wininit|winlogon|lsass|services|smss|svchost|explorer|fontdrvhost|registry|memory compression)$/;
export const isProtected = (name: string) => SYSTEM.test(progKey(name)) || AI.test(progKey(name));

/** "SignalRgb.exe" → "SignalRgb". */
export const shown = (name: string) => name.replace(/\.exe$/i, "");
/** Gigabytes with one decimal ("3.0"). */
export const gb = (mb: number) => (mb / 1024).toFixed(1);
/** A total in GB without a pointless ".0" (8176 MB → "8"). */
export const gbTotal = (mb: number) => {
  const x = Math.round((mb / 1024) * 10) / 10;
  return Math.abs(x - Math.round(x)) < 0.06 ? String(Math.round(x)) : x.toFixed(1);
};
const drive = (mount: string) => mount.replace(/[\\/]+$/, "");

/** Programs holding at least `hogMb` of graphics memory, biggest first: never the home AI, the game or Windows. */
export function findHogs(h: Health, cfg: GuardianCfg): Hog[] {
  const game = h.game?.pid ?? -1;
  return h.gpuProcs
    .filter((p) => p.mb >= cfg.hogMb && p.pid !== game && !isProtected(p.name))
    .sort((a, b) => b.mb - a.mb)
    .map((p) => ({ pid: p.pid, name: p.name, mb: p.mb, allowed: cfg.allowClose.includes(progKey(p.name)) }));
}

const heat = (key: string, what: string, c: number | null, line: number): GAlert | null =>
  c === null || c < line ? null : { key, level: c >= line + 10 ? "urgent" : "warn", text: `Your ${what} is at ${Math.round(c)}°C.` };

/** Everything worth a word right now (empty = all fine). */
export function healthAlerts(h: Health, cfg: GuardianCfg): GAlert[] {
  if (!cfg.on || !cfg.health) return [];
  const out: GAlert[] = [];
  const hogs = findHogs(h, cfg);
  const g = h.gpu;
  const memPct = g?.usedMb && g.totalMb ? (g.usedMb / g.totalMb) * 100 : 0;
  if (g?.usedMb && g.totalMb && memPct >= cfg.gpuMemPct) {
    const top = hogs[0];
    const tail = top ? ` ${shown(top.name)} holds ${gb(top.mb)} GB. Say “close hogs” to free it.` : "";
    out.push({ key: "gpuMem", level: "warn", text: `Graphics memory is ${Math.round(memPct)}% full (${gb(g.usedMb)} of ${gbTotal(g.totalMb)} GB).${tail}`, hogs });
  } else {
    for (const p of hogs) out.push({ key: `hog:${progKey(p.name)}`, level: memPct >= 75 ? "warn" : "info", text: `${shown(p.name)} holds ${gb(p.mb)} GB of graphics memory, which slows the home AI.`, hogs: [p] });
  }
  const gh = g?.heatC ?? (g?.hotspotC != null ? g.hotspotC - 15 : null);
  const ga = heat("gpuHeat", "graphics card", gh, cfg.gpuTempC);
  if (ga && g?.heatC == null && g?.hotspotC != null) ga.text = `Your graphics card's hot spot is at ${Math.round(g.hotspotC)}°C.`;
  if (ga) out.push(ga);
  const ca = heat("cpuHeat", "processor", h.cpuC, cfg.cpuTempC);
  if (ca) out.push(ca);
  if (h.ramTotalMb > 0) {
    const pct = (h.ramUsedMb / h.ramTotalMb) * 100;
    if (pct >= cfg.ramPct) {
      const top = [...h.ramProcs].sort((a, b) => b.mb - a.mb)[0];
      out.push({ key: "ram", level: pct >= 97 ? "urgent" : "warn", text: `RAM is ${Math.round(pct)}% used (${gbTotal(h.ramUsedMb)} of ${gbTotal(h.ramTotalMb)} GB).${top ? ` ${shown(top.name)} uses ${gb(top.mb)} GB.` : ""}` });
    }
  }
  for (const d of h.disks) {
    if (d.totalGb > 0 && d.freeGb < cfg.diskFreeGb) out.push({ key: `disk:${d.mount}`, level: d.freeGb < 2 ? "urgent" : "warn", text: `Drive ${drive(d.mount)} has only ${d.freeGb.toFixed(1)} GB free.` });
  }
  return out;
}

const RANK: Record<Level, number> = { info: 0, warn: 1, urgent: 2 };
export const COOL_MS = 30 * 60_000;
export interface AlertState {
  seen: Record<string, { at: number; level: Level }>;
}
export const newAlertState = (): AlertState => ({ seen: {} });

/** Which alerts are news: never said, worse than before, or still true after the cool-down. Fixed ones are
 *  forgotten, so they're said at once if they come back. */
export function alertStep(st: AlertState, alerts: GAlert[], now: number, coolMs = COOL_MS): { state: AlertState; fresh: GAlert[] } {
  const seen: AlertState["seen"] = {};
  const fresh: GAlert[] = [];
  for (const a of alerts) {
    const was = st.seen[a.key];
    if (!was || RANK[a.level] > RANK[was.level] || now - was.at >= coolMs) {
      fresh.push(a);
      seen[a.key] = { at: now, level: a.level };
    } else seen[a.key] = was;
  }
  return { state: { seen }, fresh };
}

export type Delivery = "say" | "bubble" | "log" | "queue";

/** How an alert reaches the owner. Away: saved for the briefing (answer 17). "Speaks up when it matters" (default):
 *  warnings and urgent things are said, notes only logged. "Very proactive": everything is said. "Only when asked":
 *  logged, urgent things show silently. Quiet mode or quiet hours: the bubble instead of the voice. */
export function deliverHow(level: Level, pro: Proactivity, o: { quiet: boolean; away: boolean }): Delivery {
  if (o.away) return "queue";
  if (pro === "asked") return level === "urgent" ? "bubble" : "log";
  if (pro === "matters" && level === "info") return "log";
  return o.quiet ? "bubble" : "say";
}
