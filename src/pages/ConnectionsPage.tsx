// Provider connection center (handbook §17): local detection, endpoints,
// API keys and connection tests. Laid out as a block list: one row per
// connection with an icon, a one-line status and an action; details expand.

import { ElevenLabsAccount } from "./VoiceStudioPage";
import { ConnectorsCard } from "../components/Connectors";
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  api,
  center,
  errorText,
  notifyConversationsChanged,
  requestOpenConversation,
  workspaces,
  NAVIGATE,
  type CredentialStatus,
  type ModelInfo,
  type ProviderStatus,
  type ProviderUsage,
  type SyncFolder,
} from "../lib/api";
import { account, SYNC_CHANGED, type AuthStatus } from "../lib/account";
import { useSettings } from "../lib/settings";
import { clearModelCache, KIND_LABEL, loadModels, refreshProviders, useProviders } from "../lib/providers";
import { ProviderIcon } from "../components/ProviderIcon";
import "../connections.css";
import { ConnectionAccounts } from "../components/ConnectionAccounts";
import { HomeEngineCard } from "../components/HomeEngineCard";
import { GpuModeCard } from "../components/GpuModeCard";
import { HubActions } from "../components/pills/PillShell";
// N205: loaded on demand (start-up size budget).
const OmnexToolServer = lazy(() => import("../components/OmnexToolServer"));
// N206: the home AI's queue and per-device limits (loaded on demand).
const HomeAiDevicesCard = lazy(() => import("../components/HomeAiDevicesCard"));

export type Tone = "ok" | "warn" | "bad" | "muted";
type Tab = "all" | "subs" | "local" | "cloud" | "other";

const SUBSCRIPTION = ["claude-cli", "codex-cli"];

function navigate(page: string) {
  window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: page }));
}

