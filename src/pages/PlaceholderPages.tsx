// Sections whose features land in later releases. Each lists what is coming
// and when, read from docs/roadmap.json so the app always matches the plan.

import { useEffect, useState } from "react";
import { api, type Conversation, type SchedulerStatus } from "../lib/api";
import { plannedFor, RELEASES } from "../lib/roadmap";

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

export function ProjectsPage() {
  const [convs, setConvs] = useState<Conversation[]>([]);
  useEffect(() => {
    api.conversations().then(setConvs).catch(() => {});
  }, []);
  return (
    <div className="page">
      <h1>Projects</h1>
      <div className="grid">
        <div className="card">
          <h3>General</h3>
          <p className="muted">Default project. Every conversation belongs here until workspaces arrive.</p>
          <p>
            <strong>{convs.length}</strong> conversations
          </p>
        </div>
        <Planned release="4.2" />
        <Planned release="4.3" />
      </div>
    </div>
  );
}

export function AutomationPage() {
  const [s, setS] = useState<SchedulerStatus | null>(null);
  useEffect(() => {
    api.schedulerStatus().then(setS).catch(() => {});
  }, []);
  return (
    <div className="page">
      <h1>Automation</h1>
      <div className="grid">
        <div className="card">
          <h3>Status</h3>
          <dl className="kv">
            <dt>Scheduler</dt>
            <dd>{s?.enabled ? "On" : "Off"}</dd>
            <dt>Dry run</dt>
            <dd>{s?.dryRun ? "Yes" : "No"}</dd>
            <dt>Queued tasks</dt>
            <dd>{s?.queued ?? 0}</dd>
            <dt>Legacy control.txt</dt>
            <dd>{s?.legacyControl ?? "not found"}</dd>
          </dl>
          <p className="muted small">{s?.note}</p>
          <button className="btn btn-danger" disabled title="Nothing is running">
            ■ Emergency stop
          </button>
        </div>
        <Planned release="4.4" />
        <Planned release="4.5" />
      </div>
    </div>
  );
}

export function LocalModelsPage() {
  return (
    <div className="page">
      <h1>Local Models</h1>
      <div className="grid">
        <Planned release="4.1" />
        <Planned release="4.6" />
      </div>
    </div>
  );
}

export function AnalyticsPage() {
  const [convs, setConvs] = useState<Conversation[]>([]);
  useEffect(() => {
    api.conversations().then(setConvs).catch(() => {});
  }, []);
  const byModel = convs.reduce<Record<string, number>>((acc, c) => {
    acc[c.model] = (acc[c.model] ?? 0) + c.messageCount;
    return acc;
  }, {});
  const max = Math.max(1, ...Object.values(byModel));
  return (
    <div className="page">
      <h1>Analytics</h1>
      <div className="grid">
        <div className="card">
          <h3>Messages by model</h3>
          {Object.keys(byModel).length === 0 && <p className="muted">No data yet.</p>}
          {Object.entries(byModel).map(([m, n]) => (
            <div key={m} className="bar-row">
              <span className="bar-label">{m}</span>
              <span className="bar" style={{ width: `${(n / max) * 100}%` }} />
              <span className="bar-value">{n}</span>
            </div>
          ))}
        </div>
        <Planned release="4.7" />
      </div>
    </div>
  );
}
