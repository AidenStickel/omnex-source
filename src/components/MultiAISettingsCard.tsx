// Settings → Multi-AI (4.9): Local-First (53), Automatic Fallback order (52),
// Smart Router rules (51) and the Persona Library (57). Self-contained so it
// can be shown in Settings and on the Multi-AI page.

import { useCallback, useEffect, useState } from "react";
import { api, errorText, workspaces, type Project } from "../lib/api";
import { multi, MULTI_KEYS, parseJsonSetting, parseKey, type Persona, type Rule } from "../lib/multi";
import { ModelPicker } from "./ModelPicker";
// Rules and fallbacks run in Rust, so they name a real model (the smart local one), never Smart pick.
const DEFAULT_MODEL = "ollama::qwen4:35b-a3b";
import { LearnedRouter } from "./LearnedRouter";

const RULE_TEMPLATES: { name: string; keywords: string[] }[] = [
  { name: "Code", keywords: ["code", "function", "bug", "compile", "regex", "sql"] },
  { name: "Translate", keywords: ["translate", "translation"] },
  { name: "Summarize", keywords: ["summarize", "summary", "tl;dr", "summar*"] },
];

function modelName(key: string) {
  return parseKey(key)?.model ?? key;
}

export function MultiAISettingsCard() {
  const [raw, setRaw] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectPersona, setProjectPersona] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<{ id: string | null; name: string; prompt: string } | null>(null);
  const [addFallback, setAddFallback] = useState(DEFAULT_MODEL);

  const load = useCallback(async () => {
    try {
      setRaw(await api.settingsAll());
      setPersonas(await multi.personas());
      const ps = await workspaces.projects();
      setProjects(ps);
      const assigned: Record<string, string> = {};
      for (const p of ps) assigned[p.id] = (await multi.personaAssigned("project", p.id)) ?? "";
      setProjectPersona(assigned);
    } catch (e) {
      setMsg(errorText(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function put(key: string, value: string) {
    try {
      await api.settingsSet(key, value);
      setRaw((r) => ({ ...r, [key]: value }));
    } catch (e) {
      setMsg(errorText(e));
    }
  }

  const flag = (k: string) => raw[k] === "1";
  const order = parseJsonSetting<string[]>(raw[MULTI_KEYS.fallbackOrder], []);
  const rules = parseJsonSetting<Rule[]>(raw[MULTI_KEYS.rules], []);
  const saveOrder = (o: string[]) => put(MULTI_KEYS.fallbackOrder, JSON.stringify(o));
  const saveRules = (r: Rule[]) => put(MULTI_KEYS.rules, JSON.stringify(r));
  const move = <T,>(list: T[], i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return list;
    const copy = [...list];
    [copy[i], copy[j]] = [copy[j], copy[i]];
    return copy;
  };

  async function savePersona() {
    if (!editing) return;
    try {
      await multi.personaSave(editing.id, editing.name, editing.prompt);
      setEditing(null);
      setPersonas(await multi.personas());
    } catch (e) {
      setMsg(errorText(e));
    }
  }

  return (
    <div className="card multi-settings">
      <h3>Multi-AI</h3>
      {msg && (
        <div className="alert" role="status" onClick={() => setMsg(null)}>
          {msg}
        </div>
      )}

      <h4>Local-First mode</h4>
      <label className="row toggle">
        <input type="checkbox" checked={flag(MULTI_KEYS.localFirst)} onChange={(e) => void put(MULTI_KEYS.localFirst, e.target.checked ? "1" : "0")} />
        <span>Prefer local models. Cloud models are used only after you confirm, or when one of your router rules names them.</span>
      </label>

      <h4>Automatic fallback</h4>
      <label className="row toggle">
        <input type="checkbox" checked={flag(MULTI_KEYS.fallbackEnabled)} onChange={(e) => void put(MULTI_KEYS.fallbackEnabled, e.target.checked ? "1" : "0")} />
        <span>When a model fails with a rate limit, usage limit or outage, retry once on the next model below.</span>
      </label>
      <label className="row toggle">
        <input type="checkbox" checked={flag(MULTI_KEYS.fallbackCrossKind)} onChange={(e) => void put(MULTI_KEYS.fallbackCrossKind, e.target.checked ? "1" : "0")} />
        <span>Allow switching between local and cloud models (off: local stays local, cloud stays cloud). Offline mode and offline-only projects still block cloud.</span>
      </label>
      <ol className="ordered-list">
        {order.length === 0 && <li className="muted small">No fallback models yet.</li>}
        {order.map((k, i) => (
          <li key={k} className="row">
            <span className="grow mono small">{k}</span>
            <button className="btn btn-sm btn-ghost" onClick={() => void saveOrder(move(order, i, -1))} disabled={i === 0} aria-label="Move up">
              ↑
            </button>
            <button className="btn btn-sm btn-ghost" onClick={() => void saveOrder(move(order, i, 1))} disabled={i === order.length - 1} aria-label="Move down">
              ↓
            </button>
            <button className="btn btn-sm btn-ghost" onClick={() => void saveOrder(order.filter((x) => x !== k))} aria-label={`Remove ${k}`}>
              ✕
            </button>
          </li>
        ))}
      </ol>
      <div className="row">
        <ModelPicker value={addFallback} onChange={setAddFallback} />
        <button className="btn btn-sm" onClick={() => !order.includes(addFallback) && void saveOrder([...order, addFallback])}>
          Add to fallback list
        </button>
      </div>

      <h4>Smart router rules</h4>
      <p className="muted small">
        Used when a chat's model is set to ⚡ Auto. The first enabled rule whose keyword appears in the message picks its model. Without a match,
        Omnex picks the cheapest model whose context fits (local first when Local-First is on). Keywords match whole words; end one with * to match
        any ending.
      </p>
      {rules.map((r, i) => (
        <div key={i} className="rule-row row">
          <input type="checkbox" checked={r.enabled} onChange={(e) => void saveRules(rules.map((x, j) => (j === i ? { ...x, enabled: e.target.checked } : x)))} aria-label="Enabled" />
          <input
            className="input rule-name"
            value={r.name}
            onChange={(e) => setRaw((s) => ({ ...s, [MULTI_KEYS.rules]: JSON.stringify(rules.map((x, j) => (j === i ? { ...x, name: e.target.value } : x))) }))}
            onBlur={() => void saveRules(rules)}
            aria-label="Rule name"
          />
          <input
            className="input grow"
            value={r.keywords.join(", ")}
            onChange={(e) =>
              setRaw((s) => ({
                ...s,
                [MULTI_KEYS.rules]: JSON.stringify(rules.map((x, j) => (j === i ? { ...x, keywords: e.target.value.split(",").map((k) => k.trimStart()) } : x))),
              }))
            }
            onBlur={() => void saveRules(rules.map((x) => ({ ...x, keywords: x.keywords.map((k) => k.trim()).filter(Boolean) })))}
            placeholder="keywords, comma separated"
            aria-label="Keywords"
          />
          <ModelPicker value={r.target} onChange={(v) => void saveRules(rules.map((x, j) => (j === i ? { ...x, target: v } : x)))} />
          <button className="btn btn-sm btn-ghost" onClick={() => void saveRules(move(rules, i, -1))} disabled={i === 0} aria-label="Move up">
            ↑
          </button>
          <button className="btn btn-sm btn-ghost" onClick={() => void saveRules(rules.filter((_, j) => j !== i))} aria-label="Delete rule">
            ✕
          </button>
        </div>
      ))}
      <div className="row">
        {RULE_TEMPLATES.map((t) => (
          <button key={t.name} className="btn btn-sm" onClick={() => void saveRules([...rules, { ...t, target: DEFAULT_MODEL, enabled: true }])}>
            + {t.name} rule
          </button>
        ))}
        <button className="btn btn-sm" onClick={() => void saveRules([...rules, { name: "New rule", keywords: [], target: DEFAULT_MODEL, enabled: true }])}>
          + Empty rule
        </button>
      </div>
      {rules.length > 0 && <p className="muted small">Targets: {rules.map((r) => `${r.name} → ${modelName(r.target)}`).join(" · ")}</p>}

      <LearnedRouter />

      <h4>Personas</h4>
      <p className="muted small">Saved system prompts. Pick one per chat in the chat header, or set a default per project here.</p>
      <ul className="list">
        {personas.map((p) => (
          <li key={p.id} className="row">
            <strong>{p.name}</strong>
            <span className="grow muted small persona-preview">{p.prompt}</span>
            <button className="btn btn-sm btn-ghost" onClick={() => setEditing({ id: p.id, name: p.name, prompt: p.prompt })}>
              Edit
            </button>
            <button
              className="btn btn-sm btn-ghost"
              onClick={() =>
                void multi
                  .personaDelete(p.id)
                  .then(load)
                  .catch((e) => setMsg(errorText(e)))
              }
              aria-label={`Delete ${p.name}`}
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
      {editing ? (
        <div className="persona-form">
          <input className="input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="Name" aria-label="Persona name" />
          <textarea
            className="input"
            rows={4}
            value={editing.prompt}
            onChange={(e) => setEditing({ ...editing, prompt: e.target.value })}
            placeholder="System prompt"
            aria-label="Persona prompt"
          />
          <div className="row">
            <button className="btn btn-sm btn-primary" onClick={() => void savePersona()}>
              Save persona
            </button>
            <button className="btn btn-sm" onClick={() => setEditing(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="row">
          <button className="btn btn-sm" onClick={() => setEditing({ id: null, name: "", prompt: "" })}>
            + New persona
          </button>
          <button
            className="btn btn-sm"
            onClick={() =>
              void multi
                .personaStarters()
                .then(setPersonas)
                .catch((e) => setMsg(errorText(e)))
            }
          >
            Add starters (Reviewer, Tutor, Editor)
          </button>
        </div>
      )}
      {personas.length > 0 && projects.length > 0 && (
        <table className="table small">
          <tbody>
            {projects.map((p) => (
              <tr key={p.id}>
                <td>{p.name}</td>
                <td>
                  <select
                    className="select"
                    value={projectPersona[p.id] ?? ""}
                    onChange={(e) => {
                      const v = e.target.value;
                      setProjectPersona((x) => ({ ...x, [p.id]: v }));
                      void multi.personaAssign("project", p.id, v || null).catch((err) => setMsg(errorText(err)));
                    }}
                    aria-label={`Persona for ${p.name}`}
                  >
                    <option value="">No project persona</option>
                    {personas.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
