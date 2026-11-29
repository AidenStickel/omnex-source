import { useProviders } from "../lib/providers";

/** Value format: "providerId::modelId". */
/** emptyLabel (5.6): adds a first option with an empty value, e.g. "Workflow default", so an unset value never looks like a real model. */
export function ModelPicker(props: { value: string; onChange: (v: string) => void; disabled?: boolean; emptyLabel?: string }) {
  const { statuses, models, errors } = useProviders();
  const [vp, vm] = props.value.split("::");
  const knownValue = statuses.some((p) => p.id === vp && (models.get(p.id) ?? []).some((m) => m.id === vm));

  return (
    <select
      className="select model-picker"
      value={props.value}
      onChange={(e) => props.onChange(e.target.value)}
      disabled={props.disabled}
      aria-label="Model"
    >
      {props.emptyLabel !== undefined && <option value="">{props.emptyLabel}</option>}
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
