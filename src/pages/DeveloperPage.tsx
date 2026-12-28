// Developer mode (hidden until unlocked in Settings). Read-only internals plus
// test switches. Nothing here exposes secrets.

import { useEffect, useState } from "react";
import { api, errorText, type AppInfo, type AuditEvent, type Check } from "../lib/api";
import { useSettings } from "../lib/settings";
import type { UpdaterState } from "../lib/useUpdater";

export function DeveloperPage({ updater, onReplayIntro }: { updater: UpdaterState; onReplayIntro: () => void }) {
  const { settings, set } = useSettings();
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const [raw, setRaw] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);

  const refresh = () => {
    api.appInfo().then(setInfo).catch((e) => setErr(errorText(e)));
    api.auditRecent(50).then(setAudit).catch(() => {});
    api.settingsAll().then(setRaw).catch(() => {});
  };
  useEffect(refresh, []);

  return (
    <div className="page">
      <h1 className="ss-dup">Developer</h1>
      {err && <div className="alert alert-error">{err}</div>}
      <div className="grid">
        <div className="card">
          <h3>Build</h3>
          {info && (
            <dl className="kv">
              <dt>Version</dt>
              <dd>{info.version}</dd>
              <dt>Identifier</dt>
              <dd>{info.identifier}</dd>
              <dt>Build</dt>
              <dd>{info.debugBuild ? "debug" : "release"}</dd>
              <dt>Data dir</dt>
              <dd className="mono wrap">{info.dataDir}</dd>
              <dt>Database</dt>
              <dd className="mono wrap">{info.db.path}</dd>
              <dt>Schema</dt>
              <dd>
                v{info.db.schemaVersion} / v{info.db.latestSchemaVersion}
              </dd>
              <dt>DB size</dt>
              <dd>{info.db.sizeBytes.toLocaleString()} bytes</dd>
              <dt>Active streams</dt>
              <dd>{info.activeStreams}</dd>
            </dl>
          )}
          <div className="row">
            <button className="btn btn-sm" onClick={refresh}>
              Refresh
            </button>
            <button className="btn btn-sm" onClick={() => void api.openDataDir()}>
              Open data folder
            </button>
          </div>
        </div>

        <div className="card">
          <h3>Test switches</h3>
          <label className="row toggle">
            <input type="checkbox" checked={settings.mockError} onChange={(e) => void set("mockError", e.target.checked)} />
            Mock AI fails every reply (simulated HTTP 503)
          </label>
          <div className="row">
            <button className="btn btn-sm" onClick={onReplayIntro}>
              Replay intro
            </button>
            <button className="btn btn-sm" onClick={() => void set("lastSeenVersion", "")}>
              Reset "What's New" seen flag
            </button>
            <button className="btn btn-sm" onClick={() => void set("updateSkipVersion", "")}>
              Clear skipped update
            </button>
            <button className="btn btn-sm" onClick={() => void updater.checkNow()}>
              Force update check
            </button>
          </div>
          {updater.message && <p className="muted small">Updater: {updater.message}</p>}
          <label className="row toggle">
            <input
              type="checkbox"
              checked={settings.devMode}
              onChange={(e) => void set("devMode", e.target.checked)}
            />
            Developer mode (turn off to hide this page)
          </label>
        </div>

        <div className="card">
          <h3>Diagnostics</h3>
          <button className="btn btn-sm" onClick={() => api.diagnostics().then(setChecks).catch((e) => setErr(errorText(e)))}>
            Run diagnostics
          </button>
          {checks && (
            <ul className="list">
              {checks.map((c) => (
                <li key={c.name}>
                  <span className={"status-dot " + (c.ok ? "ok" : "bad")} />
                  <strong>{c.name}</strong> <span className="muted small">— {c.detail}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card">
          <h3>Settings (raw)</h3>
          <table className="table dev-raw">
            <tbody>
              {Object.entries(raw).map(([k, v]) => (
                <tr key={k}>
                  <td className="mono">{k}</td>
                  <td className="mono">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3>Audit log (latest 50)</h3>
        <table className="table">
          <tbody>
            {audit.map((a) => (
              <tr key={a.id}>
                <td className="mono small">{new Date(a.createdAt).toLocaleString()}</td>
                <td className="mono">{a.kind}</td>
                <td className="mono wrap">{a.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
