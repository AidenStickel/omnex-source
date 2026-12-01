import { useProviders } from "../lib/providers";

/** 5.8 (N58): quick choices on top: the first available model that fits, subscriptions first. */
const QUICK: { id: string; label: string; re: RegExp }[] = [
  { id: "fast", label: "Fast", re: /haiku|mini|flash|fast|small/i },
  { id: "thinking", label: "Thinking", re: /opus|\bo[34]\b|o[34]-|reason|think|gpt-5(?!.*(mini|nano))/i },
  { id: "code", label: "Best for code", re: /codex|sonnet|coder|code/i },
];
const ORDER = ["claude-cli", "codex-cli", "anthropic", "openai", "gemini", "openrouter"];

/** Value format: "providerId::modelId". */
/** emptyLabel (5.6): adds a first option with an empty value, e.g. "Workflow default", so an unset value never looks like a real model. */
/** quick (5.8): Fast / Thinking / Best for code on top; onQuick tells the caller which one was picked. */
export function ModelPicker(props: { value: string; onChange: (v: string) => void; disabled?: boolean; emptyLabel?: string; quick?: boolean; onQuick?: (id: string) => void }) {
  const { statuses, models, errors } = useProviders();
  const [vp, vm] = props.value.split("::");
  const knownValue = statuses.some((p) => p.id === vp && (models.get(p.id) ?? []).some((m) => m.id === vm));
  const ready = [...statuses].filter((p) => p.available && !p.blockedByOffline).sort((a, b) => (ORDER.indexOf(a.id) + 1 || 99) - (ORDER.indexOf(b.id) + 1 || 99));
  const quick = props.quick
    ? QUICK.map((q) => {
        for (const p of ready) {
          const m = (models.get(p.id) ?? []).find((x) => q.re.test(x.id) || q.re.test(x.label));
          if (m) return { ...q, value: `${p.id}::${m.id}`, model: m.label };
        }
        return null;
      }).filter((x): x is NonNullable<typeof x> => !!x)
    : [];

  return (
    <select
      className="select model-picker"
      value={props.value}
      onChange={(e) => {
        const v = e.target.value;
        if (v.startsWith("quick:")) {
          const q = quick.find((x) => `quick:${x.id}` === v);
          if (q) { props.onChange(q.value); props.onQuick?.(q.id); }
          return;
        }
        props.onChange(v);
      }}
      disabled={props.disabled}
      aria-label="Model"
    >
      {props.emptyLabel !== undefined && <option value="">{props.emptyLabel}</option>}
      {quick.length > 0 && (
        <optgroup label="Quick picks">
          {quick.map((q) => <option key={q.id} value={`quick:${q.id}`}>{q.label} · {q.model}</option>)}
        </optgroup>
      )}
      {!knownValue && vp && <option value={props.value}>{vm} ({vp})</option>}
      {statuses.map((p) => {
        const list = models.get(p.id);
        const tag = p.kind === "cloud" ? "☁" : p.kind === "local" ? "⌂" : "⚙";
        if (!p.available || p.blockedByOffline) {
          return (
            <optgroup key={p.id} label={`${tag} ${p.label}`}>
              <option disabled value="">
                {p.blockedByOffline ? "Blocked: offline mode is on" : p.detail}
              </option>
            </optgroup>
          );
        }
        return (
          <optgroup key={p.id} label={`${tag} ${p.label}`}>
            {!list && !errors[p.id] && (
              <option disabled value="">
                Loading models…
              </option>
            )}
            {errors[p.id] && (
              <option disabled value="">
                {errors[p.id].slice(0, 80)}
              </option>
            )}
            {list?.length === 0 && (
              <option disabled value="">
                No models installed
              </option>
            )}
            {list?.map((m) => (
              <option key={m.id} value={`${p.id}::${m.id}`}>
                {m.label}
                {m.cloud ? " (cloud-hosted)" : ""}
              </option>
            ))}
          </optgroup>
        );
      })}
    </select>
  );
}
