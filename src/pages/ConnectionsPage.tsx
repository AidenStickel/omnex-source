// Provider connection center (handbook §17): local detection, endpoints,
// API keys and connection tests.

import { useEffect, useState } from "react";
import { api, errorText, type CredentialStatus, type ProviderStatus } from "../lib/api";
import { clearModelCache, KIND_LABEL, loadModels, refreshProviders, useProviders } from "../lib/providers";

function KeyField({ p, onChanged }: { p: ProviderStatus; onChanged: () => void }) {
  const [status, setStatus] = useState<CredentialStatus | null>(null);
  const [value, setValue] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    api.credentialStatus(p.id).then(setStatus).catch((e) => setMsg(errorText(e)));
  }, [p.id]);

  async function save() {
    try {
      setStatus(await api.credentialStore(p.id, value));
      setValue("");
      setMsg("Saved to Windows Credential Manager.");
      clearModelCache(p.id);
      onChanged();
    } catch (e) {
      setMsg(errorText(e));
    }
  }

  async function remove() {
    try {
      await api.credentialDelete(p.id);
      setStatus({ providerId: p.id, stored: false, hint: null });
      setMsg("Removed.");
      clearModelCache(p.id);
      onChanged();
    } catch (e) {
      setMsg(errorText(e));
    }
  }

  return (
    <div className="row">
      <input
        className="input grow"
        type="password"
        autoComplete="off"
        spellCheck={false}
        placeholder={status?.stored ? `Key saved (${status.hint}). Paste to replace.` : "Paste API key"}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        aria-label={`${p.label} API key`}
      />
      <button className="btn btn-primary btn-sm" disabled={!value.trim()} onClick={() => void save()}>
        Save key
      </button>
      {status?.stored && (
        <button className="btn btn-sm" onClick={() => void remove()}>
          Remove
        </button>
      )}
      {msg && <span className="muted small">{msg}</span>}
    </div>
  );
}

function EndpointField({ p, onChanged }: { p: ProviderStatus; onChanged: () => void }) {
  const [value, setValue] = useState(p.endpoint);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => setValue(p.endpoint), [p.endpoint]);
  async function save(v: string) {
    try {
      await api.providerSetEndpoint(p.id, v);
      setMsg(v ? "Saved." : "Reset to default.");
      onChanged();
    } catch (e) {
      setMsg(errorText(e));
    }
  }
  return (
    <div className="row">
      <input className="input grow mono" value={value} onChange={(e) => setValue(e.target.value)} aria-label={`${p.label} endpoint`} />
      <button className="btn btn-sm" disabled={value === p.endpoint} onClick={() => void save(value)}>
        Save
      </button>
      {p.endpoint !== p.defaultEndpoint && (
        <button className="btn btn-sm btn-ghost" onClick={() => void save("")}>
          Reset
        </button>
      )}
      {msg && <span className="muted small">{msg}</span>}
    </div>
  );
}

const SUBSCRIPTION = ["claude-cli", "codex-cli"];

/** Subscription bridge (4.4.1): install, sign in, re-check. No API key. */
function SubscriptionHelp({ p, onChanged }: { p: ProviderStatus; onChanged: () => void }) {
  const [msg, setMsg] = useState<string | null>(null);
  const claude = p.id === "claude-cli";
  const notInstalled = p.detail.startsWith("Not installed");
  const signedOut = p.detail.startsWith("Installed, not signed in");
  async function run(f: () => Promise<unknown>, after: string) {
    try {
      await f();
      setMsg(after);
    } catch (e) {
      setMsg(errorText(e));
    }
  }
  return (
    <>
      <ol className="steps small">
        <li className={notInstalled ? "" : "done"}>
          Install the official {claude ? "Claude Code" : "OpenAI Codex"} CLI{" "}
          <code>{claude ? "winget install --id Anthropic.ClaudeCode -e" : "npm install -g @openai/codex"}</code>{" "}
          {notInstalled && (
            <button className="btn btn-sm" onClick={() => void run(() => api.cliInstall(p.id), "A terminal opened with the installer. When it finishes, click Re-check.")}>
              Install…
            </button>
          )}
        </li>
        <li className={p.available ? "done" : ""}>
          Sign in with your {claude ? "Claude Pro/Max" : "ChatGPT"} plan (opens your browser){" "}
          {!notInstalled && (
            <button className="btn btn-sm" onClick={() => void run(() => api.cliSignIn(p.id), "Finish signing in in the terminal/browser window, then click Re-check.")}>
              {signedOut ? "Sign in…" : "Sign in again…"}
            </button>
          )}
        </li>
        <li>
          Pick "{p.label}" in any chat's model menu. <button className="btn btn-sm btn-ghost" onClick={onChanged}>Re-check</button>
        </li>
      </ol>
      <p className="muted small">
        Omnex runs the official CLI in the background with tools turned off and a read-only sandbox, sends the conversation
        over stdin and streams the reply back. Your sign-in stays inside the CLI; Omnex never sees it, and API-key variables
        are removed so your plan is always what's used. Usage counts toward your plan's limits. Review {claude ? "Anthropic's" : "OpenAI's"} current
        terms for this kind of use.
      </p>
      <details>
        <summary className="muted small">Custom CLI location</summary>
        <EndpointField p={p} onChanged={onChanged} />
      </details>
      {msg && <p className="muted small">{msg}</p>}
    </>
  );
}

