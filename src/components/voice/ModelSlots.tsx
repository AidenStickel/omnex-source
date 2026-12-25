// The Models sheet on the Voice page (VoicePage.tsx loads it lazily; `bare` drops its own heading).
// One tile per slot (Thinking, Hearing, Speaking, Wake word, Live words, Fast voice, Eyes) with its main
// and backup, where it runs, expected speed and the last test; presets; the graphics card plan with
// one-click priority; quiet notes from the weekly check; downloads with progress and time left.
import { lazy, Suspense, useEffect, useState } from "react";
import { MODEL_SLOTS_OPEN, modelSlots } from "../../lib/modelSlotsApi";
import { beforeAfter, ms, PLACE_LABEL, progressText, size, slotLabel, SLOTS, type Board, type SlotKey, type SlotView } from "../../lib/voice/modelSlots";
import { goBack, usePreset } from "./modelSlotActions";
import { ModelAdvanced, ModelAuto } from "./ModelSlotsParts";
import { useModelBoard } from "./useModelBoard";
import "../../modelslots.css";

const Popup = lazy(() => import("./ModelSlotPopup"));

function SystemLine({ b }: { b: Board }) {
  const s = b.system;
  const acc = Object.entries(s.accel).filter(([, on]) => on).map(([k]) => k.toUpperCase());
  return (
    <p className="small muted ms-system">
      {s.gpuName || "No graphics card found"}{s.vramMb ? ` · ${size(s.vramMb)} card` : ""} · {size(s.ramMb)} memory · {s.cores} threads
      {acc.length ? ` · ${acc.join(", ")}` : ""} · {size(s.diskFreeMb)} free on {s.modelsDrive}
      {s.notes.map((n) => <span key={n} className="warn-text"> · {n}</span>)}
    </p>
  );
}

function Tile({ v, onOpen, onLine }: { v: SlotView; onOpen: () => void; onLine: (s: string) => void }) {
  const [adv, setAdv] = useState(false);
  const hint = SLOTS.find((s) => s.key === v.slot)?.hint;
  const cur = v.recs.find((r) => r.current);
  return (
    <div className={`ms-tile${v.onBackup ? " backup" : ""}`} id={`ms-${v.slot}`}>
      <div className="row">
        <b className="grow">{v.label}</b>
        <span className={`ms-place ${v.row.place}`} title={v.row.reason}>{PLACE_LABEL[v.row.place] ?? v.row.place}{v.row.place === "partial" ? ` ${v.row.gpuPct}%` : ""}</span>
      </div>
      <div className="muted small">{hint}</div>
      <div className="ms-main">{v.main?.name ?? "None"}</div>
      <div className="small muted">
        {cur ? `${cur.measured ? "Measured" : "Expected"} ${ms(cur.estMs)} · ` : ""}Backup: {v.backup?.name ?? "none"}
      </div>
      {v.note && <div className="small warn-text">{v.note}</div>}
      {v.last && <div className="small" title={v.last.message}>{beforeAfter(v.last)}</div>}
      <div className="row ms-actions">
        <button className="btn btn-sm btn-primary" onClick={onOpen}>Change…</button>
        {v.previous && <button className="btn btn-sm" title={`Back to ${v.previous.name}`} onClick={() => void goBack(v.slot).then(onLine)}>Go back</button>}
        <button className="btn btn-sm" aria-expanded={adv} onClick={() => setAdv(!adv)}>Advanced</button>
      </div>
      {adv && <ModelAdvanced v={v} onLine={onLine} />}
    </div>
  );
}

