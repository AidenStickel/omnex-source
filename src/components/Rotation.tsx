// 5.9 (N90): account rotation that asks first, and soft budgets.
// RotationWatcher checks every minute (and when the chat's project changes) and shows one popup
// with the next account and a Switch button. Omnex never switches by itself.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api, errorText, workspaces, type Project } from "../lib/api";
import { onAiAccountSwitched, switchAiAccount } from "../lib/accountSwitch";
import { notifications } from "../lib/notify";

export interface RotationSuggestion { provider: string; providerLabel: string; to: string | null; toLabel: string; reasonKind: string; reason: string }
export interface RotationRule { provider: string; account: string; when: "project" | "time"; project?: string | null; from?: string | null; to?: string | null }
interface BudgetRow { scope: string; id: string; label: string; budget: number; spent: number; percent: number }
interface Account { id: string; provider: string; label: string; active: boolean }

const PROJECT_EVENT = "omnex:active-project";
let activeProject: string | null = null;
/** ChatPane calls this when the open chat's project changes. */
export function setActiveProject(id: string | null) {
  if (id === activeProject) return;
  activeProject = id;
  window.dispatchEvent(new CustomEvent(PROJECT_EVENT));
}

const SNOOZE_MS = 2 * 3600_000;
const snoozeKey = (s: RotationSuggestion) => `omnex.rotation.snooze.${s.provider}.${s.to ?? "default"}.${s.reasonKind}`;
function snoozed(s: RotationSuggestion) {
  try { return Number(localStorage.getItem(snoozeKey(s)) ?? 0) > Date.now(); } catch { return false; }
}
function snooze(s: RotationSuggestion) {
  try { localStorage.setItem(snoozeKey(s), String(Date.now() + SNOOZE_MS)); } catch { /* private window */ }
}

export function RotationWatcher() {
  const [s, setS] = useState<RotationSuggestion | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const busy = useRef(false);
  useEffect(() => {
    const check = () => {
      if (busy.current) return;
      busy.current = true;
      invoke<RotationSuggestion[]>("rotation_check", { projectId: activeProject })
        .then((list) => setS((cur) => cur ?? list.find((x) => !snoozed(x)) ?? null))
        .catch(() => {})
        .finally(() => (busy.current = false));
    };
    const first = window.setTimeout(check, 20_000);
    const t = window.setInterval(check, 60_000);
    window.addEventListener(PROJECT_EVENT, check);
    const off = onAiAccountSwitched(() => setS(null));
    return () => { window.clearTimeout(first); window.clearInterval(t); window.removeEventListener(PROJECT_EVENT, check); off(); };
  }, []);
  if (!s) return null;
  const later = () => { snooze(s); setS(null); };
  const go = () =>
    void switchAiAccount(s.provider, s.to, s.toLabel)
      .then(() => {
        void notifications.add("info", "Switched account", `${s.providerLabel} now uses ${s.toLabel}.`).catch(() => {});
        setS(null);
      })
      .catch((e) => setErr(errorText(e)));
  return (
    <div className="modal-backdrop" role="presentation" onClick={later}>
      <div className="modal rotation-ask" role="alertdialog" aria-labelledby="rot-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="rot-title">Switch {s.providerLabel} account?</h2>
        <p>{s.reason}</p>
        <p className="muted small">Next account: <strong>{s.toLabel}</strong>. Omnex only switches when you say so.</p>
        {err && <div className="alert alert-error">{err}</div>}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button className="btn" onClick={later}>Not now</button>
          <button className="btn btn-primary" autoFocus onClick={go}>Switch to {s.toLabel}</button>
        </div>
      </div>
    </div>
  );
}

