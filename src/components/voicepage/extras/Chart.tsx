// Voice extras: a plain SVG bar chart in the app's theme (one series, one axis, thin rounded bars with a 2 px
// gap, a hover tooltip on every bar, selective labels) with a table view of the same numbers.
import { useState } from "react";

export interface ChartBar { label: string; value: number | null; note?: string }

export function BarChart(props: { title: string; bars: ChartBar[]; max?: number; unit?: string; empty?: string }) {
  const [table, setTable] = useState(false);
  const { bars, unit = "" } = props;
  const has = bars.some((b) => b.value !== null);
  const max = props.max ?? Math.max(1, ...bars.map((b) => b.value ?? 0));
  const W = 560;
  const H = 120;
  const pad = { l: 34, b: 18, t: 6 };
  const n = Math.max(1, bars.length);
  const slot = (W - pad.l) / n;
  const bw = Math.max(2, Math.min(18, slot - 2));
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const every = Math.ceil(n / 8);
  return (
    <div className="vx-chart">
      <div className="row vx-chart-head">
        <b className="grow small">{props.title}</b>
        <div className="vx-seg" role="group" aria-label={`${props.title}: view`}>
          <button className={`btn btn-sm ${!table ? "btn-primary" : ""}`} onClick={() => setTable(false)}>Chart</button>
          <button className={`btn btn-sm ${table ? "btn-primary" : ""}`} onClick={() => setTable(true)}>Table</button>
        </div>
      </div>
      {!has ? (
        <p className="muted small">{props.empty ?? "No commands in this range yet."}</p>
      ) : table ? (
        <table className="small vx-table">
          <thead><tr><th>When</th><th>Value</th><th /></tr></thead>
          <tbody>{bars.map((b, i) => <tr key={i}><td>{b.label}</td><td>{b.value === null ? "–" : `${b.value}${unit}`}</td><td className="muted">{b.note ?? ""}</td></tr>)}</tbody>
        </table>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} className="vx-svg" role="img" aria-label={props.title}>
          {[0, max].map((v) => (
            <g key={v}>
              <line x1={pad.l} x2={W} y1={y(v)} y2={y(v)} className="vx-grid" />
              <text x={pad.l - 4} y={y(v) + 3} textAnchor="end" className="vx-axis">{`${v}${unit}`}</text>
            </g>
          ))}
          {bars.map((b, i) => {
            const x = pad.l + i * slot + (slot - bw) / 2;
            const v = b.value;
            return (
              <g key={i}>
                <rect x={pad.l + i * slot} y={pad.t} width={slot} height={H - pad.t - pad.b} fill="transparent">
                  <title>{`${b.label}: ${v === null ? "no commands" : `${v}${unit}`}${b.note ? ` (${b.note})` : ""}`}</title>
                </rect>
                {v !== null && <rect x={x} y={y(v)} width={bw} height={Math.max(1, y(0) - y(v))} rx={Math.min(4, bw / 2)} className="vx-bar" pointerEvents="none" />}
                {i % every === 0 && <text x={x + bw / 2} y={H - 4} textAnchor="middle" className="vx-axis">{b.label}</text>}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

/** Horizontal bars for a list (top commands, where answers came from): labels and numbers in text colors. */
export function BarList(props: { rows: { label: string; n: number }[]; empty: string }) {
  const max = Math.max(1, ...props.rows.map((r) => r.n));
  if (!props.rows.length) return <p className="muted small">{props.empty}</p>;
  return (
    <ul className="vx-barlist small">
      {props.rows.map((r) => (
        <li key={r.label} title={`${r.label}: ${r.n}`}>
          <span className="vx-bl-label">{r.label}</span>
          <span className="vx-bl-track"><span style={{ width: `${(r.n / max) * 100}%` }} /></span>
          <span className="vx-bl-n">{r.n}</span>
        </li>
      ))}
    </ul>
  );
}
