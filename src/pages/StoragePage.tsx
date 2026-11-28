// Storage (N8): every drive with a used/free donut, a stacked bar comparing
// drives, and an on-demand, capped file-type breakdown of a drive or known folder.
// Charts are hand-written SVG; each has an aria-label and a visible table/legend.

import { useEffect, useState } from "react";
import { NAVIGATE } from "../lib/api";
import {
  driveLabel,
  formatBytes,
  formatPct,
  stats,
  type Breakdown,
  type DriveInfo,
  type KnownFolder,
} from "../lib/stats";
import "../stats.css";

export interface Segment {
  label: string;
  value: number;
  color: string;
}

/** SVG donut built from stroke-dasharray arcs on one circle radius. */
export function Donut({
  segments,
  size = 140,
  center,
  sub,
  label,
}: {
  segments: Segment[];
  size?: number;
  center?: string;
  sub?: string;
  label: string;
}) {
  const stroke = size * 0.16;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const total = segments.reduce((a, s) => a + Math.max(0, s.value), 0);
  let offset = 0;
  return (
    <svg className="donut" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--bg-elev-2)" strokeWidth={stroke} />
      {total > 0 &&
        segments.map((s) => {
          const len = (Math.max(0, s.value) / total) * c;
          const el = (
            <circle
              key={s.label}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth={stroke}
              strokeDasharray={`${len} ${c - len}`}
              strokeDashoffset={-offset}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            >
              <title>{`${s.label}: ${formatBytes(s.value)} (${formatPct(s.value, total)})`}</title>
            </circle>
          );
          offset += len;
          return el;
        })}
      {center && (
        <text x="50%" y={sub ? "47%" : "50%"} textAnchor="middle" dominantBaseline="middle" className="donut-center">
          {center}
        </text>
      )}
      {sub && (
        <text x="50%" y="62%" textAnchor="middle" dominantBaseline="middle" className="donut-sub">
          {sub}
        </text>
      )}
    </svg>
  );
}

/** Used-space color that warns as a drive fills up. */
export function usageColor(used: number, total: number): string {
  const f = total > 0 ? used / total : 0;
  return f >= 0.9 ? "var(--danger)" : f >= 0.75 ? "var(--warn)" : "var(--accent)";
}

function DriveCard({ d }: { d: DriveInfo }) {
  const pct = formatPct(d.usedBytes, d.totalBytes);
  return (
    <div className="card drive-card">
      <h3>{driveLabel(d)}</h3>
      <div className="row drive-body">
        <Donut
          label={`${driveLabel(d)}: ${formatBytes(d.usedBytes)} used, ${formatBytes(d.availableBytes)} free of ${formatBytes(d.totalBytes)} (${pct} used)`}
          center={pct}
          sub="used"
          segments={[
            { label: "Used", value: d.usedBytes, color: usageColor(d.usedBytes, d.totalBytes) },
            { label: "Free", value: d.availableBytes, color: "var(--bg-elev-2)" },
          ]}
        />
        <dl className="kv small">
          <dt>
            <span className="swatch" style={{ background: usageColor(d.usedBytes, d.totalBytes) }} />
            Used
          </dt>
          <dd>{formatBytes(d.usedBytes)}</dd>
          <dt>
            <span className="swatch swatch-free" />
            Free
          </dt>
          <dd>
            {formatBytes(d.availableBytes)} ({formatPct(d.availableBytes, d.totalBytes)})
          </dd>
          <dt>Total</dt>
          <dd>{formatBytes(d.totalBytes)}</dd>
          <dt>Type</dt>
          <dd>
            {d.kind === "unknown" ? "Unknown" : d.kind}
            {d.removable ? " · removable" : ""}
            {d.readOnly ? " · read-only" : ""}
          </dd>
          <dt>File system</dt>
          <dd>{d.fileSystem || "—"}</dd>
        </dl>
      </div>
    </div>
  );
}

