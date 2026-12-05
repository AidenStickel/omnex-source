// 5.8.4 (N131): when sync can't reach your server for over a minute, a banner
// says why (Docker stopped, server not answering, Tailscale Serve off) and
// offers a one-click Repair on the computer that hosts the server.
import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { account, SYNC_CHANGED } from "../lib/account";
import { openServer } from "../lib/server";

interface Problem { id: string; title: string; detail: string; fix: string | null }
interface Report { server: string; reachable: boolean; host: boolean; problems: Problem[] }

const errText = (e: unknown) => (typeof e === "string" ? e : (e as { message?: string })?.message ?? String(e));
const FIX_LABEL: Record<string, string> = { docker: "Start Docker", serve: "Turn sharing back on", tailscale_up: "Connect Tailscale" };

export function SyncWatchdog() {
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const failingSince = useRef<number | null>(null);
  const lastCheck = useRef(0);

  const look = useCallback(async () => {
    try {
      const st = await account.status();
      const unreachable = st.signedIn && st.sync.state === "error" && /reach|connect|network|timed out|dns|refused/i.test(st.sync.lastError ?? "");
      if (!unreachable) {
        failingSince.current = null;
        setReport(null);
        setHidden(false);
        return;
      }
      failingSince.current ??= Date.now();
      // Only after a minute of failures (brief blips are normal), and at most every 30 s.
      if (Date.now() - failingSince.current < 60_000 || Date.now() - lastCheck.current < 30_000) return;
      lastCheck.current = Date.now();
      const r = await invoke<Report>("watchdog_check");
      setReport(r.reachable ? null : r);
    } catch {
      /* not signed in */
    }
  }, []);

  useEffect(() => {
    void look();
    const t = window.setInterval(() => void look(), 20_000);
    const un = listen(SYNC_CHANGED, () => void look());
    return () => {
      window.clearInterval(t);
      void un.then((f) => f());
    };
  }, [look]);

  if (!report || hidden) return null;
  const repair = async (fix: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await invoke<Report>("watchdog_fix", { fix });
      if (r.reachable) {
        setMsg("Repaired. Sync is reaching your server again.");
        window.setTimeout(() => setReport(null), 2500);
      } else setReport(r);
    } catch (e) {
      setMsg(errText(e));
    }
    setBusy(false);
  };
  return (
    <div className="update-banner watchdog-banner" role="alert">
      <div className="grow">
        {report.problems.map((p) => (
          <div key={p.id}>
            <strong>{p.title}.</strong> <span className="small">{p.detail}</span>
          </div>
        ))}
        {msg && <div className="small">{msg}</div>}
      </div>
      {report.problems.filter((p) => p.fix).map((p) => (
        <button key={p.id} className="btn btn-sm btn-primary" disabled={busy} onClick={() => void repair(p.fix!)}>
          {busy ? "Repairing…" : FIX_LABEL[p.fix!] ?? "Repair"}
        </button>
      ))}
      <button className="btn btn-sm" onClick={() => openServer("overview")}>Open Server</button>
      <button className="btn btn-sm" onClick={() => void invoke<Report>("watchdog_check").then((r) => setReport(r.reachable ? null : r)).catch(() => {})} disabled={busy}>Check again</button>
      <button className="nc-btn" onClick={() => setHidden(true)} aria-label="Hide">✕</button>
    </div>
  );
}
