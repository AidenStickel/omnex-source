import { useEffect, useState } from "react";
import { api, automation, formatUsd, type AppInfo, type AutomationStatus, type Conversation, type UsageSummary } from "../lib/api";
import { KIND_LABEL, useProviders } from "../lib/providers";
import type { Page } from "../components/Sidebar";
import { useSettings } from "../lib/settings";
import { MissionControl } from "../components/MissionControl";

export function OverviewPage({ onNavigate }: { onNavigate: (p: Page) => void }) {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [recent, setRecent] = useState<Conversation[]>([]);
  const [sched, setSched] = useState<AutomationStatus | null>(null);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const { statuses } = useProviders();
  const advanced = useSettings().settings.advancedMode;

  useEffect(() => {
    api.appInfo().then(setInfo).catch(() => {});
    api.conversations().then((c) => setRecent(c.slice(0, 5))).catch(() => {});
    automation.status().then(setSched).catch(() => {});
    api.usageSummary().then(setUsage).catch(() => {});
  }, []);

  const b = usage?.budget;
  const pct = b && b.limitUsd ? Math.min(100, (b.spentUsd / b.limitUsd) * 100) : 0;

  return (
    <div className="page">
      <h1>Overview</h1>
      <p className="lead">Every AI. One destination.</p>
      <MissionControl />
      <div className="grid">
        <div className="card">
          <h3>Providers</h3>
          <ul className="list">
            {/* Simple mode: only the AIs you can use right now. */}
            {statuses.filter((p) => advanced || (p.available && !p.blockedByOffline)).map((p) => (
              <li key={p.id}>
                <span className={"status-dot " + (p.available && !p.blockedByOffline ? "ok" : "off")} />
                {p.label} <span className={"badge badge-" + p.kind}>{KIND_LABEL[p.kind]}</span>
                {advanced && <span className="muted small"> {p.blockedByOffline ? "blocked (offline)" : p.detail}</span>}
              </li>
            ))}
          </ul>
          <button className="btn btn-sm" onClick={() => onNavigate("connections")}>
            Manage connections
          </button>
        </div>
        <div className="card">
          <h3>Recent conversations</h3>
          {recent.length === 0 ? (
            <p className="muted">None yet.</p>
          ) : (
            <ul className="list">
              {recent.map((c) => (
                <li key={c.id}>
                  {c.title} <span className="muted small">· {c.model}{advanced ? ` · ${c.messageCount} messages` : ""}</span>
                </li>
              ))}
            </ul>
          )}
          <button className="btn btn-sm btn-primary" onClick={() => onNavigate("chat")}>
            Open chat
          </button>
        </div>
        <div className="card">
          <h3>Spending this month</h3>
          {b && (
            <>
              <p>
                <strong>{formatUsd(b.spentUsd)}</strong>
                <span className="muted"> of {b.limitUsd === null ? "no limit" : formatUsd(b.limitUsd)}</span>
              </p>
              {b.limitUsd !== null && (
                <span className={"meter" + (pct >= 90 ? " meter-bad" : pct >= 70 ? " meter-warn" : "")}>
                  <span style={{ width: `${pct}%` }} />
                </span>
              )}
              {b.unpricedRequests > 0 && <p className="muted small">{b.unpricedRequests} cloud request(s) had no price set.</p>}
            </>
          )}
          <button className="btn btn-sm" onClick={() => onNavigate("usage")}>
            Usage & Stats
          </button>
        </div>
        <div className="card adv-only">
          <h3>Local storage</h3>
          {info && (
            <dl className="kv">
              <dt>Conversations</dt>
              <dd>{info.db.conversations}</dd>
              <dt>Messages</dt>
              <dd>{info.db.messages}</dd>
              <dt>Database size</dt>
              <dd>{(info.db.sizeBytes / 1024).toFixed(0)} KB</dd>
              <dt>Schema</dt>
              <dd>v{info.db.schemaVersion}</dd>
            </dl>
          )}
        </div>
        <div className="card">
          <h3>Automation</h3>
          <p>
            Status: <strong>{sched?.enabled ? "On" : "Off"}</strong>
          </p>
          <p className="muted small adv-only">
            {sched ? `${sched.dryRun ? "Dry run · " : ""}${sched.healthy ? "worker healthy" : "worker not responding"} · ${Object.entries(sched.counts).map(([k, v]) => `${v} ${k.replace("_", " ")}`).join(", ") || "no tasks"}` : ""}
          </p>
          <button className="btn btn-sm" onClick={() => onNavigate("automation")}>
            Open automation
          </button>
        </div>
      </div>
    </div>
  );
}