/** Horizontal stacked bars, scaled to the largest drive. */
function DriveComparison({ drives }: { drives: DriveInfo[] }) {
  const max = Math.max(1, ...drives.map((d) => d.totalBytes));
  const rowH = 30;
  const labelW = 150;
  const barW = 520;
  const valueW = 170;
  const width = labelW + barW + valueW;
  const height = drives.length * rowH + 6;
  return (
    <svg
      className="stack-chart"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="xMinYMin meet"
      role="img"
      aria-label={
        "Drive comparison: " +
        drives.map((d) => `${driveLabel(d)} ${formatBytes(d.usedBytes)} used of ${formatBytes(d.totalBytes)}`).join("; ")
      }
    >
      {drives.map((d, i) => {
        const y = i * rowH + 4;
        const total = (d.totalBytes / max) * barW;
        const used = d.totalBytes > 0 ? (d.usedBytes / d.totalBytes) * total : 0;
        return (
          <g key={d.mountPoint}>
            <text x={0} y={y + rowH / 2 - 2} dominantBaseline="middle" className="chart-label">
              {driveLabel(d).slice(0, 22)}
            </text>
            <rect x={labelW} y={y} width={Math.max(total, 1)} height={rowH - 10} rx={4} fill="var(--bg-elev-2)" stroke="var(--border)" />
            <rect x={labelW} y={y} width={used} height={rowH - 10} rx={4} fill={usageColor(d.usedBytes, d.totalBytes)}>
              <title>{`${driveLabel(d)}: ${formatBytes(d.usedBytes)} used`}</title>
            </rect>
            <text x={labelW + barW + 8} y={y + rowH / 2 - 2} dominantBaseline="middle" className="chart-value">
              {formatBytes(d.usedBytes)} / {formatBytes(d.totalBytes)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

const CATEGORY_COLORS: Record<string, string> = {
  Documents: "var(--cat-0)",
  Images: "var(--cat-1)",
  Video: "var(--cat-2)",
  Audio: "var(--cat-3)",
  Archives: "var(--cat-4)",
  Code: "var(--cat-5)",
  "Apps/Executables": "var(--cat-6)",
  "System/Other": "var(--cat-7)",
};

function Analyzer({ drives, folders }: { drives: DriveInfo[]; folders: KnownFolder[] }) {
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Breakdown | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target && folders.length > 0) setTarget(folders[0].path);
    else if (!target && drives.length > 0) setTarget(drives[0].mountPoint);
  }, [drives, folders, target]);

  const analyze = async () => {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await stats.breakdown(target));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const cats = (result?.categories ?? []).filter((c) => c.files > 0).sort((a, b) => b.bytes - a.bytes);
  const total = result?.totalBytes ?? 0;

  return (
    <div className="card">
      <h3>What is using space</h3>
      <p className="muted small">
        Pick a drive or folder and analyze it. Scans stop after 200,000 files or 20 seconds to stay responsive; files
        Omnex cannot read are skipped.
      </p>
      <div className="row">
        <label className="small" htmlFor="storage-target">
          Location
        </label>
        <select id="storage-target" value={target} onChange={(e) => setTarget(e.target.value)} disabled={busy}>
          {folders.length > 0 && (
            <optgroup label="Folders">
              {folders.map((f) => (
                <option key={f.id} value={f.path}>
                  {f.label}
                </option>
              ))}
            </optgroup>
          )}
          {drives.length > 0 && (
            <optgroup label="Drives">
              {drives.map((d) => (
                <option key={d.mountPoint} value={d.mountPoint}>
                  {driveLabel(d)}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <button className="btn btn-primary" onClick={() => void analyze()} disabled={busy || !target}>
          {busy ? "Analyzing…" : "Analyze"}
        </button>
      </div>
      {error && <p className="error-text small">{error}</p>}
      {result && (
        <>
          <p className="muted small mono">{result.path}</p>
          {result.truncated && (
            <p className="truncated-note small" role="status">
              Results truncated: the scan hit its file or time limit, so these totals cover only part of this
              location.
            </p>
          )}
          <div className="row analyzer-body">
            <Donut
              size={180}
              label={
                "File types: " +
                (cats.length ? cats.map((c) => `${c.category} ${formatBytes(c.bytes)}`).join("; ") : "no files found")
              }
              center={formatBytes(total)}
              sub={`${result.totalFiles.toLocaleString()} files`}
              segments={cats.map((c) => ({
                label: c.category,
                value: c.bytes,
                color: CATEGORY_COLORS[c.category] ?? "var(--text-muted)",
              }))}
            />
            <table className="table grow">
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Size</th>
                  <th>Share</th>
                  <th>Files</th>
                </tr>
              </thead>
              <tbody>
                {result.categories.map((c) => (
                  <tr key={c.category}>
                    <td>
                      <span className="swatch" style={{ background: CATEGORY_COLORS[c.category] }} />
                      {c.category}
                    </td>
                    <td>{formatBytes(c.bytes)}</td>
                    <td>{formatPct(c.bytes, total)}</td>
                    <td>{c.files.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>Largest folders</h3>
          {result.topFolders.length === 0 ? (
            <p className="muted small">No sub-folders.</p>
          ) : (
            result.topFolders.map((f) => (
              <div key={f.path} className="bar-row" title={f.path}>
                <span className="bar-label">{f.name}</span>
                <span className="bar" style={{ width: `${(f.bytes / Math.max(1, result.topFolders[0].bytes)) * 100}%` }} />
                <span className="bar-value">{formatBytes(f.bytes)}</span>
              </div>
            ))
          )}
          <p className="muted small">
            Scanned {result.foldersScanned.toLocaleString()} folders in {(result.elapsedMs / 1000).toFixed(1)} s
            {result.skipped > 0 ? ` · ${result.skipped.toLocaleString()} entries skipped` : ""}. Sizes are file sizes,
            not space on disk.
          </p>
        </>
      )}
    </div>
  );
}

export function StoragePage() {
  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const [folders, setFolders] = useState<KnownFolder[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    stats.drives().then(setDrives).catch((e) => setError(String(e)));
    stats.knownFolders().then(setFolders).catch(() => {});
  };
  useEffect(load, []);

  const used = drives.reduce((a, d) => a + d.usedBytes, 0);
  const total = drives.reduce((a, d) => a + d.totalBytes, 0);

  return (
    <div className="page">
      <div className="row">
        <button className="btn btn-ghost" onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "analytics" }))}>
          ← Analytics
        </button>
        <h1 className="grow">Storage</h1>
        <button className="btn" onClick={load}>
          ↻ Refresh
        </button>
      </div>
      <p className="muted">
        {drives.length} drive{drives.length === 1 ? "" : "s"} · {formatBytes(used)} used of {formatBytes(total)} (
        {formatBytes(total - used)} free)
      </p>
      {error && <p className="error-text small">{error}</p>}
      <div className="grid">
        {drives.map((d) => (
          <DriveCard key={d.mountPoint} d={d} />
        ))}
      </div>
      {drives.length > 0 && (
        <div className="card">
          <h3>All drives compared</h3>
          <DriveComparison drives={drives} />
        </div>
      )}
      <Analyzer drives={drives} folders={folders} />
    </div>
  );
}
