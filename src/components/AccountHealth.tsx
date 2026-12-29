// 5.8.4 (N110): account health. Sign-in state and expiry for every Claude / ChatGPT
// account, which account did the work this week, API key age and last use, privacy
// firewall catches and when each device last checked in.
import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { askYes } from "../lib/ask";

interface AccountHealth {
  providerId: string; id: string | null; label: string; email: string | null; plan: string | null; active: boolean; signedIn: boolean;
  expiresAt: number | null; refreshedAt: number | null; status: "ok" | "warning" | "problem"; note: string; tokensWeek: number;
}
interface KeyHealth { providerId: string; savedAt: number | null; lastUsed: number | null; status: string; note: string }
interface DeviceHealth { id: string; name: string; version: string; platform: string; lastSeen: number; thisDevice: boolean }
interface Report { accounts: AccountHealth[]; keys: KeyHealth[]; devices: DeviceHealth[]; firewallCatches30d: number; at: number }

const AI: Record<string, string> = { "claude-cli": "Claude", "codex-cli": "ChatGPT" };
const ago = (t: number | null) => {
  if (!t) return "unknown";
  const d = Date.now() - t;
  if (d < 0) return "in " + span(-d);
  return span(d) + " ago";
};
function span(ms: number) {
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${m} min`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h`;
  return `${Math.round(m / 1440)} days`;
}
const tok = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : `${Math.round(n)}`);

export function AccountHealthPanel() {
  const [r, setR] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => void invoke<Report>("account_health").then(setR).catch((e) => setErr(String(e))), []);
  useEffect(load, [load]);
  if (err) return <p className="error-text">{err}</p>;
  if (!r) return <p className="muted">Checking your accounts…</p>;
  const total = r.accounts.reduce((s, a) => s + a.tokensWeek, 0);
  const problems = r.accounts.filter((a) => a.status !== "ok").length + r.keys.filter((k) => k.status !== "ok").length;
  return (
    <div className="health">
      <div className="row">
        <p className="grow">{problems === 0 ? "Everything looks healthy." : `${problems} thing${problems === 1 ? "" : "s"} to look at.`} <span className="muted small">Checked {new Date(r.at).toLocaleTimeString()}.</span></p>
        <button className="btn btn-sm" onClick={load}>Check again</button>
      </div>

      <div className="card">
        <h3>Claude and ChatGPT accounts</h3>
        <table className="health-table">
          <thead><tr><th>Account</th><th>Sign-in</th><th>Work this week</th></tr></thead>
          <tbody>
            {r.accounts.map((a) => (
              <tr key={a.providerId + (a.id ?? "")} className={"st-" + a.status}>
                <td><strong>{AI[a.providerId] ?? a.providerId}</strong> · {a.label}{a.active && <span className="chip static small">in use</span>}<div className="muted small">{a.email ?? ""}{a.plan ? ` · ${a.plan}` : ""}</div></td>
                <td><span className={"health-dot " + a.status} aria-hidden /> {a.note}<div className="muted small">{a.expiresAt ? `Token ${a.expiresAt > Date.now() ? "valid until" : "expired"} ${new Date(a.expiresAt).toLocaleString()} (Claude refreshes it while in use)` : a.refreshedAt ? `Refreshed ${ago(a.refreshedAt)}` : ""}</div></td>
                <td>{tok(a.tokensWeek)} tokens<div className="health-bar" aria-hidden><span style={{ width: `${total ? Math.round((a.tokensWeek / total) * 100) : 0}%` }} /></div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h3>API keys</h3>
        {r.keys.length === 0 ? <p className="muted small">No API keys saved on this computer.</p> : (
          <table className="health-table">
            <thead><tr><th>Service</th><th>Saved</th><th>Last used</th><th /></tr></thead>
            <tbody>
              {r.keys.map((k) => (
                <tr key={k.providerId} className={"st-" + k.status}>
                  <td>{k.providerId}</td><td>{k.savedAt ? ago(k.savedAt) : "before 5.8.4"}</td><td>{k.lastUsed ? ago(k.lastUsed) : "never"}</td>
                  <td><span className={"health-dot " + k.status} aria-hidden /> <span className="small">{k.note}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="muted small">Keys stay in this computer's secure vault. Privacy firewall caught {r.firewallCatches30d} message{r.firewallCatches30d === 1 ? "" : "s"} with sensitive data in the last 30 days.</p>
      </div>

      <div className="card">
        <h3>Your devices</h3>
        {r.devices.length === 0 ? <p className="muted small">Sign in to your Omnex account to see your other devices.</p> : (
          <table className="health-table">
            <thead><tr><th>Device</th><th>Version</th><th>Last checked in</th><th /></tr></thead>
            <tbody>
              {r.devices.map((d) => (
                <tr key={d.id}><td>{d.name}{d.thisDevice && <span className="chip static small">this device</span>}<div className="muted small">{d.platform}</div></td><td>{d.version}</td><td>{ago(d.lastSeen)}</td><td>{!d.thisDevice && <button className="btn btn-sm btn-ghost" title="Remove this device from the list (an old PC, a reset phone or a test copy)" onClick={() => void askYes(`Remove "${d.name}" from your devices? If it is still in use, it adds itself back when it next starts.`).then((ok) => { if (ok) void invoke("fleet_forget_device", { id: d.id }).then(load).catch((e) => setErr(String(e))); })}>Remove</button>}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
