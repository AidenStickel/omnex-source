// Autonomy: a small Stop chip on Home while the worker is working, building or installing (owner's answer 17:
// a big Stop button; this is its shortcut). Reads status.json and STOP every 15 s; loaded lazily by PillHome.
import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { NAVIGATE } from "../../lib/api";
import { auto, AUTO_EVENT, showHomeStop, stateLabel, type AutoQuick } from "../../lib/auto/api";
import "../../autonomy.css";

export default function HomeStopChip() {
  const [q, setQ] = useState<AutoQuick | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const load = () => document.visibilityState === "visible" && void auto.status().then(setQ).catch(() => setQ(null));
    load();
    const un = listen(AUTO_EVENT, load);
    const t = window.setInterval(load, 15_000);
    return () => { void un.then((f) => f()); window.clearInterval(t); };
  }, []);
  if (!showHomeStop(q)) return null;
  const stop = async () => {
    setBusy(true);
    try {
      await auto.stop("button");
      setQ((x) => (x ? { ...x, stopped: true } : x));
    } catch {
      /* the Autonomy page shows errors */
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="auto-chip" role="status">
      <button className="link-btn" onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "autonomy" }))}>
        Worker: {stateLabel(q?.state, false)}{q?.task ? ` · ${q.task.slice(0, 60)}` : ""}
      </button>
      <button className="btn btn-sm" disabled={busy} onClick={() => void stop()}>Stop</button>
    </div>
  );
}