/** "2h ago" style relative time. */
function ago(ms: number): string {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

// ---------- generic row pieces ----------

export interface MenuItem {
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}

function RowMenu({ items, label }: { items: MenuItem[]; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div className="conn-menu" ref={ref}>
      <button className="btn btn-sm conn-more" aria-haspopup="menu" aria-expanded={open} aria-label={`More actions for ${label}`} onClick={() => setOpen(!open)}>
        ⋯
      </button>
      {open && (
        <div className="conn-menu-list" role="menu">
          {items.map((it) => (
            <button
              key={it.label}
              role="menuitem"
              className={"conn-menu-item" + (it.danger ? " danger" : "")}
              disabled={it.disabled}
              onClick={() => {
                setOpen(false);
                it.onClick();
              }}
            >
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ConnRow(props: {
  iconId: string;
  title: string;
  badges?: ReactNode;
  status: ReactNode;
  tone: Tone;
  live?: boolean;
  note?: { text: string; tone: Tone } | null;
  action?: ReactNode;
  menu: MenuItem[];
  open: boolean;
  onToggle: () => void;
  children?: ReactNode;
}) {
  const { open, onToggle } = props;
  const menu: MenuItem[] = [{ label: open ? "Hide details" : "Show details", onClick: onToggle }, ...props.menu];
  return (
    <div className={"conn-row" + (open ? " open" : "")}>
      <div className="conn-row-main">
        <span className="conn-icon">
          <ProviderIcon id={props.iconId} label={props.title} />
          {props.live !== undefined && <span className={"conn-dot " + (props.live ? "ok" : "off")} aria-hidden />}
        </span>
        <div className="conn-text">
          <div className="conn-title-line">
            <button className="conn-title" aria-expanded={open} onClick={onToggle}>
              {props.title}
            </button>
            {props.badges}
          </div>
          <div className={"conn-status tone-" + props.tone}>{props.status}</div>
          {props.note && <div className={"conn-note tone-" + props.note.tone}>{props.note.text}</div>}
        </div>
        <div className="conn-actions">
          {props.action}
          <RowMenu items={menu} label={props.title} />
        </div>
      </div>
      {open && <div className="conn-panel">{props.children}</div>}
    </div>
  );
}

export function GroupCard({ title, hint, active, total, unit = "active", children }: { title: string; hint: string; active: number; total: number; unit?: string; children: ReactNode }) {
  return (
    <section className="conn-group">
      <div className="conn-card">
        <div className="conn-card-head">
          <span>
            <strong>{title}</strong> <span className="muted small">· {hint}</span>
          </span>
          <span className="muted small">
            {active} of {total} {unit}
          </span>
        </div>
        {children}
      </div>
    </section>
  );
}

// ---------- provider detail fields ----------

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
    <div className="conn-field">
      <span className="conn-field-label">API key</span>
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
    <div className="conn-field">
      <span className="conn-field-label">Endpoint</span>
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
    </div>
  );
}

// ---------- subscription bridge (4.4.1): install, sign in, start chatting ----------

function useCliFlow(p: ProviderStatus) {
  const { settings } = useSettings();
  const [msg, setMsg] = useState<string | null>(null);
  const [watching, setWatching] = useState<null | { since: number; detail: string }>(null);

  // While the install/sign-in window is open, re-check every 3 s (max 3 min)
  // so the row updates by itself when the user finishes.
  useEffect(() => {
    if (!watching) return;
    const t = window.setInterval(() => {
      if (Date.now() - watching.since > 180_000) {
        setWatching(null);
        return;
      }
      void refreshProviders().catch(() => {});
    }, 3000);
    return () => window.clearInterval(t);
  }, [watching]);
  useEffect(() => {
    if (watching && p.detail !== watching.detail) {
      setWatching(null);
      setMsg(p.available ? `✓ Signed in. ${p.label} is ready.` : null);
    }
  }, [p.detail, p.available, p.label, watching]);

  async function open(f: () => Promise<unknown>, note: string) {
    try {
      await f();
      setMsg(note);
      setWatching({ since: Date.now(), detail: p.detail });
    } catch (e) {
      setMsg(errorText(e));
    }
  }

  async function startChat() {
    try {
      const project = settings.activeProject && settings.activeProject !== "__all__" ? settings.activeProject : "default";
      const conv = await workspaces.conversationCreateIn(p.id, "default", project);
      await notifyConversationsChanged();
      navigate("chat");
      window.setTimeout(() => requestOpenConversation(conv.id), 50);
    } catch (e) {
      setMsg(errorText(e));
    }
  }

  return {
    msg,
    watching: watching !== null,
    stopWatching: () => setWatching(null),
    install: () => void open(() => api.cliInstall(p.id), "Installer opened in a terminal. This row updates by itself when it's done."),
    signIn: () => void open(() => api.cliSignIn(p.id), "Finish signing in in your browser. This row updates by itself."),
    signInOther: () => void open(() => api.cliSignIn(p.id), "Sign-in opened. This row updates by itself."),
    startChat: () => void startChat(),
  };
}
type CliFlow = ReturnType<typeof useCliFlow>;

function SubscriptionPanel({ p, flow, onChanged }: { p: ProviderStatus; flow: CliFlow; onChanged: () => void }) {
  const claude = p.id === "claude-cli";
  const name = claude ? "Claude" : "ChatGPT";
  const notInstalled = p.detail.startsWith("Not installed");
  const signedIn = p.available;
  return (
    <>
      {signedIn ? (
        <div className="connected-banner">
          <span>
            ✓ <strong>Connected</strong> with your {name} plan. No API key needed.
          </span>
          <button className="btn btn-primary btn-sm" onClick={flow.startChat}>
            Start a chat with {name}
          </button>
        </div>
      ) : (
        <ol className="steps small">
          <li className={notInstalled ? "" : "done"}>
            Install the official {claude ? "Claude Code" : "OpenAI Codex"} CLI{" "}
            <code>{claude ? "winget install --id Anthropic.ClaudeCode -e" : "npm install -g @openai/codex"}</code>{" "}
            {notInstalled && (
              <button className="btn btn-sm" onClick={flow.install}>
                Install…
              </button>
            )}
          </li>
          <li>
            Sign in with your {claude ? "Claude Pro/Max" : "ChatGPT"} plan (opens your browser){" "}
            {!notInstalled && (
              <button className="btn btn-primary btn-sm" onClick={flow.signIn}>
                Sign in…
              </button>
            )}
          </li>
          <li>Start chatting: pick "{p.label}" in any chat's model menu.</li>
        </ol>
      )}
      <p className="muted small">
        Omnex runs the official CLI in the background with tools turned off and a read-only sandbox, sends the conversation
        over stdin and streams the reply back. Your sign-in stays inside the CLI; Omnex never sees it, and API-key variables
        are removed so your plan is always what's used. Usage counts toward your plan's limits. Review {claude ? "Anthropic's" : "OpenAI's"} current
        terms for this kind of use.
      </p>
      <details>
        <summary className="muted small">Advanced</summary>
        {signedIn && (
          <p className="small">
            <button className="link-btn" onClick={flow.signInOther}>
              Sign in with a different account…
            </button>
          </p>
        )}
        <EndpointField p={p} onChanged={onChanged} />
      </details>
    </>
  );
}

// ---------- provider row ----------

function modelSummary(models: ModelInfo[] | undefined): string {
  if (!models || models.length === 0) return "";
  const first = models[0].label || models[0].id;
  return ` · ${first}${models.length > 1 ? ` +${models.length - 1} more` : ""}`;
}

function usageSummary(u: ProviderUsage | undefined, available: boolean): string {
  if (!u) return "";
  if (u.requestsMonth > 0) return ` · ${plural(u.requestsMonth, "request")} this month`;
  return available ? " · Never used" : "";
}

function ProviderRow(props: {
  p: ProviderStatus;
  models: ModelInfo[] | undefined;
  usage: ProviderUsage | undefined;
  open: boolean;
  setOpen: (v: boolean) => void;
}) {
  const { p, models, usage, open, setOpen } = props;
  const onChanged = () => void refreshProviders();
  const flow = useCliFlow(p);
  const [test, setTest] = useState<{ text: string; tone: Tone } | null>(null);
  const isSub = SUBSCRIPTION.includes(p.id);
  const notInstalled = isSub && p.detail.startsWith("Not installed");
  const canTest = p.kind !== "mock" && !isSub;
  const testDisabled = p.needsKey && !p.hasKey;
  const endpointEditable = !p.needsKey && p.kind !== "mock";

  async function runTest() {
    setTest({ text: "Testing…", tone: "muted" });
    try {
      const list = await loadModels(p.id, true);
      setTest({
        text: `✓ Connected · ${plural(list.length, "model")}: ${list.slice(0, 4).map((m) => m.id).join(", ")}${list.length > 4 ? "…" : ""}`,
        tone: "ok",
      });
    } catch (e) {
      setTest({ text: `✕ ${errorText(e)}`, tone: "bad" });
    }
  }

  async function removeKey() {
    try {
      await api.credentialDelete(p.id);
      clearModelCache(p.id);
      setTest({ text: "Key removed.", tone: "muted" });
      onChanged();
    } catch (e) {
      setTest({ text: `✕ ${errorText(e)}`, tone: "bad" });
    }
  }

  async function resetEndpoint() {
    try {
      await api.providerSetEndpoint(p.id, "");
      setTest({ text: "Endpoint reset to default.", tone: "muted" });
      onChanged();
    } catch (e) {
      setTest({ text: `✕ ${errorText(e)}`, tone: "bad" });
    }
  }

  // One-line status.
  let status: string;
  let tone: Tone;
  const used = usageSummary(usage, p.available);
  if (isSub) {
    const cli = p.id === "claude-cli" ? "Claude Code" : "OpenAI Codex";
    if (notInstalled) [status, tone] = [`Not installed · needs the ${cli} CLI`, "muted"];
    else if (p.available) [status, tone] = [`Connected${modelSummary(models) || ` · your ${p.id === "claude-cli" ? "Claude" : "ChatGPT"} plan`}${used}`, "ok"];
    else [status, tone] = ["Installed · Sign in needed", "warn"];
  } else if (p.kind === "mock") {
    [status, tone] = ["Built-in offline test provider · always available", "muted"];
  } else if (p.needsKey && !p.hasKey) {
    [status, tone] = ["Needs API key", "warn"];
  } else if (p.kind === "local") {
    [status, tone] = p.available ? [`Running${modelSummary(models)} · ${hostOf(p.endpoint)}${used}`, "ok"] : [`Not detected at ${p.endpoint}`, "muted"];
  } else if (p.available) {
    [status, tone] = [`Connected${modelSummary(models)}${used}`, "ok"];
  } else {
    [status, tone] = [p.detail || "Not connected", "bad"];
  }
  if (p.blockedByOffline) [status, tone] = [`Blocked while offline mode is on · ${status}`, "warn"];

  // Primary action on the right.
  let action: ReactNode = null;
  if (isSub) {
    if (notInstalled)
      action = (
        <button className="btn btn-primary btn-sm" onClick={flow.install}>
          Install…
        </button>
      );
    else if (!p.available)
      action = (
        <button className="btn btn-primary btn-sm" onClick={flow.signIn}>
          Sign in…
        </button>
      );
    else
      action = (
        <button className="btn btn-sm" onClick={flow.startChat}>
          Start chat
        </button>
      );
  } else if (p.needsKey && !p.hasKey) {
    action = (
      <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>
        Add key
      </button>
    );
  } else if (canTest) {
    action = (
      <button className="btn btn-sm" onClick={() => void runTest()} disabled={testDisabled}>
        Test
      </button>
    );
  }

  const menu: MenuItem[] = [];
  if (canTest) menu.push({ label: "Test connection", onClick: () => void runTest(), disabled: testDisabled });
  // OmniRoute: optional key (its API_KEY_SECRET).
  const keyOptional = p.id === "omniroute";
  if (p.needsKey || keyOptional) menu.push({ label: p.hasKey ? "Replace key…" : keyOptional ? "Add key (optional)…" : "Add key…", onClick: () => setOpen(true) });
  if (endpointEditable) menu.push({ label: "Edit endpoint…", onClick: () => setOpen(true) });
  if (endpointEditable && p.endpoint !== p.defaultEndpoint) menu.push({ label: "Reset endpoint", onClick: () => void resetEndpoint() });
  if (isSub && p.available) menu.push({ label: "Sign in with a different account…", onClick: flow.signInOther });
  if (isSub) menu.push({ label: "Check again", onClick: onChanged });
  if ((p.needsKey || keyOptional) && p.hasKey) menu.push({ label: "Remove key", onClick: () => void removeKey(), danger: true });

  const note = flow.watching ? { text: "Waiting for you to finish…", tone: "muted" as Tone } : flow.msg ? { text: flow.msg, tone: "muted" as Tone } : test;

  return (
    <ConnRow
      iconId={p.id}
      title={p.label}
      badges={
        <>
          <span className={"badge badge-" + p.kind}>{KIND_LABEL[p.kind]}</span>
          {p.blockedByOffline && <span className="badge badge-error">blocked offline</span>}
        </>
      }
      status={status}
      tone={tone}
      live={p.available}
      note={note}
      action={action}
      menu={menu}
      open={open}
      onToggle={() => setOpen(!open)}
    >
      <p className="muted small conn-detail">
        <span className={"status-dot " + (p.available ? "ok" : "off")} />
        {p.detail}
      </p>
      {flow.watching && (
        <p className="muted small">
          <span className="spinner" aria-hidden /> Waiting for you to finish…{" "}
          <button className="link-btn" onClick={flow.stopWatching}>
            stop waiting
          </button>
        </p>
      )}
      {isSub ? (
        <SubscriptionPanel p={p} flow={flow} onChanged={onChanged} />
      ) : endpointEditable ? (
        <EndpointField p={p} onChanged={onChanged} />
      ) : null}
      {(p.needsKey || p.id === "omniroute") && <KeyField key={String(p.hasKey)} p={p} onChanged={onChanged} />}
      {canTest && (
        <div className="row">
          <button className="btn btn-sm" onClick={() => void runTest()} disabled={testDisabled}>
            Test connection
          </button>
        </div>
      )}
      {p.id === "ollama" && !p.available && (
        <p className="muted small">
          Install Ollama from ollama.com, then run <code>ollama pull llama3.2</code> (or any model that fits your RAM). Omnex
          detects it at the endpoint above.
        </p>
      )}
      {p.id === "lmstudio" && !p.available && (
        <p className="muted small">In LM Studio, load a model and start the local server (Developer tab). Default: port 1234.</p>
      )}
      {p.kind === "mock" && <p className="muted small">No setup needed. Use it to try Omnex without any account or network.</p>}
    </ConnRow>
  );
}

// ---------- Other: sync server and Session Sync ----------

function useAuthStatus() {
  const [s, setS] = useState<AuthStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () =>
    account
      .status()
      .then((v) => {
        setS(v);
        setErr(null);
      })
      .catch((e) => setErr(errorText(e)));
  useEffect(() => {
    void load();
    const un = listen(SYNC_CHANGED, () => void load()).catch(() => null);
    return () => void un.then((f) => f?.());
  }, []);
  return { s, err, load };
}

function syncServerActive(s: AuthStatus | null): boolean {
  return !!s && s.configured && s.signedIn && !s.localAccount && s.sync.state !== "error";
}

function SyncServerRow({ auth, open, setOpen }: { auth: ReturnType<typeof useAuthStatus>; open: boolean; setOpen: (v: boolean) => void }) {
  const { s, err, load } = auth;
  const [note, setNote] = useState<{ text: string; tone: Tone } | null>(null);

  function syncNow() {
    setNote({ text: "Syncing…", tone: "muted" });
    account
      .syncNow()
      .then(() => {
        setNote({ text: "✓ Sync done.", tone: "ok" });
        void load();
      })
      .catch((e) => setNote({ text: `✕ ${errorText(e)}`, tone: "bad" }));
  }

  let status: string;
  let tone: Tone;
  let action: ReactNode;
  const settingsBtn = (label: string, primary = false) => (
    <button className={"btn btn-sm" + (primary ? " btn-primary" : "")} onClick={() => navigate("settings")}>
      {label}
    </button>
  );
  if (!s) {
    [status, tone] = [err ? `Unavailable · ${err}` : "Checking…", "muted"];
    action = null;
  } else if (!s.configured) {
    [status, tone] = ["Not set up · your own server or the hosted one", "muted"];
    action = settingsBtn("Set up", true);
  } else if (s.localAccount) {
    [status, tone] = [`${hostOf(s.url)} · Local account on this PC · not synced`, "warn"];
    action = settingsBtn("Sign in", true);
  } else if (!s.signedIn) {
    [status, tone] = [`${hostOf(s.url)} · ${s.offlineChosen ? "Offline mode chosen" : "Not signed in"}`, "warn"];
    action = settingsBtn("Sign in", true);
  } else {
    const y = s.sync;
    const last = y.lastSyncAt > 0 ? `Last synced ${ago(y.lastSyncAt)}` : "Never synced";
    if (y.state === "error") [status, tone] = [`Sync error · ${y.lastError ?? "unknown"}`, "bad"];
    else if (y.state === "offline") [status, tone] = [`Offline · ${plural(y.pending, "change")} waiting`, "warn"];
    else if (y.state === "syncing") [status, tone] = [`Syncing… · ${hostOf(s.url)}`, "ok"];
    else [status, tone] = [`Connected · ${hostOf(s.url)} · ${last}`, "ok"];
    action = (
      <button className="btn btn-sm" onClick={syncNow}>
        Sync now
      </button>
    );
  }

  const menu: MenuItem[] = [];
  if (s?.signedIn) menu.push({ label: "Sync now", onClick: syncNow });
  menu.push({ label: "Account and server settings…", onClick: () => navigate("settings") });
  menu.push({ label: "Check again", onClick: () => void load() });

  return (
    <ConnRow
      iconId="sync-server"
      title="Sync server"
      badges={<span className="badge">Self-host</span>}
      status={status}
      tone={tone}
      live={syncServerActive(s)}
      note={note}
      action={action}
      menu={menu}
      open={open}
      onToggle={() => setOpen(!open)}
    >
      {s ? (
        <dl className="kv small">
          <dt>Server</dt>
          <dd className="mono">{s.configured ? s.url : "not set up"}</dd>
          <dt>Account</dt>
          <dd>{s.signedIn ? s.email ?? "signed in" : s.localAccount ? "local account (this PC only)" : "not signed in"}</dd>
          {s.signedIn && (
            <>
              <dt>Sync</dt>
              <dd>
                {s.sync.state || "off"}
                {s.sync.lastSyncAt > 0 && ` · last ${ago(s.sync.lastSyncAt)}`}
                {s.sync.pending > 0 && ` · ${plural(s.sync.pending, "change")} pending`}
              </dd>
              <dt>API keys</dt>
              <dd>{s.sync.vaultUnlocked ? "✓ end-to-end encrypted and synced" : s.sync.hasVault ? "locked: enter your sync passphrase in Settings" : "stay on this PC (no sync passphrase yet)"}</dd>
            </>
          )}
          {s.sync.lastError && (
            <>
              <dt>Last error</dt>
              <dd className="error-text">{s.sync.lastError}</dd>
            </>
          )}
        </dl>
      ) : (
        <p className="muted small">{err ?? "Checking…"}</p>
      )}
      <p className="muted small">
        Omnex syncs through a Supabase server: the hosted one, or your own (for example over Tailscale). Change the server,
        sign in or set the sync passphrase in Settings → Account.
      </p>
      <div className="row">
        <button className="btn btn-sm" onClick={() => navigate("settings")}>
          Open account settings
        </button>
      </div>
    </ConnRow>
  );
}

/** Session Sync (N14): copy Claude Code / Codex terminal sessions into Omnex, per folder you tick. */
function useSyncFolders() {
  const [list, setList] = useState<SyncFolder[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () =>
    center
      .syncFolders()
      .then((v) => {
        setList(v);
        setErr(null);
      })
      .catch((e) => setErr(errorText(e)));
  useEffect(() => {
    void load();
  }, []);
  return { list, err, load };
}

function SessionSyncRow({ folders, open, setOpen }: { folders: ReturnType<typeof useSyncFolders>; open: boolean; setOpen: (v: boolean) => void }) {
  const { list, err, load } = folders;
  const [msg, setMsg] = useState<string | null>(null);
  const enabled = (list ?? []).filter((f) => f.enabled);
  const sessions = enabled.reduce((n, f) => n + f.sessions, 0);
  const last = Math.max(0, ...enabled.map((f) => f.lastActivity));

  function syncNow() {
    center
      .syncNow()
      .then((n) => {
        setMsg(`Sync done: ${plural(n, "session")} updated.`);
        void notifyConversationsChanged();
      })
      .catch((e) => setMsg(errorText(e)));
  }

  let status: string;
  let tone: Tone;
  if (!list) [status, tone] = [err ? `Unavailable · ${err}` : "Checking…", "muted"];
  else if (list.length === 0) [status, tone] = ["No Claude Code or Codex sessions found on this PC", "muted"];
  else if (enabled.length === 0) [status, tone] = [`Off · ${plural(list.length, "folder")} found`, "muted"];
  else [status, tone] = [`Syncing ${enabled.length} of ${plural(list.length, "folder")} · ${plural(sessions, "session")}${last > 0 ? ` · last activity ${ago(last)}` : ""}`, "ok"];

  const action =
    enabled.length > 0 ? (
      <button className="btn btn-sm" onClick={syncNow}>
        Sync now
      </button>
    ) : list && list.length > 0 ? (
      <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>
        Choose folders
      </button>
    ) : null;

  return (
    <ConnRow
      iconId="session-sync"
      title="Session Sync"
      badges={<span className="badge">Claude Code · Codex</span>}
      status={status}
      tone={tone}
      live={enabled.length > 0}
      note={msg ? { text: msg, tone: "muted" } : null}
      action={action}
      menu={[
        { label: "Choose folders…", onClick: () => setOpen(true) },
        { label: "Sync now", onClick: syncNow },
        { label: "Refresh list", onClick: () => void load() },
      ]}
      open={open}
      onToggle={() => setOpen(!open)}
    >
      <p className="muted small">
        Sessions you run in Claude Code or Codex in a terminal can show up here as read-only Omnex chats. Nothing syncs until
        you tick a folder. Omnex checks every 30 seconds.
      </p>
      {list && list.length === 0 && <p className="muted small">No Claude Code or Codex sessions found on this PC.</p>}
      {(list ?? []).map((f) => (
        <label key={f.tool + f.folder} className="row toggle sync-row">
          <input
            type="checkbox"
            checked={f.enabled}
            onChange={(e) =>
              void center
                .syncSet(f.tool, f.folder, e.target.checked)
                .then((n) => {
                  setMsg(e.target.checked ? `Synced ${plural(n, "session")}.` : "Stopped syncing this folder.");
                  void load();
                  void notifyConversationsChanged();
                })
                .catch((err) => setMsg(errorText(err)))
            }
          />
          <span className="badge">{f.tool === "codex" ? "Codex" : "Claude Code"}</span>
          <span className="grow mono small conn-folder">{f.folder}</span>
          <span className="muted small">
            {plural(f.sessions, "session")}
            {f.lastActivity > 0 && ` · ${new Date(f.lastActivity).toLocaleDateString()}`}
          </span>
        </label>
      ))}
      <div className="row">
        <button className="btn btn-sm" onClick={syncNow}>
          Sync now
        </button>
        <button className="btn btn-sm btn-ghost" onClick={() => void load()}>
          ↻ Refresh list
        </button>
      </div>
    </ConnRow>
  );
}

// ---------- page ----------

export function ConnectionsPage() {
  const { statuses, models, refresh } = useProviders();
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("all");
  const [openRows, setOpenRows] = useState<Record<string, boolean>>({});
  const [usage, setUsage] = useState<Record<string, ProviderUsage>>({});
  const auth = useAuthStatus();
  const folders = useSyncFolders();

  useEffect(() => {
    center
      .usageMeter()
      .then((rows) => setUsage(Object.fromEntries(rows.map((r) => [r.providerId, r]))))
      .catch(() => {});
  }, []);

  async function reDetect() {
    setBusy(true);
    await refresh().catch(() => {});
    void auth.load();
    void folders.load();
    setBusy(false);
  }

  const rowOpen = (id: string) => !!openRows[id];
  const setRowOpen = (id: string) => (v: boolean) => setOpenRows((o) => ({ ...o, [id]: v }));

  const subs = statuses.filter((p) => SUBSCRIPTION.includes(p.id));
  const local = statuses.filter((p) => p.kind === "local");
  const cloud = statuses.filter((p) => p.kind === "cloud" && !SUBSCRIPTION.includes(p.id));
  const testing = statuses.filter((p) => p.kind === "mock");
  const sessionActive = (folders.list ?? []).some((f) => f.enabled);
  const serverActive = syncServerActive(auth.s);
  const otherActive = Number(serverActive) + Number(sessionActive);
  const live = (l: ProviderStatus[]) => l.filter((p) => p.available).length;

  const activeTotal = live(subs) + live(local) + live(cloud) + otherActive;
  const total = subs.length + local.length + cloud.length + 2;

  const tabs: [Tab, string, number][] = [
    ["all", "All", total + testing.length],
    ["subs", "Subscriptions", subs.length],
    ["local", "Local", local.length],
    ["cloud", "Cloud API", cloud.length],
    ["other", "Other", 2 + testing.length],
  ];
  const show = (t: Tab) => tab === "all" || tab === t;

  const providerRows = (list: ProviderStatus[]) =>
    list.map((p) => <ProviderRow key={p.id} p={p} models={models.get(p.id)} usage={usage[p.id]} open={rowOpen(p.id)} setOpen={setRowOpen(p.id)} />);

  return (
    <div className="page connections-page">
      <div className="row">
        <h1 className="grow">Connections</h1>
        <HubActions>
          <button className="btn" onClick={() => void reDetect()} disabled={busy}>
            {busy ? "Detecting…" : "↻ Detect again"}
          </button>
        </HubActions>
      </div>
      <ConnectionAccounts />
      <button className="btn" onClick={() => navigate("accounts")}>◉ Accounts: sign in to Claude, ChatGPT, GitHub and more</button>
      {/* 5.7: ElevenLabs voices, Voice Design, cloning and more (Voice Studio). */}
      <div className="conn-eleven"><ElevenLabsAccount compact /></div>
      {/* 5.8 (N104): connectors (MCP servers) for Claude Code and Codex on every account. */}
      <ConnectorsCard />
      {/* N205: Omnex as a tool for other AIs (MCP server on this PC). */}
      <Suspense fallback={null}><OmnexToolServer /></Suspense>
      <p className="muted conn-intro">
        The provider key controls below edit the Default connection; named accounts are managed above. API keys are stored in the OS credential store; Omnex keeps only a reference and never shows a stored key again. A
        ChatGPT Plus or Claude Pro subscription does not include API access: keys come from platform.openai.com and
        platform.claude.com, billed per use.
      </p>

      <div className="conn-tabs" role="tablist" aria-label="Connection groups">
        {tabs.map(([id, label, n]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={"conn-tab" + (tab === id ? " active" : "")} onClick={() => setTab(id)}>
            {label}
            <span className="conn-tab-count">{n}</span>
          </button>
        ))}
      </div>

      <p className="conn-summary">
        You have <strong>{plural(activeTotal, "connection")}</strong> active.
        <span className="muted small"> Click a name for details and settings.</span>
      </p>

      {show("subs") && subs.length > 0 && (
        <GroupCard title="Your subscriptions" hint="no API key needed" active={live(subs)} total={subs.length}>
          {providerRows(subs)}
        </GroupCard>
      )}
      {/* 5.13 (N175): Omnex starts, stops and watches the home AI. */}
      {show("local") && <HomeEngineCard />}
      {/* N176: Code, Images or Game: who gets the graphics card. */}
      {show("local") && <GpuModeCard />}
      {/* N206: phones and laptops use the home AI through Omnex. */}
      {show("local") && <Suspense fallback={null}><HomeAiDevicesCard /></Suspense>}
      {show("local") && local.length > 0 && (
        <GroupCard title="Local models" hint="stay on this PC" active={live(local)} total={local.length}>
          {providerRows(local)}
        </GroupCard>
      )}
      {show("cloud") && cloud.length > 0 && (
        <GroupCard title="Cloud providers" hint="API keys, billed per use" active={live(cloud)} total={cloud.length}>
          {providerRows(cloud)}
        </GroupCard>
      )}
      {show("other") && (
        <GroupCard title="Sync" hint="your server and terminal sessions" active={otherActive} total={2}>
          <SyncServerRow auth={auth} open={rowOpen("sync-server")} setOpen={setRowOpen("sync-server")} />
          <SessionSyncRow folders={folders} open={rowOpen("session-sync")} setOpen={setRowOpen("session-sync")} />
        </GroupCard>
      )}
      {show("other") && testing.length > 0 && (
        <GroupCard title="Testing" hint="offline, no account" active={live(testing)} total={testing.length}>
          {providerRows(testing)}
        </GroupCard>
      )}
    </div>
  );
}
