// Tune everything: one tunable's row (label, plain-words help, its control, the default and a ↺ reset) and the
// value formatting the panel shares. The panel is TunePanel.tsx.
import { memo, useEffect, useState } from "react";
import type { AnyDef } from "../../../lib/companion/tuneKit";

/** A value in plain words: 180000 ms → "3 min", 0.35 odds → "35%". */
export function fmtValue(d: AnyDef, v: unknown): string {
  if (d.type === "switch") return v ? "On" : "Off";
  if (d.type === "lines") {
    const n = (v as readonly string[]).length;
    return `${n} line${n === 1 ? "" : "s"}`;
  }
  if (d.type !== "slider") return String(v) || "(empty)";
  const n = Number(v);
  if (d.unit === "odds") return `${Math.round(n * 1000) / 10}%`;
  if (d.unit === "ms") return fmtMs(n);
  if (d.unit === "s") return fmtMs(n * 1000);
  const r = Math.round(n * 1000) / 1000;
  return d.unit ? `${r}${d.unit === "×" || d.unit === "%" ? "" : " "}${d.unit}` : String(r);
}

function fmtMs(ms: number): string {
  const a = Math.abs(ms);
  const sign = ms < 0 ? "−" : "";
  if (a < 1000) return `${sign}${Math.round(a)} ms`;
  if (a < 60_000) return `${sign}${Math.round(a / 100) / 10} s`;
  if (a < 3_600_000) return `${sign}${Math.round(a / 6000) / 10} min`;
  return `${sign}${Math.round(a / 360_000) / 10} h`;
}

type Props = { d: AnyDef; value: unknown; changed: boolean; onSet: (key: string, v: unknown) => void };

function Control({ d, value, onSet }: Omit<Props, "changed">) {
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => setDraft(null), [value]);
  switch (d.type) {
    case "slider": {
      const n = Number(value);
      return (
        <span className="tn-slider">
          <input type="range" min={d.min} max={d.max} step={d.step} value={n} aria-label={d.label} aria-valuetext={fmtValue(d, n)} onChange={(e) => onSet(d.key, Number(e.target.value))} />
          <input
            className="input tn-num"
            type="number"
            min={d.min}
            max={d.max}
            step={d.step}
            value={draft ?? String(n)}
            aria-label={`${d.label} value`}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => draft !== null && draft.trim() !== "" && onSet(d.key, Number(draft))}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
          <small className="tn-fmt">{fmtValue(d, n)}</small>
        </span>
      );
    }
    case "switch":
      return (
        <button className={`tn-switch${value ? " on" : ""}`} role="switch" aria-checked={!!value} aria-label={d.label} onClick={() => onSet(d.key, !value)}>
          <i />
        </button>
      );
    case "choice":
      return (
        <select className="input tn-sel" value={String(value)} aria-label={d.label} onChange={(e) => onSet(d.key, e.target.value)}>
          {d.choices.map((c, i) => <option key={c} value={c}>{d.labels?.[i] ?? (c || "(none)")}</option>)}
        </select>
      );
    case "text":
      return <input className="input tn-text" value={draft ?? String(value)} maxLength={d.max} aria-label={d.label} placeholder={d.default} onChange={(e) => setDraft(e.target.value)} onBlur={() => draft !== null && onSet(d.key, draft)} />;
    case "lines": {
      const text = draft ?? (value as readonly string[]).join("\n");
      return (
        <textarea
          className="input tn-lines"
          rows={Math.min(8, Math.max(2, text.split("\n").length))}
          value={text}
          aria-label={d.label}
          placeholder={d.default.join("\n")}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => draft !== null && onSet(d.key, draft.split("\n"))}
        />
      );
    }
  }
}

/** One tunable. Memoized: typing in the search box or moving another slider doesn't redraw it. */
export const TuneRow = memo(function TuneRow(props: Props) {
  const { d, changed } = props;
  return (
    <div className={`tn-row${changed ? " changed" : ""}`}>
      <div className="tn-head">
        <span className="tn-label">
          {changed && <i className="tn-dot" title="Changed from the default" aria-label="Changed" />}
          {d.label}
        </span>
        <small className="tn-def" title={d.type === "lines" ? d.default.join("\n") : undefined}>Default {fmtValue(d, d.default)}</small>
        <button className="tn-reset" disabled={!changed} onClick={() => props.onSet(d.key, undefined)} title="Back to the default" aria-label={`Reset ${d.label}`}>↺</button>
      </div>
      <p className="tn-help">
        {d.help}
        {d.type === "lines" && " One line per row; he picks one. Empty = the built-in lines."}
      </p>
      <Control d={d} value={props.value} onSet={props.onSet} />
    </div>
  );
});
