// Argus Guardian, gaming performance watch (answer 12): a game counts once it shows in two readings in a row (a
// game is a program from a launcher's game folder: Steam, Epic, Riot, EA, GOG, Ubisoft, Xbox, Battle.net; the Rust
// side finds it). While it runs: heat that makes the card or processor slow down (throttling), graphics memory
// nearly full (stutters), and a program that wasn't running when the game started taking the processor or graphics
// memory (two readings in a row). When it closes: a one-line wrap-up for the log. Pure: tests/ui/argusGuardian.test.mjs.
import { gb, shown } from "./rules.ts";
import { progKey, type GuardianCfg } from "./settings.ts";
import type { GAlert, Health } from "./types.ts";

const HOG_CPU = 25;
const HOG_MB = 500;
const MEM_FULL = 95;

const duration = (ms: number) => {
  const m = Math.max(1, Math.round(ms / 60_000));
  return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`;
};

export class GameWatch {
  /** The game being played (after two readings), or null. */
  playing: string | null = null;
  private seen = 0;
  private gone = 0;
  private startAt = 0;
  private gamePid = -1;
  private base = new Set<string>();
  private hogTicks: Record<string, number> = {};
  private peakHeat: number | null = null;
  private peakMem = 0;

  step(h: Health, cfg: GuardianCfg, now: number): { events: ("start" | "stop")[]; alerts: GAlert[]; wrap?: string } {
    const events: ("start" | "stop")[] = [];
    if (h.game) {
      this.gone = 0;
      this.seen += 1;
      if (!this.playing && this.seen >= 2) {
        this.playing = h.game.name;
        this.gamePid = h.game.pid;
        this.startAt = now;
        this.base = new Set([...h.gpuProcs, ...h.cpuProcs].map((p) => progKey(p.name)));
        this.hogTicks = {};
        this.peakHeat = null;
        this.peakMem = 0;
        events.push("start");
      }
    } else {
      this.seen = 0;
      if (this.playing && ++this.gone >= 2) {
        const wrap = `${this.playing}: ${duration(now - this.startAt)}${this.peakHeat !== null ? `, hottest graphics card ${Math.round(this.peakHeat)}°C` : ""}${this.peakMem ? `, graphics memory up to ${Math.round(this.peakMem)}%` : ""}.`;
        this.playing = null;
        return { events: ["stop"], alerts: [], wrap };
      }
    }
    if (!this.playing) return { events, alerts: [] };
    const g = h.gpu;
    const memPct = g?.usedMb && g.totalMb ? (g.usedMb / g.totalMb) * 100 : 0;
    if (g?.heatC != null) this.peakHeat = Math.max(this.peakHeat ?? 0, g.heatC);
    this.peakMem = Math.max(this.peakMem, memPct);
    if (!cfg.on || !cfg.gaming) return { events, alerts: [] };
    const name = this.playing;
    const alerts: GAlert[] = [];
    const hot = (g?.heatC != null && g.heatC >= cfg.gpuTempC) || (g?.hotspotC != null && g.hotspotC >= cfg.gpuTempC + 15);
    if (hot) {
      const c = g?.heatC ?? g?.hotspotC ?? 0;
      alerts.push({ key: "game:heat", level: "warn", text: `Your graphics card is at ${Math.round(c)}°C while you play ${name}. It may slow down to cool off.` });
    }
    if (h.cpuC !== null && h.cpuC >= cfg.cpuTempC) alerts.push({ key: "game:cpuheat", level: "warn", text: `Your processor is at ${Math.round(h.cpuC)}°C while you play ${name}. It may slow down to cool off.` });
    if (memPct >= MEM_FULL) {
      const other = h.gpuProcs.filter((p) => p.pid !== this.gamePid && p.mb >= 300).sort((a, b) => b.mb - a.mb)[0];
      alerts.push({ key: "game:mem", level: "warn", text: `Graphics memory is ${Math.round(memPct)}% full while you play ${name}; the game may stutter.${other ? ` ${shown(other.name)} holds ${gb(other.mb)} GB.` : ""}` });
    }
    const now2: Record<string, number> = {};
    const said = new Set<string>();
    for (const p of h.cpuProcs) {
      const k = progKey(p.name);
      if (p.pid === this.gamePid || this.base.has(k) || p.pct < HOG_CPU) continue;
      now2[k] = (this.hogTicks[k] ?? 0) + 1;
      if (now2[k] >= 2 && !said.has(k)) said.add(k), alerts.push({ key: `game:hog:${k}`, level: "warn", text: `${shown(p.name)} started using ${Math.round(p.pct)}% of the CPU while you play ${name}.` });
    }
    for (const p of h.gpuProcs) {
      const k = progKey(p.name);
      if (p.pid === this.gamePid || this.base.has(k) || p.mb < HOG_MB || said.has(k)) continue;
      now2[k] = (this.hogTicks[k] ?? 0) + 1;
      if (now2[k] >= 2) said.add(k), alerts.push({ key: `game:hog:${k}`, level: "warn", text: `${shown(p.name)} started holding ${gb(p.mb)} GB of graphics memory while you play ${name}.` });
    }
    this.hogTicks = now2;
    return { events, alerts };
  }
}
