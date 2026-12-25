// The quick switcher in the voice panel: a small "Models" menu with a picker per slot and the presets.
// Loaded only when the panel opens (VoiceControl.tsx imports it lazily).
import { useState } from "react";
import { openModels } from "../../lib/modelSlotsApi";
import { ms, type Board } from "../../lib/voice/modelSlots";
import { pickModel, usePreset } from "./modelSlotActions";
import { useModelBoard } from "./useModelBoard";
import "../../modelslots.css";

function Menu({ board, onLine }: { board: Board; onLine: (s: string) => void }) {
  const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<string>) => {
    setBusy(true);
    onLine("Testing…");
    onLine(await f());
    setBusy(false);
  };
  return (
    <div className="ms-quick-menu" role="menu">
      {board.slots.map((v) => (
        <label key={v.slot} className="row small">
          <span className="grow">{v.label}</span>
          <select
            className="input"
            disabled={busy}
            value={v.main?.id ?? ""}
            onChange={(e) => {
              const r = v.recs.find((x) => x.model.id === e.target.value);
              if (r) void run(() => pickModel(v.slot, r));
            }}
          >
            {v.recs.filter((r) => r.fit.color !== "red").map((r) => (
              <option key={r.model.id} value={r.model.id}>
                {r.fit.color === "green" ? "●" : "◐"} {r.model.name} · {ms(r.estMs)}{r.model.installed ? "" : " · download"}
              </option>
            ))}
          </select>
        </label>
      ))}
      <div className="row small">
        {board.presets.slice(0, 6).map((p) => (
          <button key={p.name} className={`btn btn-sm${board.activePreset === p.name ? " on" : ""}`} disabled={busy} title={p.about} onClick={() => void run(() => usePreset(p.name))}>
            {p.name}
          </button>
        ))}
      </div>
      <button className="link-btn small" onClick={() => openModels()}>
        All models and recommendations…
      </button>
    </div>
  );
}

/** The Voice page home: the same pickers, always open (Thinking, Hearing, Speaking…). */
export function ModelPickers() {
  const { board } = useModelBoard();
  const [line, setLine] = useState("");
  if (!board) return <p className="muted small">Loading models…</p>;
  return (
    <div className="card vp-models">
      <h4>Models</h4>
      <Menu board={board} onLine={setLine} />
      {line && <p className="small ms-line">{line}</p>}
    </div>
  );
}

export default function ModelQuickSwitch() {
  const { board } = useModelBoard();
  const [open, setOpen] = useState(false);
  const [line, setLine] = useState("");
  return (
    <span className="ms-quick">
      <button className="btn btn-sm" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(!open)} title="Switch models for Thinking, Hearing, Speaking and more">
        Models ▾
      </button>
      {open && board && (
        <div className="ms-quick-pop">
          <Menu board={board} onLine={setLine} />
          {line && <p className="small ms-line">{line}</p>}
        </div>
      )}
    </span>
  );
}
