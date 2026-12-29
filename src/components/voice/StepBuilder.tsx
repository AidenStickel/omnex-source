// The step builder: pick an action from voice control's list, fill in its details, reorder, add and remove.
// A detail may use a blank from the phrase ({thing}). Up to 20 steps.
import { ACTIONS, actionDef, PAGE_IDS, pageLabel, type ArgValue, type ParamDef, type Step } from "../../lib/voice/commands";
import { MAX_CUSTOM_STEPS } from "../../lib/voice/custom";
import { describeLearnedStep, type ScanTarget } from "../../lib/voice/learned";

const HIDDEN = new Set(["macro_create", "macro_rename", "macro_delete", "undo", "repeat"]);
const GROUPS = [...new Set(ACTIONS.map((a) => a.group))];

function Field(props: { p: ParamDef; value: ArgValue | undefined; set: (v: ArgValue | undefined) => void }) {
  const { p, value, set } = props;
  const label = `${p.describe}${p.required ? "" : " (optional)"}`;
  if (p.type === "bool") return <label className="small row" style={{ gap: 4 }}><input type="checkbox" checked={value === true} onChange={(e) => set(e.target.checked)} /> {p.name}</label>;
  const opts = p.type === "enum" ? p.values ?? [] : p.type === "page" ? PAGE_IDS : p.type === "theme" ? ["dark", "light"] : p.type === "direction" ? ["up", "down", "top", "bottom"] : null;
  if (opts) {
    return (
      <select className="input" aria-label={p.name} title={label} value={typeof value === "string" ? value : ""} onChange={(e) => set(e.target.value || undefined)}>
        <option value="">{p.required ? `Pick ${p.name}…` : `${p.name}: any`}</option>
        {opts.map((o) => <option key={o} value={o}>{p.type === "page" ? pageLabel(o) : o}</option>)}
      </select>
    );
  }
  return <input className="input" aria-label={p.name} placeholder={label} title={label} value={typeof value === "string" ? value : ""} onChange={(e) => set(e.target.value === "" ? undefined : e.target.value)} />;
}

export function StepBuilder(props: { steps: Step[]; setSteps: (s: Step[]) => void; targets: Record<string, ScanTarget> }) {
  const { steps, setSteps } = props;
  const put = (i: number, st: Step) => setSteps(steps.map((s, j) => (j === i ? st : s)));
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= steps.length) return;
    const next = [...steps];
    [next[i], next[j]] = [next[j], next[i]];
    setSteps(next);
  };
  const known = Object.values(props.targets).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="stack" style={{ gap: 6 }}>
      {steps.map((st, i) => {
        const def = actionDef(st.action);
        return (
          <div key={i} className="row small" style={{ gap: 6, alignItems: "center", flexWrap: "wrap" }} role="group" aria-label={`Step ${i + 1}`}>
            <strong>{i + 1}.</strong>
            <select className="input" aria-label={`Action for step ${i + 1}`} value={st.action} onChange={(e) => put(i, { action: e.target.value, args: {} })}>
              {known.length > 0 && <option value="open_target">Open a scanned app, project or folder</option>}
              {GROUPS.map((g) => (
                <optgroup key={g} label={g}>
                  {ACTIONS.filter((a) => a.group === g && !HIDDEN.has(a.id)).map((a) => <option key={a.id} value={a.id}>{a.describe}</option>)}
                </optgroup>
              ))}
            </select>
            {st.action === "open_target" ? (
              <select className="input" aria-label="What to open" value={String(st.args.target ?? "")} onChange={(e) => put(i, { action: "open_target", args: e.target.value ? { target: e.target.value, label: props.targets[e.target.value]?.name ?? "" } : {} })}>
                <option value="">Pick…</option>
                {known.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.kind})</option>)}
              </select>
            ) : (
              def?.params.map((p) => (
                <Field key={p.name} p={p} value={st.args[p.name]} set={(v) => {
                  const args = { ...st.args };
                  if (v === undefined) delete args[p.name];
                  else args[p.name] = v;
                  put(i, { ...st, args });
                }} />
              ))
            )}
            <span className="muted grow">{describeLearnedStep(st, props.targets)}</span>
            <button className="link-btn" aria-label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
            <button className="link-btn" aria-label={`Move step ${i + 1} down`} disabled={i === steps.length - 1} onClick={() => move(i, 1)}>↓</button>
            <button className="link-btn" aria-label={`Remove step ${i + 1}`} onClick={() => setSteps(steps.filter((_, j) => j !== i))}>Remove</button>
          </div>
        );
      })}
      <div>
        <button className="btn btn-sm" disabled={steps.length >= MAX_CUSTOM_STEPS} onClick={() => setSteps([...steps, { action: "open_app", args: {} }])}>Add a step</button>
        <span className="muted small"> {steps.length}/{MAX_CUSTOM_STEPS} steps</span>
      </div>
    </div>
  );
}