/** Accounts → Rotation & budgets. */
export function RotationPanel() {
  const [prefs, setPrefs] = useState<Record<string, string>>({});
  const [rules, setRules] = useState<RotationRule[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [budgets, setBudgets] = useState<BudgetRow[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [draft, setDraft] = useState<RotationRule>({ provider: "claude-cli", account: "default", when: "time", from: "09:00", to: "17:00" });
  const [bDraft, setBDraft] = useState({ scope: "provider", id: "", usd: "" });
  const load = () => {
    api.settingsAll().then((p) => {
      setPrefs(p);
      try { setRules(JSON.parse(p["rotation.rules"] ?? "[]")); } catch { setRules([]); }
    }).catch(() => {});
    invoke<Account[]>("connection_accounts").then(setAccounts).catch(() => {});
    workspaces.projects().then(setProjects).catch(() => {});
    invoke<BudgetRow[]>("budget_status").then(setBudgets).catch(() => {});
  };
  useEffect(load, []);
  const providers = Array.from(new Set(accounts.map((a) => a.provider)));
  const accountLabel = (id: string) => (id === "default" ? "This computer's sign-in" : accounts.find((a) => a.id === id)?.label ?? id);
  const projectName = (id?: string | null) => projects.find((p) => p.id === id)?.name ?? id ?? "";
  const saveRules = (next: RotationRule[]) =>
    void invoke("rotation_rules_save", { rules: next }).then(() => { setRules(next); setMsg("Saved."); }).catch((e) => setMsg(errorText(e)));
  const percent = prefs["rotation.percent"] ?? "90";
  const choices = (provider: string) => [
    ...(provider === "claude-cli" || provider === "codex-cli" ? [{ id: "default", label: "This computer's sign-in" }] : []),
    ...accounts.filter((a) => a.provider === provider).map((a) => ({ id: a.id, label: a.label })),
  ];
  const scopeChoices = (scope: string): { id: string; label: string }[] =>
    scope === "project" ? projects.map((p) => ({ id: p.id, label: p.name }))
      : scope === "account" ? accounts.map((a) => ({ id: a.id, label: `${a.label} (${a.provider})` }))
        : ["anthropic", "openai", "gemini", "openrouter", "mistral", "deepseek", "groq", "xai"].map((p) => ({ id: p, label: p }));

  return (
    <div className="acc-body rotation-panel">
      {msg && <p className="acc-msg tone-ok" role="status">{msg}</p>}
      <div className="card">
        <h3>Offer another account</h3>
        <p className="muted small">When the account in use gets close to its limit, Omnex asks whether to switch to your next account. It never switches by itself.</p>
        <label className="row">
          Ask at
          <select className="select" value={percent} onChange={(e) => void api.settingsSet("rotation.percent", e.target.value).then(load)} aria-label="Usage percent">
            {["0", "70", "80", "90", "95"].map((p) => <option key={p} value={p}>{p === "0" ? "Never" : `${p}% used`}</option>)}
          </select>
        </label>
      </div>

      <div className="card">
        <h3>Rules</h3>
        <p className="muted small">Use a certain account for a project or at certain hours. Omnex asks before each switch.</p>
        {rules.length === 0 && <p className="muted small">No rules yet.</p>}
        <ul className="rot-rules">
          {rules.map((r, i) => (
            <li key={i} className="row">
              <span className="grow">
                <b>{r.provider}</b>: use <b>{accountLabel(r.account)}</b> {r.when === "project" ? <>in project <b>{projectName(r.project)}</b></> : <>from {r.from} to {r.to}</>}
              </span>
              <button className="btn btn-sm btn-ghost" onClick={() => saveRules(rules.filter((_, j) => j !== i))}>Remove</button>
            </li>
          ))}
        </ul>
        {providers.length === 0 ? (
          <p className="muted small">Add a second account for an AI first (Claude, ChatGPT or an API key).</p>
        ) : (
          <div className="row wrap">
            <select className="select" value={draft.provider} onChange={(e) => setDraft({ ...draft, provider: e.target.value, account: choices(e.target.value)[0]?.id ?? "" })} aria-label="AI">
              {providers.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <select className="select" value={draft.account} onChange={(e) => setDraft({ ...draft, account: e.target.value })} aria-label="Account">
              {choices(draft.provider).map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
            </select>
            <select className="select" value={draft.when} onChange={(e) => setDraft({ ...draft, when: e.target.value as RotationRule["when"] })} aria-label="When">
              <option value="time">at these hours</option>
              <option value="project">in this project</option>
            </select>
            {draft.when === "time" ? (
              <>
                <input className="input narrow" type="time" value={draft.from ?? ""} onChange={(e) => setDraft({ ...draft, from: e.target.value })} aria-label="From" />
                <input className="input narrow" type="time" value={draft.to ?? ""} onChange={(e) => setDraft({ ...draft, to: e.target.value })} aria-label="To" />
              </>
            ) : (
              <select className="select" value={draft.project ?? ""} onChange={(e) => setDraft({ ...draft, project: e.target.value })} aria-label="Project">
                <option value="">Pick a project</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            )}
            <button className="btn btn-primary btn-sm" onClick={() => saveRules([...rules, draft])}>Add rule</button>
          </div>
        )}
      </div>

      <div className="card">
        <h3>Soft budgets (per month)</h3>
        <p className="muted small">Omnex warns at 80% and 100% of a budget. Nothing is blocked. Spending counts paid API use; plans cost nothing extra.</p>
        {budgets.length > 0 && (
          <table className="table">
            <tbody>
              {budgets.map((b) => (
                <tr key={`${b.scope}.${b.id}`}>
                  <td>{b.scope}</td>
                  <td>{b.label}</td>
                  <td className="mono">${b.spent.toFixed(2)} / ${b.budget.toFixed(2)}</td>
                  <td><span className="meter-mini"><span style={{ width: `${Math.min(100, b.percent)}%`, background: b.percent >= 100 ? "var(--danger)" : undefined }} /></span> {Math.round(b.percent)}%</td>
                  <td><button className="btn btn-sm btn-ghost" onClick={() => void invoke("budget_set", { scope: b.scope, id: b.id, usd: null }).then(load)}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="row wrap">
          <select className="select" value={bDraft.scope} onChange={(e) => setBDraft({ scope: e.target.value, id: "", usd: bDraft.usd })} aria-label="Budget for">
            <option value="provider">An AI</option>
            <option value="project">A project</option>
            <option value="account">An account</option>
          </select>
          <select className="select" value={bDraft.id} onChange={(e) => setBDraft({ ...bDraft, id: e.target.value })} aria-label="Which">
            <option value="">Pick one</option>
            {scopeChoices(bDraft.scope).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          <input className="input narrow" inputMode="decimal" placeholder="$ per month" value={bDraft.usd} onChange={(e) => setBDraft({ ...bDraft, usd: e.target.value })} aria-label="Dollars per month" />
          <button
            className="btn btn-primary btn-sm"
            disabled={!bDraft.id || !(Number(bDraft.usd) > 0)}
            onClick={() => void invoke("budget_set", { scope: bDraft.scope, id: bDraft.id, usd: Number(bDraft.usd) }).then(() => { setBDraft({ ...bDraft, usd: "" }); load(); }).catch((e) => setMsg(errorText(e)))}
          >
            Set budget
          </button>
        </div>
      </div>
    </div>
  );
}
