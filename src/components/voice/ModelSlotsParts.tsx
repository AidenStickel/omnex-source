// Parts of the Models section: the Advanced settings override per slot and the automatic switching rules.
import { useState } from "react";
import { errorText } from "../../lib/api";
import { modelSlots } from "../../lib/modelSlotsApi";
import type { Board, ModelSettings, SlotView } from "../../lib/voice/modelSlots";

const FIELDS: { key: keyof ModelSettings; label: string; hint: string; text?: boolean }[] = [
  { key: "context", label: "Context size", hint: "tokens" },
  { key: "gpuLayers", label: "Card layers", hint: "-1 = all, 0 = none" },
  { key: "threads", label: "Threads", hint: "processor threads" },
  { key: "quant", label: "Quantization", hint: "e.g. Q4_K_M", text: true },
];

/** Omnex's choice is shown as the placeholder; a filled field overrides it. */
export function ModelAdvanced({ v, onLine }: { v: SlotView; onLine: (s: string) => void }) {
  const [form, setForm] = useState<Record<string, string>>({});
  const saved = (k: keyof ModelSettings) => {
    const own = v.settings[k] !== v.autoSettings[k] ? v.settings[k] : null;
    return own === null || own === undefined ? "" : String(own);
  };
  const val = (k: keyof ModelSettings) => form[k] ?? saved(k);
  const save = (clear: boolean) => {
    const s: ModelSettings = {};
    if (!clear) {
      for (const f of FIELDS) {
        const t = val(f.key).trim();
        if (!t) continue;
        if (f.text) s.quant = t;
        else if (Number.isFinite(Number(t))) (s as Record<string, number>)[f.key] = Math.round(Number(t));
      }
    }
    void modelSlots
      .settings(v.slot, s)
      .then(() => { setForm({}); onLine(clear ? `${v.label}: back to Omnex's settings.` : `${v.label}: your settings are saved.`); })
      .catch((e) => onLine(errorText(e)));
  };
  return (
    <div className="ms-adv small">
      {FIELDS.map((f) => (
        <label key={f.key}>
          {f.label}
          <input className="input" value={val(f.key)} placeholder={v.autoSettings[f.key] === null || v.autoSettings[f.key] === undefined ? "—" : `${v.autoSettings[f.key]} (auto)`} title={f.hint} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
        </label>
      ))}
      <div className="row">
        <button className="btn btn-sm" onClick={() => save(false)}>Save</button>
        <button className="btn btn-sm" onClick={() => save(true)}>Use Omnex's choice</button>
      </div>
      <span className="muted">Used when Omnex loads or tests this model (LM Studio: context; Ollama: context, layers, threads).</span>
    </div>
  );
}

export function ModelAuto({ b, onLine }: { b: Board; onLine: (s: string) => void }) {
  const set = (k: "onFailure" | "gameMode" | "byDifficulty", on: boolean) =>
    void modelSlots.auto({ [k]: on }).then(() => onLine("Saved.")).catch((e) => onLine(errorText(e)));
  const rows: { k: "onFailure" | "gameMode" | "byDifficulty"; label: string }[] = [
    { k: "onFailure", label: "Use the backup when a model or its server fails" },
    { k: "gameMode", label: "Use the Gaming preset while Game mode is on" },
    { k: "byDifficulty", label: "Send hard requests to a stronger Thinking model" },
  ];
  return (
    <fieldset className="ms-auto small">
      <legend>Switch by itself</legend>
      {rows.map((r) => (
        <label key={r.k} className="row">
          <input type="checkbox" checked={b.auto[r.k]} onChange={(e) => set(r.k, e.target.checked)} /> {r.label}
        </label>
      ))}
    </fieldset>
  );
}
