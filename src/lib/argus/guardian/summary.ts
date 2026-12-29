// Argus Guardian: the lines it adds to "status report" (the Talk part's report reads guardianSummary() in
// report.ts) and to "how's my PC". Pure: tests/ui/argusGuardian.test.mjs.
import { findHogs, gb, gbTotal, healthAlerts, shown } from "./rules.ts";
import type { GuardianCfg } from "./settings.ts";
import type { Health, LogEntry } from "./types.ts";

const deg = (c: number | null | undefined) => (c == null ? "" : `, ${Math.round(c)}°C`);

/** "PC: CPU 12%, 55°C; graphics card 30%, 4.0 of 8 GB, 60°C; RAM 20 of 64 GB." */
export function pcLine(h: Health): string {
  const parts: string[] = [];
  if (h.cpuLoad !== null) parts.push(`CPU ${Math.round(h.cpuLoad)}%${deg(h.cpuC)}`);
  const g = h.gpu;
  if (g) {
    const mem = g.usedMb != null && g.totalMb ? `, ${gb(g.usedMb)} of ${gbTotal(g.totalMb)} GB` : "";
    parts.push(`graphics card ${g.load != null ? `${Math.round(g.load)}%` : "load unknown"}${mem}${deg(g.heatC ?? g.hotspotC)}`);
  }
  if (h.ramTotalMb > 0) parts.push(`RAM ${gbTotal(h.ramUsedMb)} of ${gbTotal(h.ramTotalMb)} GB`);
  return parts.length ? `PC: ${parts.join("; ")}.` : "PC: no readings yet.";
}

export function summaryLines(h: Health | null, cfg: GuardianCfg, unheard: LogEntry[], pendingStartup: number): string[] {
  if (!cfg.on) return ["Guardian is off."];
  const out: string[] = [];
  if (h) {
    out.push(pcLine(h));
    const hogs = findHogs(h, cfg);
    if (hogs.length) out.push(`${hogs.map((p) => `${shown(p.name)} holds ${gb(p.mb)} GB of graphics memory`).join("; ")} (say “close hogs” to free it).`);
    for (const a of healthAlerts(h, cfg)) if (a.level !== "info" && a.key !== "gpuMem") out.push(a.text);
    if (h.game) out.push(`Playing ${h.game.name}.`);
  }
  if (pendingStartup > 0) out.push(`${pendingStartup} new startup item${pendingStartup === 1 ? " is" : "s are"} waiting for your review.`);
  const n = unheard.length;
  if (n) out.push(`${n} thing${n === 1 ? "" : "s"} logged that you haven't heard yet.`);
  return out;
}
