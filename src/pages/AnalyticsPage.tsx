// Usage and cost (4.9): analytics, spend by model/project/chat, daily chart,
// usage heatmap, forecast, local savings, price comparison, subscriptions,
// CSV export and printable (Save as PDF) report.

import { AutomationStatsCard, HabitsCard } from "../components/HabitsCards";
import { useEffect, useMemo, useState, Fragment } from "react";
import { api, errorText } from "../lib/api";
import { compact, usage, usd, type PriceRow, type RangeKind, type Subscription, type SubscriptionPreset, type UsageReport } from "../lib/usage";
import { HubActions } from "../components/pills/PillShell";

const RANGES: [RangeKind, string][] = [
  ["month", "This month"],
  ["7d", "7 days"],
  ["30d", "30 days"],
  ["all", "All time"],
];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function Tile(props: { label: string; value: string; note?: string; warn?: boolean }) {
  return (
    <div className={"kpi" + (props.warn ? " warn" : "")}>
      <span className="kpi-label">{props.label}</span>
      <strong className="kpi-value">{props.value}</strong>
      {props.note && <span className="kpi-note">{props.note}</span>}
    </div>
  );
}

/** Daily spend (single series: one color, thin rounded bars, hover tooltip). */
function DailyChart({ days, metric }: { days: UsageReport["daily"]; metric: "costUsd" | "tokens" }) {
  const [hover, setHover] = useState<number | null>(null);
  if (days.length === 0) return <p className="muted small">No usage in this range.</p>;
  const W = 640;
  const H = 160;
  // Wide enough for labels like "$0.0050" (they were clipped at 40).
  const pad = 60;
  const max = Math.max(...days.map((d) => d[metric]), metric === "costUsd" ? 0.01 : 1);
  const bw = Math.max(4, Math.min(28, (W - pad * 2) / days.length - 2));
  const step = (W - pad * 2) / days.length;
  const fmt = (v: number) => (metric === "costUsd" ? usd(v) : compact(v));
  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${W} ${H + 22}`} className="chart" role="img" aria-label={`Daily ${metric === "costUsd" ? "spend" : "tokens"}`}>
        {[0.5, 1].map((f) => (
          <g key={f}>
            <line x1={pad} x2={W - pad} y1={H - (H - 12) * f} y2={H - (H - 12) * f} className="chart-grid" />
            <text x={pad - 4} y={H - (H - 12) * f + 3} className="chart-axis" textAnchor="end">
              {fmt(max * f)}
            </text>
          </g>
        ))}
        <line x1={pad} x2={W - pad} y1={H} y2={H} className="chart-base" />
        {days.map((d, i) => {
          const h = Math.max(d[metric] > 0 ? 2 : 0, ((H - 12) * d[metric]) / max);
          const x = pad + i * step + (step - bw) / 2;
          return (
            <g key={d.day} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={pad + i * step} y={0} width={step} height={H} fill="transparent" />
              <path
                className={"chart-bar" + (hover === i ? " on" : "")}
                d={`M${x},${H} v${-Math.max(0, h - 4)} q0,-4 4,-4 h${bw - 8} q4,0 4,4 v${Math.max(0, h - 4)} z`}
              />
            </g>
          );
        })}
        {days.length <= 31 &&
          days.map((d, i) =>
            i % Math.ceil(days.length / 8) === 0 ? (
              <text key={d.day} x={pad + i * step + step / 2} y={H + 14} className="chart-axis" textAnchor="middle">
                {d.day.slice(5)}
              </text>
            ) : null,
          )}
      </svg>
      {hover !== null && (
        <div className="chart-tip" role="status">
          <strong>{days[hover].day}</strong> · {usd(days[hover].costUsd)} · {compact(days[hover].tokens)} tokens · {days[hover].requests} requests
        </div>
      )}
    </div>
  );
}

/** AI Usage Heatmap (99): one hue, light → dark by requests. */
function Heatmap({ grid }: { grid: number[][] }) {
  const [hover, setHover] = useState<[number, number] | null>(null);
  const max = Math.max(1, ...grid.flat());
  return (
    <div className="chart-wrap">
      <div className="heatmap" role="img" aria-label="Requests by weekday and hour">
        <span />
        {Array.from({ length: 24 }, (_, h) => (
          <span key={h} className="hm-hour">
            {h % 3 === 0 ? h : ""}
          </span>
        ))}
        {grid.map((row, d) => (
          <Fragment key={d}>
            <span key={`l${d}`} className="hm-day">
              {DAYS[d]}
            </span>
            {row.map((v, h) => (
              <span
                key={`${d}-${h}`}
                className={"hm-cell" + (hover && hover[0] === d && hover[1] === h ? " on" : "")}
                style={{ ["--a" as string]: v === 0 ? 0 : 0.18 + 0.82 * (v / max) }}
                onMouseEnter={() => setHover([d, h])}
                onMouseLeave={() => setHover(null)}
              />
            ))}
          </Fragment>
        ))}
      </div>
      <div className="chart-tip" role="status">
        {hover ? (
          <>
            <strong>
              {DAYS[hover[0]]} {String(hover[1]).padStart(2, "0")}:00
            </strong>{" "}
            · {grid[hover[0]][hover[1]]} requests
          </>
        ) : (
          <span className="muted">Hover a square. Darker = more requests.</span>
        )}
      </div>
    </div>
  );
}

function Subscriptions({ onChanged }: { onChanged: () => void }) {
  const [list, setList] = useState<Subscription[]>([]);
  const [presets, setPresets] = useState<SubscriptionPreset[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => usage.subscriptions().then(setList).catch(() => {});
  useEffect(() => {
    void load();
    usage.presets().then(setPresets).catch(() => {});
  }, []);
  const save = (s: Subscription) =>
    void usage
      .saveSubscription(s)
      .then(() => {
        void load();
        onChanged();
      })
      .catch((e) => setMsg(errorText(e)));
  const total = list.filter((s) => s.active).reduce((a, s) => a + s.monthlyUsd, 0);
  return (
    <div className="card">
      <div className="row">
        <h3 className="grow">Subscriptions</h3>
        <strong>{usd(total)}/month</strong>
      </div>
      <table className="table">
        <thead>
          <tr>
            <th>Plan</th>
            <th>Monthly</th>
            <th>Renews on day</th>
            <th>Active</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {list.map((s) => (
            <tr key={s.id}>
              <td>
                <input className="input" value={s.name} onChange={(e) => setList(list.map((x) => (x.id === s.id ? { ...x, name: e.target.value } : x)))} onBlur={() => save(s)} />
              </td>
              <td>
                <input
                  className="input narrow"
                  type="number"
                  min={0}
                  step="0.01"
                  value={s.monthlyUsd}
                  onChange={(e) => setList(list.map((x) => (x.id === s.id ? { ...x, monthlyUsd: Number(e.target.value) } : x)))}
                  onBlur={() => save(s)}
                />
              </td>
              <td>
                <input
                  className="input narrow"
                  type="number"
                  min={1}
                  max={31}
                  placeholder="—"
                  value={s.renewsDay ?? ""}
                  onChange={(e) => setList(list.map((x) => (x.id === s.id ? { ...x, renewsDay: e.target.value ? Number(e.target.value) : null } : x)))}
                  onBlur={() => save(s)}
                />
              </td>
              <td>
                <input type="checkbox" checked={s.active} onChange={(e) => save({ ...s, active: e.target.checked })} aria-label={`${s.name} active`} />
              </td>
              <td>
                <button className="link-btn danger-text" onClick={() => void usage.deleteSubscription(s.id).then(load).then(onChanged)} aria-label={`Remove ${s.name}`}>
                  ✕
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row">
        <select
          className="select"
          value=""
          onChange={(e) => {
            const p = presets.find((x) => x.id === e.target.value);
            if (p) save({ id: "", name: p.name, provider: p.provider, monthlyUsd: p.monthlyUsd, renewsDay: null, active: true, notes: "" });
            else if (e.target.value === "custom") save({ id: "", name: "New subscription", provider: "", monthlyUsd: 0, renewsDay: null, active: true, notes: "" });
          }}
        >
          <option value="">+ Add a subscription…</option>
          {presets.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} (${p.monthlyUsd}/mo)
            </option>
          ))}
          <option value="custom">Other (type your own)</option>
        </select>
        <span className="muted small">Set the renewal day to get a reminder the day before. Prices as listed Nov. 28, 2026.</span>
      </div>
      {msg && <p className="error-text small">{msg}</p>}
    </div>
  );
}

function PriceTable() {
  const [rows, setRows] = useState<PriceRow[]>([]);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => usage.prices().then(setRows).catch(() => {});
  useEffect(() => {
    void load();
  }, []);
  const shown = rows.filter((r) => `${r.providerId} ${r.model}`.toLowerCase().includes(q.toLowerCase())).slice(0, 120);
  const checked = rows.find((r) => r.source === "built-in")?.checked;
  return (
    <div className="card">
      <div className="row">
        <h3 className="grow">Model price comparison</h3>
        <input className="input" placeholder="Filter models" value={q} onChange={(e) => setQ(e.target.value)} />
        <button
          className="btn btn-sm"
          onClick={() =>
            void usage
              .refreshOpenRouter()
              .then((n) => {
                setMsg(`Loaded ${n} live OpenRouter prices.`);
                void load();
              })
              .catch((e) => setMsg(errorText(e)))
          }
        >
          Refresh OpenRouter prices
        </button>
      </div>
      <p className="muted small">
        USD per 1M tokens, cheapest first. Built-in prices checked {checked || "—"} from each provider's official page; edit a price to override
        it. Some providers change prices (e.g. Gemini 4 Carbon/Argon rise Dec. 1, 2026; DeepSeek doubles at peak hours).
      </p>
      {msg && <p className="muted small">{msg}</p>}
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>Provider</th>
              <th>Model</th>
              <th>Input</th>
              <th>Output</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={`${r.providerId}/${r.model}`}>
                <td>{r.providerId}</td>
                <td className="mono small">{r.model}</td>
                {(["inputPerM", "outputPerM"] as const).map((f) => (
                  <td key={f}>
                    {r.providerId === "openrouter" || r.model.includes("/") ? (
                      `$${r[f]}`
                    ) : (
                      <input
                        className="input narrow"
                        type="number"
                        min={0}
                        step="0.01"
                        defaultValue={r[f]}
                        aria-label={`${r.model} ${f === "inputPerM" ? "input" : "output"} price`}
                        onBlur={(e) => {
                          const v = Number(e.target.value);
                          if (!Number.isFinite(v) || v === r[f]) return;
                          const next = f === "inputPerM" ? `${v},${r.outputPerM}` : `${r.inputPerM},${v}`;
                          void api.settingsSet(`price.${r.providerId}.${r.model}`, next).then(load).catch((err) => setMsg(errorText(err)));
                        }}
                      />
                    )}
                  </td>
                ))}
                <td className="small">{r.sourceUrl ? <span title={r.sourceUrl}>{r.source}</span> : r.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AnalyticsPage() {
  const [range, setRange] = useState<RangeKind>("month");
  const [rep, setRep] = useState<UsageReport | null>(null);
  const [metric, setMetric] = useState<"costUsd" | "tokens">("costUsd");
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => usage.report(range).then(setRep).catch((e) => setMsg(errorText(e)));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range]);
  const tokens = rep ? rep.inputTokens + rep.outputTokens : 0;
  const f = rep?.forecast;
  const topModels = useMemo(() => rep?.models.slice(0, 12) ?? [], [rep]);

  return (
    <div className="page analytics">
      <div className="row no-print">
        <h1 className="grow">Usage and cost</h1>
        <div className="seg" role="tablist" aria-label="Range">
          {RANGES.map(([id, label]) => (
            <button key={id} role="tab" aria-selected={range === id} className={range === id ? "on" : ""} onClick={() => setRange(id)}>
              {label}
            </button>
          ))}
        </div>
        <HubActions>
          <button className="btn btn-sm" onClick={() => void usage.exportCsv(range).then((p) => p && setMsg(`Saved ${p}`)).catch((e) => setMsg(errorText(e)))}>
            Export CSV
          </button>
          <button className="btn btn-sm" onClick={() => window.print()} title="Opens the print dialog; choose Save as PDF">
            Save as PDF
          </button>
        </HubActions>
      </div>
      <h1 className="print-only">Omnex usage report: {RANGES.find((r) => r[0] === range)?.[1]}</h1>
      {msg && <p className="muted small">{msg}</p>}
      {/* 5.8 (N103, N109) */}
      <HabitsCard />
      <AutomationStatsCard />
      {rep && (
        <>
          <div className="kpis">
            <Tile label="Spent" value={usd(rep.costUsd)} note={rep.unpriced ? `${rep.unpriced} unpriced requests` : "API usage"} />
            <Tile
              label="Month-end forecast"
              value={usd(f!.projectedUsd)}
              note={f!.budgetUsd !== null ? `Budget ${usd(f!.budgetUsd)}${f!.overBudget ? " · over budget" : ""}` : `Day ${f!.daysElapsed} of ${f!.daysInMonth}`}
              warn={f!.overBudget}
            />
            <Tile label="Requests" value={compact(rep.requests)} />
            <Tile label="Tokens" value={compact(tokens)} note={`${compact(rep.inputTokens)} in · ${compact(rep.outputTokens)} out`} />
            <Tile label="Subscriptions" value={`${usd(rep.subscriptionsMonthlyUsd)}/mo`} />
            <Tile
              label="Saved by local AI"
              value={usd(rep.savings.savedUsd)}
              note={rep.savings.reference ? `vs. ${rep.savings.reference.split("/").pop()}` : "No cloud model used yet"}
            />
          </div>
          <div className="card">
            <div className="row">
              <h3 className="grow">Daily {metric === "costUsd" ? "spend" : "tokens"}</h3>
              <div className="seg no-print" role="tablist" aria-label="Metric">
                <button className={metric === "costUsd" ? "on" : ""} onClick={() => setMetric("costUsd")}>
                  Spend
                </button>
                <button className={metric === "tokens" ? "on" : ""} onClick={() => setMetric("tokens")}>
                  Tokens
                </button>
              </div>
            </div>
            <DailyChart days={rep.daily} metric={metric} />
          </div>
          <div className="grid">
            <div className="card">
              <h3>When you use AI</h3>
              <Heatmap grid={rep.heatmap} />
            </div>
            <div className="card">
              <h3>By project</h3>
              {rep.projects.length === 0 && <p className="muted small">No project usage yet.</p>}
              <table className="table">
                <tbody>
                  {rep.projects.map((p) => (
                    <tr key={p.id}>
                      <td>{p.name}</td>
                      <td className="small">{compact(p.tokens)} tok</td>
                      <td>
                        <strong>{usd(p.costUsd)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="card">
            <h3>By model</h3>
            <table className="table">
              <thead>
                <tr>
                  <th>Model</th>
                  <th>Requests</th>
                  <th>Tokens in</th>
                  <th>Tokens out</th>
                  <th>Cost</th>
                </tr>
              </thead>
              <tbody>
                {topModels.map((m) => (
                  <tr key={`${m.providerId}/${m.model}`}>
                    <td>
                      {m.model} <span className="muted small">· {m.providerId}</span>
                    </td>
                    <td>{m.requests}</td>
                    <td>{compact(m.inputTokens)}</td>
                    <td>{compact(m.outputTokens)}</td>
                    <td>
                      {m.kind === "local" ? "free (local)" : usd(m.costUsd)}
                      {m.unpriced > 0 && <span className="muted small"> · {m.unpriced} unpriced</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card">
            <h3>Most expensive conversations</h3>
            {rep.conversations.length === 0 && <p className="muted small">None in this range.</p>}
            <table className="table">
              <tbody>
                {rep.conversations.map((c) => (
                  <tr key={c.id}>
                    <td>{c.name}</td>
                    <td className="small">
                      {c.requests} req · {compact(c.tokens)} tok
                    </td>
                    <td>
                      <strong>{usd(c.costUsd)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <div className="no-print">
        <Subscriptions onChanged={() => void load()} />
        <PriceTable />
      </div>
    </div>
  );
}
