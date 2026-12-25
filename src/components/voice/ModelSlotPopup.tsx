// The recommendation popup for one slot: every model ranked "balanced for this PC" with a one-line reason,
// whether it fits (green / yellow / red), ratings 1–10, expected speed here, size and license.
import { useState } from "react";
import { openBrain } from "../../lib/brain";
import { modelSlots } from "../../lib/modelSlotsApi";
import { ms, size, type Rec, type SlotView } from "../../lib/voice/modelSlots";
import { pickModel } from "./modelSlotActions";

const SOURCE: Record<string, string> = { omnex: "Omnex", lmstudio: "LM Studio", ollama: "Ollama", huggingface: "Hugging Face" };

function Ratings({ r }: { r: Rec }) {
  const x = r.model.ratings;
  const smart = r.model.slot === "thinking" || r.model.slot === "eyes" ? "Smarts" : "Accuracy";
  return (
    <span className="ms-ratings" aria-label="Ratings out of 10">
      <span title={`${smart} for this task`}>{smart} {x.accuracy}</span>
      <span title="Speed">Speed {x.speed}</span>
      <span title="Quality">Quality {x.quality}</span>
      <b title="Overall for this task">Overall {x.overall}</b>
    </span>
  );
}

export default function ModelSlotPopup({ view, onClose, onDone }: { view: SlotView; onClose: () => void; onDone: (line: string) => void }) {
  const [busy, setBusy] = useState("");
  const [line, setLine] = useState("");
  const act = async (id: string, f: () => Promise<string>) => {
    setBusy(id);
    const out = await f();
    setBusy("");
    setLine(out);
    onDone(out);
  };
  return (
    <div className="modal-backdrop" onMouseDown={() => !busy && onClose()}>
      <div className="modal ms-popup" role="dialog" aria-modal="true" aria-label={`${view.label} models`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="row">
          <b className="grow">{view.label}: recommended for this PC</b>
          <button className="icon-btn" onClick={onClose} aria-label="Close" disabled={!!busy}>✕</button>
        </div>
        <p className="muted small">
          Ranked for this PC. Every switch runs a quick test first; the old model stays one click away.
          {view.slot === "thinking" && <> For a deeper test that also tunes the new model, use the portable brain's <button className="link-btn" onClick={() => { onClose(); openBrain(); }}>Switch with tests</button>; this slot follows it.</>}
        </p>
        {line && <p className="small ms-line">{line}</p>}
        <ul className="ms-recs">
          {view.recs.map((r) => (
            <li key={r.model.id} className={r.current ? "current" : ""}>
              <div className="row">
                <span className={`ms-fit ${r.fit.color}`} title={r.fit.label} aria-label={r.fit.label} />
                <b className="grow">{r.model.name}{r.current && <span className="muted small"> · in use</span>}</b>
                <span className="muted small">{SOURCE[r.model.source] ?? r.model.source}</span>
              </div>
              <div className="small">{r.reason}</div>
              <div className="small muted ms-facts">
                <span className={`ms-fit-label ${r.fit.color}`}>{r.fit.label}</span>
                <span>{r.measured ? "Measured here" : "Expected here"}: {ms(r.estMs)}</span>
                <span>{size(r.model.sizeMb)}</span>
                <span>{r.model.license}</span>
                {r.model.installed ? <span>On this PC</span> : <span>Download needed</span>}
              </div>
              <Ratings r={r} />
              {r.model.note && <div className="small muted">{r.model.note}</div>}
              <div className="row ms-actions">
                {!r.current && (
                  <button className="btn btn-sm btn-primary" disabled={!!busy || r.fit.color === "red"} onClick={() => void act(r.model.id, () => pickModel(view.slot, r))}>
                    {busy === r.model.id ? "Testing…" : r.model.installed ? "Test and use" : "Get, test and use"}
                  </button>
                )}
                {!r.current && r.model.installed && view.backup?.id !== r.model.id && (
                  <button className="btn btn-sm" disabled={!!busy} onClick={() => void act(`b:${r.model.id}`, async () => { await modelSlots.setBackup(view.slot, r.model.id); return `${r.model.name} is the backup now.`; })}>
                    Make backup
                  </button>
                )}
                {r.model.installed && (
                  <button className="btn btn-sm" disabled={!!busy} title="About 30 seconds; the measured speed replaces the estimate" onClick={() => void act(`t:${r.model.id}`, async () => {
                    const t = await modelSlots.benchmark(view.slot, r.model.id);
                    if (t.needsServer) return "Start its server first (Test and use asks to start it).";
                    return t.skipped ? t.notes.join(" ") : t.error ? `Test failed: ${t.error}` : `${t.passed}/${t.total} right, ${ms(t.ms)} each.`;
                  })}>
                    {busy === `t:${r.model.id}` ? "Testing…" : "Quick test"}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