export default function ModelSlots({ bare = false }: { bare?: boolean }) {
  const { board, error, reload } = useModelBoard();
  const [open, setOpen] = useState<SlotKey | null>(null);
  const [line, setLine] = useState("");
  const [saving, setSaving] = useState("");
  useEffect(() => {
    const focus = sessionStorage.getItem("omnex.modelSlotsFocus");
    if (focus) {
      sessionStorage.removeItem("omnex.modelSlotsFocus");
      document.getElementById(`ms-${focus}`)?.scrollIntoView({ block: "center" });
    }
    const on = (e: Event) => {
      const slot = (e as CustomEvent<{ slot?: SlotKey }>).detail?.slot;
      if (slot) document.getElementById(`ms-${slot}`)?.scrollIntoView({ block: "center" });
    };
    window.addEventListener(MODEL_SLOTS_OPEN, on);
    return () => window.removeEventListener(MODEL_SLOTS_OPEN, on);
  }, [board !== null]);
  const say = (s: string) => { setLine(s); reload(); };
  if (!board) return <section className="ms-section"><h3>Models</h3><p className="muted small">{error || "Reading this PC…"}</p></section>;
  const view = board.slots.find((v) => v.slot === open);
  return (
    <section className="ms-section" aria-label="Models for each voice task">
      <div className="row">
        {bare ? <span className="grow" /> : <h3 className="grow">Models</h3>}
        <button className="btn btn-sm" onClick={() => reload(true)} title="Read this PC again">Refresh</button>
      </div>
      <SystemLine b={board} />
      {board.notes.map((n) => (
        <p key={n.id} className="small ms-note">
          {n.text} {n.slot && <button className="link-btn" onClick={() => setOpen(n.slot!)}>See</button>} <button className="link-btn" onClick={() => void modelSlots.dismiss(n.id).then(() => reload())}>Dismiss</button>
        </p>
      ))}
      {line && <p className="small ms-line">{line}</p>}
      {board.jobs.filter((j) => j.stage !== "done" || Date.now() - Number(j.id.split("-")[0]) < 60_000).map((j) => (
        <p key={j.id} className={`small ms-job ${j.stage}`}>
          <b>{slotLabel(j.slot)}</b> {j.model}: <code>{j.stage === "downloading" ? progressText(j.pct, j.etaS) : j.stage}</code> {j.line}
        </p>
      ))}
      <div className="ms-presets row" role="group" aria-label="Presets">
        {board.presets.map((p) => (
          <button key={p.name} className={`btn btn-sm${board.activePreset === p.name ? " on" : ""}`} title={p.about} onClick={() => void usePreset(p.name).then(say)}>
            {p.name}
          </button>
        ))}
        <input className="input ms-preset-name" placeholder="Save these as…" value={saving} maxLength={40} onChange={(e) => setSaving(e.target.value)} />
        <button className="btn btn-sm" disabled={!saving.trim()} onClick={() => void modelSlots.presetSave(saving.trim()).then(() => { setSaving(""); say(`Saved “${saving.trim()}”.`); })}>Save</button>
      </div>
      <div className="ms-grid">
        {board.slots.map((v) => <Tile key={v.slot} v={v} onOpen={() => setOpen(v.slot)} onLine={say} />)}
      </div>
      <div className="ms-plan">
        <b>Graphics card</b> <span className="small muted">{board.plan.summary} {board.plan.othersMb ? `Other programs hold ${size(board.plan.othersMb)}.` : ""}</span>
        <ol className="small">
          {board.plan.rows.map((r) => (
            <li key={r.slot ?? r.model}>
              {slotLabel(r.slot)}: {PLACE_LABEL[r.place]}{r.place === "partial" ? ` ${r.gpuPct}%` : ""} <span className="muted">({r.reason})</span>
              {r.place !== "gpu" && r.slot && <button className="link-btn" onClick={() => void modelSlots.promote(r.slot!).then(() => say(`${slotLabel(r.slot)} gets the card first now.`))}>Give it the card</button>}
            </li>
          ))}
        </ol>
        <button className="link-btn small" onClick={() => void modelSlots.resetPriority().then(() => say("Back to the Voice mode order."))}>Reset the order</button>
      </div>
      <ModelAuto b={board} onLine={say} />
      <p className="small muted">Recommendations v{board.catalogVersion} ({board.catalogUpdated}). {board.basis}</p>
      {view && (
        <Suspense fallback={null}>
          <Popup view={view} onClose={() => setOpen(null)} onDone={(s) => say(s)} />
        </Suspense>
      )}
    </section>
  );
}
