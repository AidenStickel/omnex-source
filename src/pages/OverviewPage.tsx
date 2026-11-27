import { useEffect, useState } from "react";
import { api, type AppInfo, type Conversation, type ProviderInfo, type SchedulerStatus } from "../lib/api";
import type { Page } from "../components/Sidebar";

export function OverviewPage({ onNavigate }: { onNavigate: (p: Page) => void }) {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [recent, setRecent] = useState<Conversation[]>([]);
  const [sched, setSched] = useState<SchedulerStatus | null>(null);

  useEffect(() => {
    api.appInfo().then(setInfo).catch(() => {});
    api.providers().then(setProviders).catch(() => {});
    api.conversations().then((c) => setRecent(c.slice(0, 5))).catch(() => {});
    api.schedulerStatus().then(setSched).catch(() => {});
  }, []);

  return (
    <div className="page">
      <h1>Overview</h1>
      <p className="lead">Every AI. One destination.</p>
      <div className="grid">
        <div className="card">
          <h3>Providers</h3>
          <ul className="list">
            {providers.map((p) => (
              <li key={p.id}>
                <span className={"status-dot " + (p.available ? "ok" : "off")} />
                {p.label}
                <span className="muted small"> — {p.available ? "ready" : p.note}</span>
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
                  {c.title} <span className="muted small">· {c.messageCount} messages</span>
                </li>
              ))}
            </ul>
          )}
          <button className="btn btn-sm btn-primary" onClick={() => onNavigate("chat")}>
            Open chat
          </button>
        </div>
        <div className="card">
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
          <p className="muted small">{sched?.note}</p>
          <p className="muted small">Legacy Claude Auto-Resume: {sched?.legacyControl ?? "not found"}</p>
        </div>
      </div>
    </div>
  );
}
