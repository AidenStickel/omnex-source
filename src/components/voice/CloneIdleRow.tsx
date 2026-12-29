// Justin's voice on demand (2026-12-29) on the Voice page (Speaking): unload his model when idle (minutes, 0 =
// never), what happens when a line needs him while he loads, and a live status line. Lazy (start-up budget).
// Tests: tests/ui/cloneIdleScreen.test.mjs.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api, errorText } from "../../lib/api";
import { IDLE_KEY, NOT_READY_KEY, NOT_READY_CHOICES, idleInput, parseIdleMins, parseNotReady, statusText, type CloneStatus, type NotReady } from "../../lib/voice/v3/cloneIdle";

export function CloneIdleRow() {
  const [mins, setMins] = useState("5");
  const [nr, setNr] = useState<NotReady>("fast");
  const [st, setSt] = useState<CloneStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const call = (op: string) =>
    invoke<CloneStatus>("clone_voice", { op })
      .then((s) => (setSt(s), setErr(null)))
      .catch((e) => setErr(errorText(e)));
  useEffect(() => {
    void api.settingsAll().then((r) => {
      setMins(String(parseIdleMins(r[IDLE_KEY])));
      setNr(parseNotReady(r[NOT_READY_KEY]));
    }).catch(() => {});
    void call("status");
    const t = setInterval(() => void call("status"), 5000);
    return () => clearInterval(t);
  }, []);
  const saveMins = () => {
    const n = idleInput(mins);
    setMins(String(n));
    void api.settingsSet(IDLE_KEY, String(n)).catch((e) => setErr(errorText(e)));
  };
  const pick = (id: NotReady) => {
    setNr(id);
    void api.settingsSet(NOT_READY_KEY, id).catch((e) => setErr(errorText(e)));
  };
  return (
    <div className="vp-stack" aria-label="Justin's voice on demand">
      <label className="small row" style={{ gap: 6, flexWrap: "wrap" }}>
        Unload Justin's voice when idle{" "}
        <input className="input" type="number" min={0} max={240} style={{ width: 70 }} value={mins} onChange={(e) => setMins(e.target.value)} onBlur={saveMins} onKeyDown={(e) => e.key === "Enter" && saveMins()} aria-label="Minutes idle before Justin's voice unloads" />
        <span>minutes <span className="muted">· 0 = never. Frees about 2.6 GB of graphics memory; set lines still play from the cache.</span></span>
      </label>
      <label className="small row" style={{ gap: 6, flexWrap: "wrap" }}>
        If Justin isn't ready{" "}
        <select className="input" value={nr} onChange={(e) => pick(e.target.value as NotReady)} aria-label="If Justin isn't ready">
          {NOT_READY_CHOICES.map((c) => (
            <option key={c.id} value={c.id}>{c.label}</option>
          ))}
        </select>
      </label>
      <div className="row small" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <span className="muted" role="status">{statusText(st)}</span>
        {st && !st.loaded && !st.loading && <button className="btn btn-sm" onClick={() => void call("load")}>Load now</button>}
        {st?.loaded && st.ours && <button className="btn btn-sm" onClick={() => void call("unload")}>Unload now</button>}
      </div>
      {err && <p className="small tone-warn">{err}</p>}
    </div>
  );
}
