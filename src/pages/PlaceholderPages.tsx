// Sections whose features land in later releases. Each lists what is coming
// and when, read from docs/roadmap.json so the app always matches the plan.

import { useEffect, useState } from "react";
import { api, formatTokens, formatUsd, type UsageSummary } from "../lib/api";
import { useProviders } from "../lib/providers";
import { plannedFor, RELEASES } from "../lib/roadmap";
import { StatsCards } from "../components/StatsCards";

function Planned({ release }: { release: string }) {
  const r = RELEASES.find((x) => x.id === release);
  return (
    <div className="card">
      <h3>
        Coming in release {release} · {r?.name}
      </h3>
      <p className="muted small">{r?.goal}</p>
      <ul className="list bullets">
        {plannedFor(release).map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </div>
  );
}

export function LocalModelsPage() {
  const { statuses, models, errors, refresh } = useProviders();
  const local = statuses.filter((p) => p.kind === "local" || p.id === "ollama" || p.id === "lmstudio");
  return (
    <div className="page">
      <div className="row">
        <h1 className="grow">Local Models</h1>
        <button className="btn" onClick={() => void refresh()}>
          ↻ Detect again
        </button>
      </div>
      <div className="grid">
        {local.map((p) => (
          <div key={p.id} className="card">
            <h3>
              <span className={"status-dot " + (p.available ? "ok" : "off")} />
              {p.label}
            </h3>
            <p className="muted small">
              {p.detail} · <span className="mono">{p.endpoint}</span>
            </p>
            {errors[p.id] && <p className="error-text small">{errors[p.id]}</p>}
            <ul className="list">
              {(models.get(p.id) ?? []).map((m) => (
                <li key={m.id} className="mono">
                  {m.id} {m.cloud && <span className="badge badge-cloud">cloud-hosted</span>}
                </li>
              ))}
            </ul>
          </div>
        ))}
        <Planned release="4.6" />
      </div>
    </div>
  );
}
export function AnalyticsPage() {
  const [u, setU] = useState<UsageSummary | null>(null);
  useEffect(() => {
    api.usageSummary().then(setU).catch(() => {});
  }, []);
  const rows = u?.byModel ?? [];
  const max = Math.max(1, ...rows.map((r) => r.requests));
  const b = u?.budget;
  return (
    <div className="page">
      <h1>Analytics</h1>
      <p className="muted">
        This month (since {b ? new Date(b.monthStart).toLocaleDateString() : "…"}). Token counts are reported by each provider.
      </p>
      <div className="grid">
        <div className="card">
          <h3>Requests by model</h3>
          {rows.length === 0 && <p className="muted">No data yet.</p>}
          {rows.map((r) => (
            <div key={r.providerId + r.model} className="bar-row">
              <span className="bar-label" title={`${r.providerId} / ${r.model}`}>
                {r.model}
              </span>
              <span className="bar" style={{ width: `${(r.requests / max) * 100}%` }} />
              <span className="bar-value">{r.requests}</span>
            </div>
          ))}
        </div>
        <div className="card">
          <h3>Spending</h3>
          {b && (
            <dl className="kv">
              <dt>Spent</dt>
              <dd>{formatUsd(b.spentUsd)}</dd>
              <dt>Budget</dt>
              <dd>{b.limitUsd === null ? "No limit" : formatUsd(b.limitUsd)}</dd>
              <dt>Unpriced requests</dt>
              <dd>{b.unpricedRequests}</dd>
            </dl>
          )}
        </div>
        <StatsCards />
      </div>
      {rows.length > 0 && (
        <div className="card">
          <h3>Usage detail</h3>
          <table className="table">
            <thead>
              <tr>
                <th>Provider</th>
                <th>Model</th>
                <th>Where</th>
                <th>Requests</th>
                <th>Input tokens</th>
                <th>Output tokens</th>
                <th>Cost</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.providerId + r.model + r.kind}>
                  <td>{r.providerId}</td>
                  <td className="mono">{r.model}</td>
                  <td>{r.kind}</td>
                  <td>{r.requests}</td>
                  <td>{formatTokens(r.inputTokens)}</td>
                  <td>{formatTokens(r.outputTokens)}</td>
                  <td>{formatUsd(r.costUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Planned release="4.7" />
    </div>
  );
}
