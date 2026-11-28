// Analytics page cards (N8): System (refreshes every 5 s), Omnex data, and
// Storage with a link to the Storage page. Kept separate so the Analytics page
// only needs one line to include them.

import { useEffect, useState } from "react";
import { NAVIGATE } from "../lib/api";
import {
  driveLabel,
  formatBytes,
  formatDuration,
  formatPct,
  stats,
  type DriveInfo,
  type SystemStats,
} from "../lib/stats";
import "../stats.css";

function Meter({ label, used, total, text }: { label: string; used: number; total: number; text: string }) {
  const f = total > 0 ? Math.min(1, used / total) : 0;
  const color = f >= 0.9 ? "var(--danger)" : f >= 0.75 ? "var(--warn)" : "var(--accent)";
  return (
    <div className="meter-row small">
      <span>{label}</span>
      <div className="meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(f * 100)}>
        <span style={{ width: `${f * 100}%`, background: color }} />
      </div>
      <span className="muted">{text}</span>
    </div>
  );
}

export function StatsCards() {
  const [sys, setSys] = useState<SystemStats | null>(null);
  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const tick = () =>
      stats
        .system()
        .then((s) => alive && (setSys(s), setError(null)))
        .catch((e) => alive && setError(String(e)));
    void tick();
    const id = window.setInterval(tick, 5000);
    stats.drives().then((d) => alive && setDrives(d)).catch(() => {});
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);

  const d = sys?.data;
  return (
    <>
      <div className="card">
        <h3>System</h3>
        {error && <p className="error-text small">{error}</p>}
        {!sys ? (
          <p className="muted small">Reading system information…</p>
        ) : (
          <>
            <Meter label="CPU" used={sys.cpuUsage} total={100} text={`${sys.cpuUsage.toFixed(0)}%`} />
            <Meter
              label="Memory"
              used={sys.memoryUsed}
              total={sys.memoryTotal}
              text={`${formatBytes(sys.memoryUsed)} / ${formatBytes(sys.memoryTotal)}`}
            />
            {sys.swapTotal > 0 && (
              <Meter
                label="Page file"
                used={sys.swapUsed}
                total={sys.swapTotal}
                text={`${formatBytes(sys.swapUsed)} / ${formatBytes(sys.swapTotal)}`}
              />
            )}
            {sys.perCoreUsage.length > 1 && (
              <div
                className="core-grid"
                role="img"
                aria-label={"Per-core CPU usage: " + sys.perCoreUsage.map((u, i) => `core ${i + 1} ${u.toFixed(0)}%`).join(", ")}
              >
                {sys.perCoreUsage.map((u, i) => (
                  <span key={i} title={`Core ${i + 1}: ${u.toFixed(0)}%`}>
                    <i style={{ height: `${Math.min(100, u)}%` }} />
                  </span>
                ))}
              </div>
            )}
            <dl className="kv small">
              <dt>OS</dt>
              <dd>{sys.longOsVersion || `${sys.osName} ${sys.osVersion}`}</dd>
              <dt>Build</dt>
              <dd>{sys.kernelVersion || "—"}</dd>
              <dt>Computer</dt>
              <dd>{sys.hostname || "—"}</dd>
              <dt>CPU</dt>
              <dd>{sys.cpuBrand || "—"}</dd>
              <dt>Cores</dt>
              <dd>
                {sys.physicalCores ?? "?"} physical · {sys.logicalCores} logical · {sys.cpuArch}
                {sys.cpuFrequencyMhz > 0 ? ` · ${(sys.cpuFrequencyMhz / 1000).toFixed(2)} GHz` : ""}
              </dd>
              <dt>Uptime</dt>
              <dd>{formatDuration(sys.uptimeSecs)}</dd>
              <dt>Processes</dt>
              <dd>{sys.processCount.toLocaleString()}</dd>
              <dt>Omnex memory</dt>
              <dd>{sys.omnex ? formatBytes(sys.omnex.memoryBytes) : "—"}</dd>
              <dt>Omnex CPU</dt>
              <dd>{sys.omnex ? `${sys.omnex.cpuUsage.toFixed(1)}%` : "—"}</dd>
              <dt>Omnex running</dt>
              <dd>{sys.omnex ? formatDuration(sys.omnex.runTimeSecs) : "—"}</dd>
            </dl>
            <p className="muted small">Updates every 5 seconds.</p>
          </>
        )}
      </div>

      <div className="card">
        <h3>Omnex data</h3>
        {!d ? (
          <p className="muted small">Measuring…</p>
        ) : (
          <>
            <dl className="kv small">
              <dt>Database</dt>
              <dd>{formatBytes(d.dbBytes)}</dd>
              <dt>Attachments</dt>
              <dd>
                {formatBytes(d.attachmentsBytes)} · {d.attachmentsFiles} files
              </dd>
              <dt>Backups</dt>
              <dd>
                {formatBytes(d.backupsBytes)} · {d.backupsFiles} files
              </dd>
              <dt>Snapshots</dt>
              <dd>
                {formatBytes(d.snapshotsBytes)} · {d.snapshotsFiles} files
              </dd>
              <dt>Other</dt>
              <dd>{formatBytes(d.otherBytes)}</dd>
              <dt>Total</dt>
              <dd>
                <strong>{formatBytes(d.totalBytes)}</strong>
              </dd>
            </dl>
            {sys && sys.counts.length > 0 && (
              <dl className="kv small">
                {sys.counts.map((c) => (
                  <div key={c.label} style={{ display: "contents" }}>
                    <dt>{c.label}</dt>
                    <dd>{c.count.toLocaleString()}</dd>
                  </div>
                ))}
              </dl>
            )}
            <p className="muted small mono" title={d.dir}>
              {d.dir}
            </p>
          </>
        )}
      </div>

      <div className="card">
        <h3>Storage</h3>
        {drives.length === 0 && <p className="muted small">No drives found.</p>}
        {drives.map((dr) => (
          <Meter
            key={dr.mountPoint}
            label={driveLabel(dr)}
            used={dr.usedBytes}
            total={dr.totalBytes}
            text={`${formatBytes(dr.availableBytes)} free of ${formatBytes(dr.totalBytes)} (${formatPct(dr.usedBytes, dr.totalBytes)} used)`}
          />
        ))}
        <button
          className="btn btn-primary"
          onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "storage" }))}
        >
          Storage details →
        </button>
      </div>
    </>
  );
}
