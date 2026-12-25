// 5.8.4 (N108): release channel, opt-in crash reports and performance budgets (Settings → Updates).
import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

interface Crash { id: string; device: string; version: string; os: string; kind: string; message: string; location: string; createdAt: number }
// N202: page changes (typical and slowest of the last twenty) are held to a 100 ms budget too.
interface Perf { runs: { at: number; startMs: number; memoryMb: number }[]; memoryMb: number; budgetStartMs: number; budgetMemoryMb: number; startOk: boolean; memoryOk: boolean; budgetPageMs?: number; pages?: { at: number; page: string; ms: number }[]; pageMs?: number; pageSlowestMs?: number; pageOk?: boolean }

const errText = (e: unknown) => (typeof e === "string" ? e : (e as { message?: string })?.message ?? String(e));

/** Window errors become crash reports (message and script position only) when you've opted in. */
export function installWindowCrashHook() {
  const send = (message: string, location: string) => void invoke("crash_report_js", { message: message.slice(0, 300), location }).catch(() => {});
  window.addEventListener("error", (e) => send(e.message || "Script error", `${(e.filename || "").split("/").pop()}:${e.lineno}:${e.colno}`));
  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason as { message?: string; stack?: string } | string;
    const msg = typeof r === "string" ? r : r?.message ?? "Unhandled promise rejection";
    // Backend errors are expected (shown to you in the app); only count real script failures.
    if (typeof r === "string") return;
    const frame = (typeof r === "object" && r?.stack ? r.stack.split("\n")[1] ?? "" : "").trim().split("/").pop() ?? "";
    send(msg, frame);
  });
}

export function ReliabilityCard() {
  const [channel, setChannel] = useState("stable");
  const [optIn, setOptIn] = useState(false);
  const [reports, setReports] = useState<Crash[]>([]);
  const [perf, setPerf] = useState<Perf | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    void invoke<string>("update_channel_get").then(setChannel).catch(() => {});
    void invoke<{ optIn: boolean; reports: Crash[] }>("crash_reports").then((r) => { setOptIn(r.optIn); setReports(r.reports); }).catch(() => {});
    void invoke<Perf>("perf_status").then(setPerf).catch(() => {});
  }, []);
  useEffect(load, [load]);

  const last = perf?.runs[0];
  return (
    <div className="card">
      <h3>Release channel, crash reports and speed</h3>
      <div className="row wrap">
        <span className="grow">Update channel</span>
        <div className="seg" role="radiogroup" aria-label="Update channel">
          {(["stable", "beta"] as const).map((c) => (
            <button key={c} role="radio" aria-checked={channel === c} className={"btn btn-sm" + (channel === c ? " btn-active" : "")} onClick={() => void invoke<string>("update_channel_set", { channel: c }).then(setChannel).catch((e) => setMsg(errText(e)))}>
              {c === "stable" ? "Stable" : "Beta"}
            </button>
          ))}
        </div>
      </div>
      <p className="muted small">Stable gets tested releases. Beta also gets early builds before they reach Stable; both are signature-checked. Set on each computer.</p>

      <label className="row toggle">
        <input type="checkbox" checked={optIn} onChange={(e) => void invoke("crash_reports_set", { on: e.target.checked }).then(() => setOptIn(e.target.checked)).catch((er) => setMsg(errText(er)))} />
        Save crash reports (off by default)
      </label>
      <p className="muted small">A report has the version, system, where the crash happened and a short error with anything quoted removed. Chats, notes and files are never included. Reports sync to your own devices; they reach the developer only if you press Email.</p>
      {reports.length > 0 && (
        <>
          <ul className="crash-list">
            {reports.slice(0, 6).map((r) => (
              <li key={r.id} className="small">
                <strong>{new Date(r.createdAt).toLocaleString()}</strong> · {r.version} · {r.device} · {r.kind}
                <div className="muted">{r.message}{r.location ? ` (${r.location})` : ""}</div>
              </li>
            ))}
          </ul>
          <div className="row">
            <button className="btn btn-sm" onClick={() => void invoke("crash_reports_email").catch((e) => setMsg(errText(e)))}>Email to the developer…</button>
            <button className="btn btn-sm" onClick={() => void invoke("crash_reports_clear").then(load).catch((e) => setMsg(errText(e)))}>Clear</button>
          </div>
        </>
      )}
      {optIn && reports.length === 0 && <p className="muted small">No crashes recorded.</p>}

      {perf && (
        <div className="perf-row">
          <span className={"badge " + (perf.startOk ? "badge-ok" : "badge-warn")}>Start-up {last ? `${(last.startMs / 1000).toFixed(1)} s` : "—"} · budget {perf.budgetStartMs / 1000} s</span>
          {(perf.pages?.length ?? 0) > 0 && <span className={"badge " + (perf.pageOk ? "badge-ok" : "badge-warn")} title={`Typical of the last ${perf.pages!.length} page changes. Slowest: ${perf.pageSlowestMs} ms.`}>Page change {perf.pageMs} ms · budget {perf.budgetPageMs} ms</span>}
          <span className={"badge " + (perf.memoryOk ? "badge-ok" : "badge-warn")}>Memory {Math.round(perf.memoryMb)} MB · budget {perf.budgetMemoryMb} MB</span>
          {perf.runs.length > 1 && <span className="muted small">Last {perf.runs.length} starts: {perf.runs.map((r) => (r.startMs / 1000).toFixed(1)).join(", ")} s</span>}
        </div>
      )}
      {msg && <p className="error-text small">{msg}</p>}
    </div>
  );
}
