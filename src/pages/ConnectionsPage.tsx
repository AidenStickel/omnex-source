import { useEffect, useState } from "react";
import { api, errorText, type CredentialStatus, type ProviderInfo } from "../lib/api";

const KEY_PROVIDERS: { id: string; label: string }[] = [
  { id: "anthropic", label: "Claude (Anthropic API)" },
  { id: "openai", label: "ChatGPT (OpenAI API)" },
  { id: "gemini", label: "Gemini" },
  { id: "openrouter", label: "OpenRouter" },
  { id: "mistral", label: "Mistral" },
  { id: "deepseek", label: "DeepSeek" },
];

function KeyRow({ id, label }: { id: string; label: string }) {
  const [status, setStatus] = useState<CredentialStatus | null>(null);
  const [value, setValue] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    api.credentialStatus(id).then(setStatus).catch((e) => setMsg(errorText(e)));
  }, [id]);

  async function save() {
    try {
      setStatus(await api.credentialStore(id, value));
      setValue("");
      setMsg("Saved to Windows Credential Manager.");
    } catch (e) {
      setMsg(errorText(e));
    }
  }

  async function remove() {
    try {
      await api.credentialDelete(id);
      setStatus({ providerId: id, stored: false, hint: null });
      setMsg("Removed.");
    } catch (e) {
      setMsg(errorText(e));
    }
  }

  return (
    <div className="key-row">
      <div className="key-name">
        <span className={"status-dot " + (status?.stored ? "ok" : "off")} />
        {label}
        {status?.stored && <span className="muted small"> key {status.hint}</span>}
      </div>
      <input
        className="input"
        type="password"
        autoComplete="off"
        spellCheck={false}
        placeholder={status?.stored ? "Replace key" : "Paste API key"}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        aria-label={`${label} API key`}
      />
      <button className="btn btn-primary btn-sm" disabled={!value.trim()} onClick={() => void save()}>
        Save
      </button>
      {status?.stored && (
        <button className="btn btn-sm" onClick={() => void remove()}>
          Remove
        </button>
      )}
      {msg && <div className="muted small key-msg">{msg}</div>}
    </div>
  );
}

export function ConnectionsPage() {
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  useEffect(() => {
    api.providers().then(setProviders).catch(() => {});
  }, []);
  return (
    <div className="page">
      <h1>Connections</h1>
      <div className="card">
        <h3>API keys</h3>
        <p className="muted small">
          Keys are stored in Windows Credential Manager. Omnex keeps only a reference in its database and never shows a
          stored key again. Cloud adapters that use these keys arrive in release 4.1; a ChatGPT Plus or Claude Pro
          subscription does not include API access.
        </p>
        {KEY_PROVIDERS.map((p) => (
          <KeyRow key={p.id} {...p} />
        ))}
      </div>
      <div className="card">
        <h3>Adapters</h3>
        <ul className="list">
          {providers.map((p) => (
            <li key={p.id}>
              <span className={"status-dot " + (p.available ? "ok" : "off")} />
              <strong>{p.label}</strong> <span className="muted small">({p.kind}) — {p.note}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
