import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { errorText } from "../lib/api";
import { clearModelCache, refreshProviders } from "../lib/providers";

type Account = { id: string; provider: string; label: string; active: boolean };
export const ACCOUNTS_CHANGED = "omnex:connection-accounts-changed";
const PROVIDERS: [string, string][] = [["github", "GitHub"], ["claude-cli", "Claude subscription"], ["codex-cli", "ChatGPT / Codex subscription"], ["anthropic", "Anthropic API"], ["openai", "OpenAI API"], ["gemini", "Gemini API"], ["openrouter", "OpenRouter"], ["mistral", "Mistral"], ["deepseek", "DeepSeek"], ["groq", "Groq"], ["xai", "xAI Grok"]];
/** 5.6.10: GitHub, Claude and ChatGPT accounts moved to the Accounts page; this card keeps the other API keys. */
const MOVED = ["github", "claude-cli", "codex-cli", "anthropic", "openai"];
export function ConnectionAccounts({ only, locked = false }: { only?: string; locked?: boolean }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [provider, setProvider] = useState(only ?? "gemini");
  const [label, setLabel] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [expanded, setExpanded] = useState(Boolean(only));
  const cli = provider === "claude-cli" || provider === "codex-cli";
  const refresh = () => invoke<Account[]>("connection_accounts").then((a) => setAccounts(Array.isArray(a) ? a : []));
  useEffect(() => {
    void refresh().catch(e => setError(errorText(e)));
    const un=listen("omnex://connection-account-changed",()=>{void refresh().catch(e=>setError(errorText(e)));clearModelCache();void refreshProviders().catch(()=>{});});
    return ()=>{void un.then(f=>f());};
  }, []);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError(""); setMessage("");
    try { await fn(); await refresh(); clearModelCache(); await refreshProviders(); window.dispatchEvent(new Event(ACCOUNTS_CHANGED)); }
    catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  return <section className="card account-center">
    <div className="row"><h3 className="grow">{only ? "API key accounts" : "Other API key accounts"}</h3><button className="btn btn-sm" onClick={() => setExpanded(!expanded)}>{expanded ? "Collapse" : "Manage accounts"}</button></div>
    <p className="muted small">{only ? "Several API keys for this AI; pick which one handles new requests." : <>Several API keys for Gemini, OpenRouter, Mistral, DeepSeek, Groq or xAI. Claude, ChatGPT and GitHub accounts are in <button className="link-btn" onClick={() => window.dispatchEvent(new CustomEvent("omnex:navigate", { detail: "accounts" }))}>Accounts</button>.</>}</p>
    {error && <p className="error-text" role="alert">{error}</p>}{message && <p role="status">{message}</p>}
    {expanded && <>
      <div className="account-selectors">{PROVIDERS.filter(([id]) => (only ? id === only : !MOVED.includes(id))).map(([id, name]) => <label key={id}>{name}
        <select aria-label={`${name} account`} disabled={locked || busy} value={accounts.find(a => a.provider === id && a.active)?.id ?? ""} onChange={e => void run(() => invoke("connection_account_select", { provider: id, id: e.target.value || null }))}>
          <option value="">Default connection / existing sign-in</option>{accounts.filter(a => a.provider === id).map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
        </select>
      </label>)}</div>
      <details><summary>Add another account</summary><form className="stack" onSubmit={e => { e.preventDefault(); void run(async () => {
        const id = await invoke<string>("connection_account_add", { provider, label, secret: cli ? null : secret });
        setSecret(""); setLabel(""); await invoke("connection_account_select", { provider, id });
        if (cli) { await invoke("cli_sign_in", { providerId: provider }); setMessage("Complete sign-in in the opened terminal/browser, then refresh Connections. Use the intended account in your browser."); }
        else setMessage("Account added and selected. Test the connection to verify its access.");
      }); }}>
        {!only && <label>Connection<select value={provider} disabled={locked || busy} onChange={e => { setProvider(e.target.value); setSecret(""); }}>{PROVIDERS.filter(([id]) => !MOVED.includes(id)).map(([id,name]) => <option value={id} key={id}>{name}</option>)}</select></label>}
        <label>Account name<input value={label} maxLength={100} required placeholder="Personal, work, or another name" onChange={e => setLabel(e.target.value)} /></label>
        {!cli && <label>{provider === "github" ? "GitHub personal access token" : "API key"}<input type="password" autoComplete="off" required value={secret} onChange={e => setSecret(e.target.value)} /></label>}
        {provider === "github" && <p className="muted small">Use a fine-grained token for your selected repositories. Contents: read for browsing and skills; read/write for commits and branches. Repository access depends on the token and organization approval.</p>}
        {cli && <p className="muted small">A new isolated CLI profile will open the official sign-in flow. Your existing desktop and CLI sign-ins stay available as Default. These profiles use your subscription; API accounts bill separately.</p>}
        <button className="btn btn-primary" disabled={locked || busy || !label.trim()}>{cli ? "Add, select and sign in" : "Add and select account"}</button>
      </form></details>
      {accounts.filter(a => (only ? a.provider === only : !MOVED.includes(a.provider))).map(a => <div className="row" key={a.id}><span className="grow">{a.label} <span className="muted small">{PROVIDERS.find(([id]) => id === a.provider)?.[1]}</span> {a.active && <span className="badge">Active</span>}</span>
        {a.active && ["claude-cli", "codex-cli"].includes(a.provider) && <button className="btn btn-sm" disabled={locked || busy} onClick={() => void run(() => invoke("cli_sign_in", { providerId: a.provider }))}>Sign in again</button>}
        <button className="btn btn-sm" disabled={locked || busy || a.active} onClick={() => void run(() => invoke("connection_account_remove", { id: a.id }))}>Remove</button>
      </div>)}
      <p className="muted small">Removing a CLI profile from this list preserves its sign-in files and session history on disk. API tokens are deleted from the OS credential store. Select Default to use your original connection.</p>
    </>}
  </section>;
}
