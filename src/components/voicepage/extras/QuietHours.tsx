// Voice page → Settings: quiet hours, set times with no spoken replies (text only). Logic: lib/voice/v3/quiet.ts.
import { useEffect, useState } from "react";
import { api } from "../../../lib/api";
import { VOICE_PREFS_CHANGED } from "../../../lib/voice/engines";
import { parseQuiet, QUIET_KEY, type Quiet } from "../../../lib/voice/v3/quiet";

export function QuietHours() {
  const [q, setQ] = useState<Quiet>(parseQuiet(""));
  useEffect(() => void api.settingsAll().then((r) => setQ(parseQuiet(r[QUIET_KEY]))).catch(() => {}), []);
  const save = (next: Quiet) => {
    setQ(next);
    void api.settingsSet(QUIET_KEY, JSON.stringify(next)).then(() => window.dispatchEvent(new Event(VOICE_PREFS_CHANGED))).catch(() => {});
  };
  return (
    <div className="card">
      <h4>Quiet hours</h4>
      <p className="muted small">No spoken replies between these times. Omnex still listens and shows its answers as text.</p>
      <div className="row small" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <label><input type="checkbox" checked={q.on} aria-label="Quiet hours on" onChange={(e) => save({ ...q, on: e.target.checked })} /> Quiet from</label>
        <input className="input" type="time" aria-label="Quiet from" value={q.from} onChange={(e) => e.target.value && save({ ...q, from: e.target.value })} />
        <span>to</span>
        <input className="input" type="time" aria-label="Quiet to" value={q.to} onChange={(e) => e.target.value && save({ ...q, to: e.target.value })} />
      </div>
    </div>
  );
}