function ProviderCard({ p, onChanged }: { p: ProviderStatus; onChanged: () => void }) {
  const [test, setTest] = useState<string | null>(null);
  async function runTest() {
    setTest("Testing…");
    try {
      const models = await loadModels(p.id, true);
      setTest(`✓ Connected · ${models.length} model${models.length === 1 ? "" : "s"}: ${models.slice(0, 4).map((m) => m.id).join(", ")}${models.length > 4 ? "…" : ""}`);
    } catch (e) {
      setTest(`✕ ${errorText(e)}`);
    }
  }
  return (
    <div className="card provider-card">
      <div className="row">
        <span className={"status-dot " + (p.available ? "ok" : "off")} />
        <strong>{p.label}</strong>
        <span className={"badge badge-" + p.kind}>{KIND_LABEL[p.kind]}</span>
        {p.blockedByOffline && <span className="badge badge-error">blocked offline</span>}
        <span className="muted small grow">{p.detail}</span>
        {p.kind !== "mock" && !SUBSCRIPTION.includes(p.id) && (
          <button className="btn btn-sm" onClick={() => void runTest()} disabled={p.needsKey && !p.hasKey}>
            Test connection
          </button>
        )}
      </div>
      {test && <p className={"small " + (test.startsWith("✕") ? "error-text" : "muted")}>{test}</p>}
      {SUBSCRIPTION.includes(p.id) ? (
        <SubscriptionHelp p={p} onChanged={onChanged} />
      ) : p.kind === "local" || (p.kind === "cloud" && !p.needsKey) ? (
        <EndpointField p={p} onChanged={onChanged} />
      ) : null}
      {p.needsKey && <KeyField p={p} onChanged={onChanged} />}
      {p.id === "ollama" && !p.available && (
        <p className="muted small">
          Install Ollama from ollama.com, then run <code>ollama pull llama3.2</code> (or any model that fits your RAM). Omnex
          detects it at the endpoint above.
        </p>
      )}
      {p.id === "lmstudio" && !p.available && (
        <p className="muted small">In LM Studio, load a model and start the local server (Developer tab). Default: port 1234.</p>
      )}
    </div>
  );
}

export function ConnectionsPage() {
  const { statuses, refresh } = useProviders();
  const [busy, setBusy] = useState(false);
  async function reDetect() {
    setBusy(true);
    await refresh().catch(() => {});
    setBusy(false);
  }
  const groups: [string, ProviderStatus[]][] = [
    ["Your subscriptions (no API key)", statuses.filter((p) => SUBSCRIPTION.includes(p.id))],
    ["Local models (stay on this PC)", statuses.filter((p) => p.id === "ollama" || p.id === "lmstudio")],
    ["Cloud providers (API keys)", statuses.filter((p) => p.needsKey)],
    ["Testing", statuses.filter((p) => p.kind === "mock")],
  ];
  return (
    <div className="page">
      <div className="row">
        <h1 className="grow">Connections</h1>
        <button className="btn" onClick={() => void reDetect()} disabled={busy}>
          {busy ? "Detecting…" : "↻ Detect again"}
        </button>
      </div>
      <p className="muted">
        API keys are stored in Windows Credential Manager; Omnex keeps only a reference and never shows a stored key again. A
        ChatGPT Plus or Claude Pro subscription does not include API access: keys come from platform.openai.com and
        platform.claude.com, billed per use.
      </p>
      {groups.map(([title, list]) => (
        <section key={title}>
          <h2 className="section-title">{title}</h2>
          {list.map((p) => (
            <ProviderCard key={p.id} p={p} onChanged={() => void refreshProviders()} />
          ))}
        </section>
      ))}
    </div>
  );
}
