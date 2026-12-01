// Usage countdown (4.7.0): live time until each AI's usage comes back, with a
// per-AI "notify me when it resets" switch and a link to the waiting queue.

import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api, center, NAVIGATE, type ProviderUsage } from "../lib/api";
import { NOTIFICATION_EVENT } from "../lib/notify";
import { Countdown } from "../components/NotificationCenter";
import { AlertsCard, DataHealthCard, downloadCsv, ExportCard, LocalAiCard, PlansWithPace, ResetCalendar, SideBySideAccounts, ValueCard, VoiceCreditsCard } from "../components/Insights";
import { LiveUsageCard } from "../components/LiveUsage";

const KIND_LABEL: Record<string, string> = { cloud: "Cloud AI", local: "Local AI", mock: "Test", subscription: "Subscription" };

export function UsagePage() {
  const [rows, setRows] = useState<ProviderUsage[]>([]);
  const [prefs, setPrefs] = useState<Record<string, string>>({});
  const load = () => {
    center.usageMeter().then(setRows).catch(() => {});
    api.settingsAll().then(setPrefs).catch(() => {});
  };
  useEffect(() => {
    load();
    const t = window.setInterval(load, 15000);
    const un = listen(NOTIFICATION_EVENT, load);
    return () => {
      window.clearInterval(t);
      void un.then((f) => f());
    };
  }, []);

  const waiting = rows.filter((r) => r.limit && r.limit.resetAt > Date.now()).sort((a, b) => a.limit!.resetAt - b.limit!.resetAt);
  const available = rows.filter((r) => !r.limit || r.limit.resetAt <= Date.now());
  const notifyKey = (id: string) => `usage.notifyReset.${id}`;

  return (
    <div className="page">
      <h1>Usage</h1>
      <p className="muted">
        When an AI runs out of usage (Claude Code, Codex or an API key), Omnex shows when it comes back and counts down live. Queued tasks
        wait and resume automatically.
      </p>
      {/* 5.7: plans with pace forecasts, accounts side by side, resets, live tokens, value, local AI, voice, alerts, data health. */}
      <PlansWithPace />
      <SideBySideAccounts />
      <div className="usage-two">
        <ResetCalendar />
        <ValueCard />
      </div>
      <LiveUsageCard />
      <div className="usage-two">
        <LocalAiCard />
        <VoiceCreditsCard />
      </div>
      {waiting.length === 0 && (
        <div className="card">
          <h3>✓ Everything is available</h3>
          <p className="muted small">No AI is out of usage right now.</p>
        </div>
      )}
      {waiting.map((r) => (
        <div key={r.providerId} className="card usage-wait">
          <div className="row">
            <div className="grow">
              <h3>{r.label}</h3>
              <span className="badge">{KIND_LABEL[r.kind] ?? r.kind}</span>
              {!r.limit!.exact && <span className="badge">estimated</span>}
            </div>
            <div className="small muted" style={{ textAlign: "right" }}>
              Back at
              <br />
              <strong>{new Date(r.limit!.resetAt).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</strong>
            </div>
          </div>
          <Countdown until={r.limit!.resetAt} />
          <p className="small muted">{r.limit!.reason}</p>
          <div className="row">
            <label className="row toggle grow">
              <input
                type="checkbox"
                checked={prefs[notifyKey(r.providerId)] !== "0"}
                onChange={(e) => {
                  const v = e.target.checked ? "1" : "0";
                  setPrefs({ ...prefs, [notifyKey(r.providerId)]: v });
                  void api.settingsSet(notifyKey(r.providerId), v);
                }}
              />
              Notify me when {r.label} resets
            </label>
            <button className="btn btn-sm" onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "automation" }))}>
              View queue
            </button>
            <button className="btn btn-sm btn-ghost" onClick={() => void center.limitClear(r.providerId).then(load)} title="If you know it's already back">
              It's back
            </button>
          </div>
        </div>
      ))}
      {available.length > 0 && (
        <div className="card">
          <div className="row"><h3 className="grow">Available</h3><button className="btn btn-sm btn-ghost" onClick={() => downloadCsv("omnex-usage-by-ai.csv", [["AI", "Kind", "Requests today", "Tokens today", "Requests this month", "Tokens this month"], ...available.map((r) => [r.label, r.kind, r.requestsToday, r.tokensToday, r.requestsMonth, r.tokensMonth])])}>⭳ CSV</button></div>
          <table className="table">
            <thead>
              <tr>
                <th>AI</th>
                <th>Today</th>
                <th>This month</th>
              </tr>
            </thead>
            <tbody>
              {available.map((r) => (
                <tr key={r.providerId}>
                  <td>
                    {r.label} <span className="muted small">· {KIND_LABEL[r.kind] ?? r.kind}</span>
                  </td>
                  <td className="small">
                    {r.requestsToday} req · {(r.tokensToday / 1000).toFixed(1)}k tok
                  </td>
                  <td className="small">
                    {r.requestsMonth} req · {(r.tokensMonth / 1000).toFixed(1)}k tok
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <label className="row toggle">
            <input
              type="checkbox"
              checked={prefs["usage.popup"] !== "0"}
              onChange={(e) => {
                const v = e.target.checked ? "1" : "0";
                setPrefs({ ...prefs, "usage.popup": v });
                void api.settingsSet("usage.popup", v);
              }}
            />
            Bring Omnex to the front with a popup when I run out of usage
          </label>
        </div>
      )}
      <div className="usage-two">
        <AlertsCard />
        <ExportCard />
      </div>
      <DataHealthCard />
    </div>
  );
}
