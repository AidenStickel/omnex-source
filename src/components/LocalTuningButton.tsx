// Local AI speed & computer-use control (4.7.0): a small button next to the
// chat box, shown for local models (Ollama, LM Studio).

import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

interface Tuning {
  speed: "fast" | "balanced" | "quality";
  usage: "light" | "normal" | "max";
}

const SPEED: [Tuning["speed"], string, string][] = [
  ["fast", "Fast", "Short answers, small memory. Quickest replies."],
  ["balanced", "Balanced", "Good answers at normal speed."],
  ["quality", "Quality", "Longer, more thorough answers. Slower."],
];
const USAGE: [Tuning["usage"], string, string][] = [
  ["light", "Light", "Uses ~¼ of your CPU; unloads the model after 1 min."],
  ["normal", "Normal", "Uses ~½ of your CPU; keeps the model loaded 5 min."],
  ["max", "Max", "Uses all CPU cores; keeps the model loaded 30 min."],
];

export function LocalTuningButton() {
  const [open, setOpen] = useState(false);
  const [t, setT] = useState<Tuning>({ speed: "balanced", usage: "normal" });
  useEffect(() => {
    const refresh=()=>void invoke<Tuning>("local_tuning_get").then(setT).catch(() => {});
    refresh(); window.addEventListener("omnex:tuning-changed",refresh);
    return ()=>window.removeEventListener("omnex:tuning-changed",refresh);
  }, []);
  const update = (next: Tuning) => {
    setT(next);
    void invoke<Tuning>("local_tuning_set", { speed: next.speed, usage: next.usage }).catch(() => {});
  };
  const icon = t.speed === "fast" ? "⚡" : t.speed === "quality" ? "◆" : "◐";
  return (
    <span className="template-picker">
      <button
        type="button"
        className="btn btn-ghost"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        title={`Local AI: ${t.speed}, ${t.usage} computer use`}
        aria-label="Local AI speed and computer use"
      >
        {icon}
      </button>
      {open && (
        <div className="popover tuning-pop" role="dialog" aria-label="Local AI speed and computer use">
          <strong>Local AI speed</strong>
          <div className="seg" role="radiogroup" aria-label="Speed">
            {SPEED.map(([id, label, hint]) => (
              <button key={id} role="radio" aria-checked={t.speed === id} className={t.speed === id ? "on" : ""} title={hint} onClick={() => update({ ...t, speed: id })}>
                {label}
              </button>
            ))}
          </div>
          <p className="muted small">{SPEED.find(([id]) => id === t.speed)?.[2]}</p>
          <strong>Computer use</strong>
          <div className="seg" role="radiogroup" aria-label="Computer use">
            {USAGE.map(([id, label, hint]) => (
              <button key={id} role="radio" aria-checked={t.usage === id} className={t.usage === id ? "on" : ""} title={hint} onClick={() => update({ ...t, usage: id })}>
                {label}
              </button>
            ))}
          </div>
          <p className="muted small">{USAGE.find(([id]) => id === t.usage)?.[2]}</p>
          <p className="muted small">Applies to Ollama and LM Studio from your next message.</p>
        </div>
      )}
    </span>
  );
}
