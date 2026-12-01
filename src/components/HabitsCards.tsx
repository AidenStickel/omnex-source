// 5.8 (N103, N109): when you use each AI (weekday × hour, your time zone), prompts per day, tokens per AI,
// and how automation runs go. Data comes from the usage history (habits.rs).
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { aiName } from "../lib/aiColors";

interface Habits { hours: [number, string, number][]; prompts: [number, number][]; byAi: [string, number][] }
interface RunStats { runs: number; completed: number; failed: number; avgMs: number; tokens: number; failures: [string, number][]; byAi: [string, number, number][] }
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(Math.round(n)));

export function HabitsCard() {
  const [h, setH] = useState<Habits | null>(null);
  useEffect(() => { invoke<Habits>("habits").then(setH).catch(() => {}); }, []);
  const grid = useMemo(() => {
    const g = Array.from({ length: 7 }, () => new Array(24).fill(0) as number[]);
    for (const [ts, , v] of h?.hours ?? []) { const d = new Date(ts); g[(d.getDay() + 6) % 7][d.getHours()] += v; }
    return g;
  }, [h]);
  const max = Math.max(1, ...grid.flat());
  const perDay = useMemo(() => {
    const m = new Map<string, number>();
    for (const [ts, v] of h?.prompts ?? []) { const k = new Date(ts).toLocaleDateString(undefined, { weekday: "short", day: "numeric" }); m.set(k, (m.get(k) ?? 0) + v); }
    return [...m.entries()].slice(-14);
  }, [h]);
  if (!h) return null;
  const busiest = grid.flatMap((r, d) => r.map((v, hr) => ({ v, d, hr }))).sort((a, b) => b.v - a.v)[0];
  return (
    <div className="card habits-card">
      <h3>Habits</h3>
      {h.hours.length === 0 ? (
        <p className="muted small">Your habits show up here once Omnex has a few days of usage history.</p>
      ) : (
        <>
          <p className="muted small">When you use AI, last 4 weeks (tokens per hour, your time zone).{busiest?.v ? ` Busiest: ${DAYS[busiest.d]} around ${busiest.hr}:00.` : ""}</p>
          <div className="heatmap" role="img" aria-label="Usage by weekday and hour">
            {grid.map((row, d) => (
              <div key={d} className="hm-row">
                <span className="hm-day">{DAYS[d]}</span>
                {row.map((v, hr) => <i key={hr} title={`${DAYS[d]} ${hr}:00 · ${fmt(v)} tokens`} style={{ opacity: v ? 0.15 + 0.85 * (v / max) : 0.06 }} />)}
              </div>
            ))}
            <div className="hm-row hm-hours"><span className="hm-day" />{Array.from({ length: 24 }, (_, i) => <b key={i}>{i % 6 === 0 ? i : ""}</b>)}</div>
          </div>
          <div className="row habits-split">
            {h.byAi.length > 0 && <span className="small"><b>This week:</b> {h.byAi.map(([ai, v]) => `${aiName(ai)} ${fmt(v)}`).join(" · ")} tokens</span>}
            {perDay.length > 0 && <span className="small muted"><b>Prompts per day:</b> {perDay.map(([d, v]) => `${d} ${Math.round(v)}`).join(" · ")}</span>}
          </div>
        </>
      )}
    </div>
  );
}

export function AutomationStatsCard() {
  const [s, setS] = useState<RunStats | null>(null);
  useEffect(() => { invoke<RunStats>("automation_stats", { days: 30 }).then(setS).catch(() => {}); }, []);
  if (!s || s.runs === 0) return null;
  const rate = Math.round((s.completed / Math.max(1, s.runs)) * 100);
  return (
    <div className="card">
      <h3>Automation runs (30 days)</h3>
      <div className="live-stats">
        <span><b>{s.runs}</b><small>runs</small></span>
        <span><b>{rate}%</b><small>finished</small></span>
        <span><b>{s.avgMs ? `${Math.round(s.avgMs / 1000)}s` : "–"}</b><small>average time</small></span>
        <span><b>{fmt(s.tokens)}</b><small>tokens</small></span>
      </div>
      {s.byAi.length > 0 && <p className="small">{s.byAi.map(([ai, n, ok]) => `${aiName(ai)}: ${ok}/${n}`).join(" · ")}</p>}
      {s.failures.length > 0 && <p className="small muted"><b>Why runs failed:</b> {s.failures.slice(0, 5).map(([c, n]) => `${c} (${n})`).join(" · ")}</p>}
    </div>
  );
}
