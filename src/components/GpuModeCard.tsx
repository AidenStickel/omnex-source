// N176: one button decides who gets the graphics card: Code, Images or Game. Shown on AI & Setup
// beside the home engine card, built from the same Connections pieces. The Rust side is src-tauri/src/modes.rs.

import { Fragment, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { errorText } from "../lib/api";
import { GPU_MODES, GPU_MODE_HINT, GPU_MODE_LABEL, memoryLine, offerGame, reportLine, statusLine, type GpuMode, type GpuModeState, type GpuReport } from "../lib/gpuMode";
import { ConnRow, GroupCard } from "../pages/ConnectionsPage";
import { Switch } from "./server/common";
import "../server.css";

const STEP_CLASS: Record<string, string> = { ok: "", warn: "warn-text", muted: "muted" };

/** The three mode buttons. Used here and in the tray popover. */
export function GpuModeButtons({ mode, busy, onPick }: { mode: GpuMode | null; busy: boolean; onPick: (m: GpuMode) => void }) {
  return (
    <div className="seg" role="radiogroup" aria-label="Graphics card mode">
      {GPU_MODES.map((m) => (
        <button key={m} role="radio" aria-checked={mode === m} className={mode === m ? "on" : ""} disabled={busy} title={GPU_MODE_HINT[m]} onClick={() => onPick(m)}>
          {GPU_MODE_LABEL[m]}
        </button>
      ))}
    </div>
  );
}

/** Reads the mode every few seconds and after each switch; `pick` switches. */
export function useGpuMode(): { state: GpuModeState | null; busy: boolean; error: string; pick: (m: GpuMode) => void; reload: () => void } {
  const [state, setState] = useState<GpuModeState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const reload = () => void invoke<GpuModeState>("gpu_mode_get").then(setState).catch((e) => setError(errorText(e)));
  useEffect(() => {
    reload();
    const t = window.setInterval(reload, 5000);
    const off = listen<GpuReport>("gpu-mode-changed", () => reload());
    return () => { window.clearInterval(t); void off.then((f) => f()); };
  }, []);
  const pick = (m: GpuMode) => {
    setBusy(true); setError("");
    void invoke<GpuReport>("gpu_mode_set", { mode: m })
      .then(() => reload())
      .catch((e) => { setError(errorText(e)); reload(); })
      .finally(() => setBusy(false));
  };
  return { state, busy, error, pick, reload };
}

export function GpuModeCard() {
  const { state, busy, error, pick, reload } = useGpuMode();
  const [open, setOpen] = useState(false);
  const setAuto = (on: boolean) => void invoke("gpu_mode_auto_set", { on }).then(reload).catch(() => reload());
  const last = state?.last;
  return (
    <GroupCard title="Graphics card" hint="one button decides who gets it" active={state ? 1 : 0} total={1} unit="in use">
      <ConnRow
        iconId="local"
        title="Mode"
        status={busy ? "Switching…" : statusLine(state)}
        tone={busy ? "warn" : state?.mode === "game" ? "ok" : "muted"}
        note={offerGame(state) ? { text: "A full-screen game is running. Choose Game to free the card.", tone: "warn" } : null}
        action={<GpuModeButtons mode={state?.mode ?? null} busy={busy || !state} onPick={pick} />}
        menu={[{ label: open ? "Hide details" : "Details", onClick: () => setOpen(!open) }]}
        open={open}
        onToggle={() => setOpen(!open)}
      >
        <dl className="kv">
          {GPU_MODES.map((m) => <Fragment key={m}><dt>{GPU_MODE_LABEL[m]}</dt><dd>{GPU_MODE_HINT[m]}</dd></Fragment>)}
          <dt>Card memory</dt><dd>{memoryLine(state?.freeMb, state?.totalMb)}</dd>
        </dl>
        <div className="conn-field">
          <Switch on={!!state?.autoGame} disabled={!state} onChange={setAuto} label="Switch to Game by itself when a full-screen game starts, and back when it closes" />
        </div>
        {last && (
          <div className="conn-field">
            <span className="conn-field-label">{reportLine(last)}</span>
            <ul className="small">
              {last.steps.map((s, i) => <li key={i} className={STEP_CLASS[s.tone] ?? ""}>{s.text}</li>)}
            </ul>
          </div>
        )}
      </ConnRow>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
    </GroupCard>
  );
}
