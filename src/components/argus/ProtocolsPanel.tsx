// Argus Control: the protocols on the Companion page. Each one shows what it does in words, with Run, Edit and
// Delete (Reset for an edited ready-made one). "New protocol" opens the editor: describe it in a sentence (the same
// rules as by voice; the home AI only for the parts they don't know) or add steps one by one.
import { useState } from "react";
import { READY, STEP_KINDS, cleanName, describeStep, readBack, remove, upsert, validateStep, type ProtoStep, type Protocol, type StepKind } from "../../lib/argus/control/protocols";
import { parseProtocol } from "../../lib/argus/control/protocolParse";
import { controlLive } from "../../lib/argus/control/state";
import { askYes } from "../../lib/ask";
import type { ControlState } from "./useControl";

async function run(name: string): Promise<string> {
  const { runNamed } = await import("../../lib/argus/control/ops");
  return (await runNamed(name)).say;
}

function Editor(props: { start: Protocol; c: ControlState; onDone: (msg: string) => void }) {
  const [name, setName] = useState(props.start.name);
  const [steps, setSteps] = useState<ProtoStep[]>(props.start.steps);
  const [said, setSaid] = useState("");
  const [note, setNote] = useState("");
  const valid = steps.map((s) => validateStep(s));
  const setStep = (i: number, s: ProtoStep) => setSteps(steps.map((x, j) => (j === i ? s : x)));
  const fromWords = async () => {
    setNote("Working it out…");
    const { makeAi } = await import("../../lib/argus/control/ops");
    const p = await parseProtocol(cleanName(name) || "New", said, controlLive.effects, makeAi(props.c.s));
    setSteps([...steps, ...p.steps]);
    setNote(p.unknown.length ? `Skipped: ${p.unknown.join(", ")}.` : p.usedAi ? "Done (the home AI helped with part of it)." : "Done.");
  };
  const save = async () => {
    const clean = cleanName(name);
    if (!clean) return setNote("Give it a name.");
    const ok = valid.filter(Boolean) as ProtoStep[];
    if (!ok.length) return setNote("Add at least one step.");
    await props.c.saveStore(upsert(props.c.store, { id: props.start.id, name: clean, steps: ok }));
    props.onDone(`Saved ${clean}.`);
  };
  return (
    <div className="ac-editor" aria-label="Protocol editor">
      <label className="ac-field">Name<input className="input" value={name} onChange={(e) => setName(e.target.value.slice(0, 40))} aria-label="Protocol name" placeholder="Movie night" /></label>
      <label className="ac-field">Describe it
        <span className="ac-line">
          <input className="input" value={said} onChange={(e) => setSaid(e.target.value)} aria-label="Describe the protocol" placeholder="dim the lights and open Netflix" />
          <button className="btn btn-sm" disabled={!said.trim()} onClick={() => void fromWords()}>Make steps</button>
        </span>
      </label>
      <ol className="ac-steps">
        {steps.map((s, i) => (
          <li key={i} className={valid[i] ? "" : "bad"}>
            <select className="input p2-sel" value={s.kind} aria-label={`Step ${i + 1}`} onChange={(e) => setStep(i, { kind: e.target.value as StepKind, value: s.value })}>
              {STEP_KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
            </select>
            {STEP_KINDS.find((k) => k.kind === s.kind)?.hint ? <input className="input" value={s.value ?? ""} aria-label={`Step ${i + 1} value`} placeholder={STEP_KINDS.find((k) => k.kind === s.kind)?.hint} onChange={(e) => setStep(i, { kind: s.kind, value: e.target.value })} /> : <span />}
            <button className="btn btn-sm btn-ghost" aria-label={`Remove step ${i + 1}`} onClick={() => setSteps(steps.filter((_, j) => j !== i))}>✕</button>
          </li>
        ))}
      </ol>
      <span className="ac-line">
        <button className="btn btn-sm" onClick={() => setSteps([...steps, { kind: "say", value: "" }])}>Add a step</button>
        <span className="grow" />
        <button className="btn btn-sm btn-ghost" onClick={() => props.onDone("")}>Cancel</button>
        <button className="btn btn-sm btn-primary" onClick={() => void save()}>Save protocol</button>
      </span>
      {note && <small className="muted" role="status">{note}</small>}
      {valid.some((v) => !v) && <small className="muted">Steps in red aren't complete and won't be saved.</small>}
    </div>
  );
}

export function ProtocolsPanel(props: { c: ControlState; compact?: boolean }) {
  const { c } = props;
  const [editing, setEditing] = useState<Protocol | null>(null);
  const [msg, setMsg] = useState("");
  const go = async (p: Protocol) => {
    setMsg(`Running ${p.name}…`);
    setMsg(await run(p.name).catch((e) => String(e)));
  };
  if (props.compact)
    return (
      <div className="ac-chips" role="group" aria-label="Run a protocol">
        {c.list.slice(0, 6).map((p) => <button key={p.id} className="btn btn-sm" title={readBack(p)} onClick={() => void go(p)}>{p.name}</button>)}
        {msg && <small className="muted ac-msg" role="status">{msg}</small>}
      </div>
    );
  return (
    <div className="ac-protos">
      <p className="muted small">Say “Argus, engage gaming protocol”, or make your own: “Argus, create a protocol called movie night that dims the lights and opens Netflix” (or “… called House Party: dim the lights to purple, open Spotify, set volume to 60”). “Change House Party to …”, “rename the House Party protocol to …” and “delete …” work too. “Stand down” goes back to normal.</p>
      {editing ? (
        <Editor start={editing} c={c} onDone={(m) => (setEditing(null), setMsg(m))} />
      ) : (
        <button className="btn btn-sm" onClick={() => setEditing({ id: "", name: "", steps: [] })}>New protocol</button>
      )}
      <ul className="ac-list">
        {c.list.map((p) => {
          const edited = p.builtIn && c.store.list.some((x) => x.id === p.id);
          return (
            <li key={p.id} aria-label={`${p.name} protocol`}>
              <span className="t"><b>{p.name}</b>{p.builtIn && <em className="muted"> ready-made{edited ? ", edited" : ""}</em>}<small className="muted">{p.steps.map(describeStep).join(" · ") || "No steps"}</small></span>
              <span className="ac-line">
                <button className="btn btn-sm btn-primary" onClick={() => void go(p)}>Run</button>
                <button className="btn btn-sm" onClick={() => setEditing(p)}>Edit</button>
                {edited ? <button className="btn btn-sm btn-ghost" onClick={() => void c.saveStore(remove(c.store, p.id))}>Reset</button>
                  : <button className="btn btn-sm btn-ghost" aria-label={`Delete ${p.name}`} onClick={() => void askYes(`Delete the ${p.name} protocol?`).then((y) => (y ? c.saveStore(remove(c.store, p.id, true)) : undefined))}>Delete</button>}
              </span>
            </li>
          );
        })}
      </ul>
      {c.store.hidden.length > 0 && (
        <button className="btn btn-sm btn-ghost" onClick={() => void c.saveStore({ ...c.store, hidden: [] })}>Show hidden ready-made protocols ({READY.filter((r) => c.store.hidden.includes(r.id)).map((r) => r.name).join(", ")})</button>
      )}
      {msg && <small className="muted ac-msg" role="status">{msg}</small>}
    </div>
  );
}
