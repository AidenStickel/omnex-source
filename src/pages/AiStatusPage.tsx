// 5.9: AI status. How each AI is doing right now: speed, errors, rate-limit
// headroom, today's usage, and each vendor's public status page.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ProviderIcon } from "../components/ProviderIcon";
import { openUrl } from "@tauri-apps/plugin-opener";
import "../pills-libai.css";

const openExternal = (url: string) => openUrl(url).catch(() => {});

export interface AiStatus {
  id: string; label: string; kind: string; state: string; runs: number; errors: number; errorRate: number;
  avgLatencyMs: number | null; tokensPerSec: number | null; lastError: string | null; lastErrorAt: number | null;
  lastOkAt: number | null; headroom: number | null; headroomAt: number | null; tokensToday: number; costToday: number;
}
export interface VendorStatus { vendor: string; providers: string[]; url: string; indicator: string; description: string; checkedAt: number }

const STATE_LABEL: Record<string, string> = { ok: "Working", slow: "Slow", failing: "Failing", limited: "Near its limit", unused: "Not used today" };
const IND_LABEL: Record<string, string> = { none: "All good", minor: "Minor problems", major: "Major outage", critical: "Critical outage", maintenance: "Maintenance", unknown: "Unknown" };

function ago(ms: number | null) {
  if (!ms) return "never";
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export function AiStatusPage() {
  const [rows, setRows] = useState<AiStatus[]>([]);
  const [vendors, setVendors] = useState<VendorStatus[]>([]);
  const [showUnused, setShowUnused] = useState(false);
  const [checking, setChecking] = useState(false);
  const load = () => invoke<AiStatus[]>("ai_status").then(setRows).catch(() => {});
  const loadVendors = (force = false) => {
    setChecking(true);
    invoke<VendorStatus[]>("ai_status_public", { force }).then(setVendors).catch(() => {}).finally(() => setChecking(false));
  };
  useEffect(() => {
    load();
    loadVendors();
    const t = window.setInterval(load, 10000);
    return () => window.clearInterval(t);
  }, []);

  const used = rows.filter((r) => r.runs > 0 || r.headroom !== null || r.tokensToday > 0);
  const shown = showUnused ? rows : used;
  const vendorFor = (id: string) => vendors.find((v) => v.providers.includes(id));

  return (
    <div className="page ai-status">
      <h1>AI status</h1>
      <p className="muted">How each AI did over the last 24 hours, with its rate-limit headroom and each company's own status page.</p>

      <div className="card">
        <div className="row">
          <h3 className="grow">Your AIs</h3>
          <label className="row small muted">
            <input type="checkbox" checked={showUnused} onChange={(e) => setShowUnused(e.target.checked)} /> Show AIs not used today
          </label>
        </div>
        {shown.length === 0 ? (
          <p className="muted small">No answers in the last 24 hours yet. Send a chat and this fills in.</p>
        ) : (
          <table className="table ai-status-table">
            <thead>
              <tr>
                <th>AI</th><th>State</th><th>Answers</th><th>Errors</th><th>Avg time</th><th>Speed</th><th>Headroom</th><th>Today</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const v = vendorFor(r.id);
                return (
                  <tr key={r.id}>
                    <td>
                      <span className="row"><ProviderIcon id={r.id} label={r.label} size={22} /> {r.label}</span>
                    </td>
                    <td>
                      <span className={`ai-state ai-state-${r.state}`}>{STATE_LABEL[r.state] ?? r.state}</span>
                      {v && v.indicator !== "none" && v.indicator !== "unknown" && <span className="badge warn" title={v.description}>{IND_LABEL[v.indicator]}</span>}
                    </td>
                    <td className="mono">{r.runs}</td>
                    <td className="mono" title={r.lastError ? `Last error ${ago(r.lastErrorAt)}: ${r.lastError}` : undefined}>
                      {r.errors}{r.runs > 0 && r.errors > 0 ? ` (${Math.round(r.errorRate * 100)}%)` : ""}
                    </td>
                    <td className="mono">{r.avgLatencyMs != null ? `${(r.avgLatencyMs / 1000).toFixed(1)} s` : "–"}</td>
                    <td className="mono">{r.tokensPerSec != null ? `${r.tokensPerSec} tok/s` : "–"}</td>
                    <td>
                      {r.headroom != null ? (
                        <span title={`Reported ${ago(r.headroomAt)}`}>
                          <span className="meter-mini"><span style={{ width: `${Math.round(r.headroom * 100)}%` }} /></span> {Math.round(r.headroom * 100)}%
                        </span>
                      ) : (
                        <span className="muted small">{r.kind === "subscription" ? "See Limits" : r.kind === "local" ? "No limit" : "–"}</span>
                      )}
                    </td>
                    <td className="mono">
                      {r.tokensToday.toLocaleString()} tok{r.costToday > 0 ? ` · $${r.costToday.toFixed(2)}` : ""}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {shown.some((r) => r.lastError) && (
          <details className="small">
            <summary>Last errors</summary>
            <ul>
              {shown.filter((r) => r.lastError).map((r) => (
                <li key={r.id}><b>{r.label}</b> ({ago(r.lastErrorAt)}): {r.lastError}</li>
              ))}
            </ul>
          </details>
        )}
      </div>

      <div className="card">
        <div className="row">
          <h3 className="grow">Company status pages</h3>
          <button className="btn btn-sm" disabled={checking} onClick={() => loadVendors(true)}>{checking ? "Checking…" : "Check now"}</button>
        </div>
        <div className="vendor-grid">
          {vendors.map((v) => (
            <button key={v.vendor} className={`vendor-tile vendor-${v.indicator}`} onClick={() => void openExternal(v.url)} title="Open the status page">
              <span className="vendor-dot" />
              <span className="grow">
                <b>{v.vendor}</b>
                <span className="muted small"> {v.indicator === "unknown" ? v.description : IND_LABEL[v.indicator]}</span>
              </span>
            </button>
          ))}
        </div>
        {vendors[0] && <p className="muted small">Checked {ago(vendors[0].checkedAt)}. Google Gemini has no public status feed.</p>}
      </div>
    </div>
  );
}
