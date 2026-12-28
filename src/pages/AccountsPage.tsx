// 5.6.10: one Accounts page (owner's design): GitHub, ChatGPT, Claude and Omnex Account tabs.
// Add, sign in, sign out, remove and switch accounts in one or two clicks. ChatGPT and Claude
// accounts each sign in to their own private folder, so several can stay signed in at once and
// Omnex uses whichever one is marked "In use".
import { AccountHealthPanel } from "../components/AccountHealth";
import { ElevenLabsAccount } from "./VoiceStudioPage";
import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { errorText } from "../lib/api";
import { clearModelCache, refreshProviders } from "../lib/providers";
import { onAiAccountSwitched, switchAiAccount } from "../lib/accountSwitch";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { ConnectionAccounts } from "../components/ConnectionAccounts";
import { PlanBars, type PlanUsage } from "../components/PlanUsage";
import { ProfilePage } from "./ProfilePage";
import { RotationPanel } from "../components/Rotation";

export type AccountsTab = "github" | "chatgpt" | "claude" | "elevenlabs" | "omnex" | "health" | "rotation";
export interface AiAccount {
  providerId: "claude-cli" | "codex-cli"; id: string | null; label: string; active: boolean; signedIn: boolean;
  email: string | null; name: string | null; org: string | null; plan: string | null; usage: PlanUsage;
}
interface GhAccount { id: string | null; label: string; active: boolean; login: string | null; name: string | null; error: string | null }

export const ACCOUNTS_TAB_EVENT = "omnex:accounts-tab";
const TABS: { id: AccountsTab; label: string; icon: string }[] = [
  { id: "github", label: "GitHub", icon: "⌘" },
  { id: "chatgpt", label: "ChatGPT", icon: "◎" },
  { id: "claude", label: "Claude", icon: "✳" },
  { id: "elevenlabs", label: "ElevenLabs", icon: "🎙" },
  { id: "omnex", label: "Omnex Account", icon: "⬡" },
  // 5.8.4 (N110): sign-in state, key age, who did the work, devices.
  { id: "health", label: "Health", icon: "♡" },
  // 5.9 (N90): ask-first rotation rules and soft budgets.
  { id: "rotation", label: "Rotation & budgets", icon: "⇆" },
];
const cap = (s: string | null) => (s ? s[0].toUpperCase() + s.slice(1) : "");
const initial = (a: { label: string; name?: string | null; email?: string | null }) => (a.name || a.email || a.label || "?").trim().charAt(0).toUpperCase();

/** Shared: every Claude / ChatGPT account with identity and plan usage (cached 60 s on the backend). */
export function useAiAccounts(): [AiAccount[] | null, (force?: boolean) => Promise<void>] {
  const [list, setList] = useState<AiAccount[] | null>(null);
  const load = useCallback(async (force = false) => {
    try { setList(await invoke<AiAccount[]>("ai_accounts", { force })); } catch { setList((l) => l ?? []); }
  }, []);
  useEffect(() => {
    void load();
    const un = listen("omnex://connection-account-changed", () => void load(true));
    // 5.6.11: a switch anywhere (menu, chat chip, Accounts, notifications) refreshes every list at once.
    const off = onAiAccountSwitched(() => void load(true));
    return () => { off(); void un.then((f) => f()); };
  }, [load]);
  return [list, load];
}

export function AccountsPage(props: { initialTab?: AccountsTab }) {
  const [tab, setTab] = useState<AccountsTab>(props.initialTab ?? "claude");
  useEffect(() => {
    const go = (e: Event) => setTab((e as CustomEvent<AccountsTab>).detail);
    window.addEventListener(ACCOUNTS_TAB_EVENT, go);
    return () => window.removeEventListener(ACCOUNTS_TAB_EVENT, go);
  }, []);
  return (
    <div className="page acc-page">
      <h1 className="ss-dup">Accounts</h1>
      <p className="muted">Sign in to the accounts Omnex uses. Keep as many signed in as you like and pick the one in use with one click.</p>
      <div className="acc-tabs" role="tablist" aria-label="Account type">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
            <span aria-hidden>{t.icon}</span> {t.label}
          </button>
        ))}
      </div>
      {tab === "claude" && <AiTab provider="claude-cli" />}
      {tab === "chatgpt" && <AiTab provider="codex-cli" />}
      {tab === "github" && <GitHubTab />}
      {tab === "elevenlabs" && <div className="acc-eleven"><ElevenLabsAccount compact /></div>}
      {tab === "omnex" && <div className="acc-omnex"><ProfilePage /></div>}
      {tab === "health" && <AccountHealthPanel />}
      {tab === "rotation" && <RotationPanel />}
    </div>
  );
}

// ---------- Claude / ChatGPT ----------
function AiTab({ provider }: { provider: "claude-cli" | "codex-cli" }) {
  const [all, reload] = useAiAccounts();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; tone?: "warn" | "ok" } | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; label: string } | null>(null);
  const [confirm, setConfirm] = useState<{ kind: "signout" | "remove"; a: AiAccount } | null>(null);
  const waitFor = useRef<string | null>(null);
  const brand = provider === "claude-cli" ? "Claude" : "ChatGPT";
  const tool = provider === "claude-cli" ? "Claude Code" : "Codex";
  const list = (all ?? []).filter((a) => a.providerId === provider);

  // After "Sign in", check every few seconds until the new sign-in shows up.
  useEffect(() => {
    if (!waitFor.current) return;
    const t = window.setInterval(() => void reload(true), 5000);
    const stop = window.setTimeout(() => { waitFor.current = null; window.clearInterval(t); }, 180_000);
    return () => { window.clearInterval(t); window.clearTimeout(stop); };
  }, [busy, reload]);
  useEffect(() => {
    const id = waitFor.current;
    if (id === null) return;
    const a = list.find((x) => (x.id ?? "default") === id);
    if (a?.signedIn) { waitFor.current = null; setMsg({ text: `Signed in${a.email ? ` as ${a.email}` : ""}. Omnex uses this account now.`, tone: "ok" }); }
  }, [list]);

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true); setMsg(null);
    try {
      await fn();
      clearModelCache(); await refreshProviders().catch(() => {}); await reload(true);
      if (done) setMsg({ text: done, tone: "ok" });
    } catch (e) { setMsg({ text: errorText(e), tone: "warn" }); } finally { setBusy(false); }
  };
  const use = (a: AiAccount) => run(() => switchAiAccount(provider, a.id, a.label), `${a.label} is now in use for ${brand}.`);
  const signIn = (a: AiAccount) => run(async () => {
    if (!a.active) await switchAiAccount(provider, a.id, a.label);
    await invoke("cli_sign_in", { providerId: provider });
    waitFor.current = a.id ?? "default";
  }, `A ${tool} sign-in window opened. Sign in there with the account you want; this page updates by itself.`);
  const add = () => run(async () => {
    const label = name.trim() || `${brand} account ${list.length + 1}`;
    const id = await invoke<string>("connection_account_add", { provider, label, secret: null });
    await switchAiAccount(provider, id, label);
    await invoke("cli_sign_in", { providerId: provider });
    waitFor.current = id; setAdding(false); setName("");
  }, `Added. A ${tool} sign-in window opened: sign in with the new account there and it appears here.`);

  return (
    <div className="acc-body">
      {msg && <p className={`acc-msg ${msg.tone === "warn" ? "tone-warn" : "tone-ok"}`} role="status">{msg.text}</p>}
      {all === null && <p className="muted">Loading your {brand} accounts…</p>}
      <div className="acc-list">
        {list.map((a) => (
          <div key={a.id ?? "default"} className={"acc-card" + (a.active ? " active" : "")}>
            <div className="acc-av" aria-hidden>{initial(a)}</div>
            <div className="acc-main">
              <div className="acc-title">
                {renaming && renaming.id === a.id ? (
                  <form onSubmit={(e) => { e.preventDefault(); void run(() => invoke("connection_account_rename", { id: a.id, label: renaming.label })); setRenaming(null); }}>
                    <input className="input" autoFocus value={renaming.label} maxLength={100} onChange={(e) => setRenaming({ ...renaming, label: e.target.value })} onBlur={() => setRenaming(null)} aria-label="Account name" />
                  </form>
                ) : (
                  <strong>{a.label}</strong>
                )}
                {a.id && !renaming && <button className="acc-icon-btn" onClick={() => setRenaming({ id: a.id!, label: a.label })} title="Rename" aria-label={`Rename ${a.label}`}>✎</button>}
                {a.active ? <span className="acc-pill in-use">● In use</span> : null}
              </div>
              <div className="muted small">
                {a.signedIn ? [a.email, a.org, a.plan && `${cap(a.plan)} plan`].filter(Boolean).join(" · ") || "Signed in" : "Not signed in"}
              </div>
              {a.signedIn && a.usage.windows.length > 0 && <PlanBars usage={a.usage} compact />}
              {a.signedIn && a.usage.note && !a.usage.windows.length && <p className="small muted">{a.usage.note}</p>}
            </div>
            <div className="acc-actions">
              {a.signedIn && !a.active && <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void use(a)}>Use this account</button>}
              {!a.signedIn && <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void signIn(a)}>Sign in</button>}
              {a.signedIn && <button className="btn btn-sm" disabled={busy} onClick={() => setConfirm({ kind: "signout", a })}>Sign out</button>}
              {a.id && <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => setConfirm({ kind: "remove", a })}>Remove</button>}
            </div>
          </div>
        ))}
      </div>
      {adding ? (
        <form className="acc-add" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <input className="input" autoFocus value={name} maxLength={100} placeholder={`Name it, e.g. "Work" or "Personal"`} onChange={(e) => setName(e.target.value)} aria-label="Account name" />
          <button className="btn btn-primary" disabled={busy}>Add and sign in</button>
          <button type="button" className="btn btn-ghost" onClick={() => setAdding(false)}>Cancel</button>
        </form>
      ) : (
        <button className="acc-add-btn" disabled={busy} onClick={() => setAdding(true)}>＋ Add another {brand} account</button>
      )}
      <p className="muted small acc-foot">
        Each account signs in through the official {tool} window into its own private folder on this computer, so they never mix. Omnex uses your {brand} plan; nothing is billed by Omnex.
      </p>
      <details className="acc-api">
        <summary>{brand === "Claude" ? "Anthropic" : "OpenAI"} API keys (pay per use)</summary>
        <ConnectionAccounts only={brand === "Claude" ? "anthropic" : "openai"} />
      </details>
      {confirm && (
        <ConfirmDialog
          title={confirm.kind === "remove" ? `Remove ${confirm.a.label}?` : `Sign out of ${confirm.a.label}?`}
          body={confirm.kind === "remove"
            ? `Omnex stops using this ${brand} account${confirm.a.active ? " and switches back to this computer's sign-in" : ""}. Its ${tool} chat history stays on this computer.`
            : confirm.a.id
              ? `This account stays in the list; sign in again any time.`
              : `This signs ${tool} itself out on this computer (for the terminal too). Sign in again any time.`}
          confirmLabel={confirm.kind === "remove" ? "Remove" : "Sign out"}
          danger
          onConfirm={() => {
            const c = confirm; setConfirm(null);
            void run(() => c.kind === "remove" ? invoke("connection_account_remove", { id: c.a.id }) : invoke("cli_sign_out", { provider, id: c.a.id }), c.kind === "remove" ? `Removed ${c.a.label}.` : `Signed out of ${c.a.label}.`);
          }}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}

// ---------- GitHub ----------
function GitHubTab() {
  const [list, setList] = useState<GhAccount[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; tone?: "warn" | "ok" } | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [token, setToken] = useState("");
  const [confirm, setConfirm] = useState<GhAccount | null>(null);
  const load = useCallback(() => invoke<GhAccount[]>("github_accounts_info").then(setList).catch((e) => { setList([]); setMsg({ text: errorText(e), tone: "warn" }); }), []);
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true); setMsg(null);
    try { await fn(); await load(); if (done) setMsg({ text: done, tone: "ok" }); } catch (e) { setMsg({ text: errorText(e), tone: "warn" }); } finally { setBusy(false); }
  };
  const add = () => run(async () => {
    const hasMain = (list ?? []).some((a) => a.id === null);
    if (!hasMain && !(list ?? []).length) {
      await invoke("github_connect", { secret: token.trim() });
    } else {
      const id = await invoke<string>("connection_account_add", { provider: "github", label: name.trim() || `GitHub account ${(list ?? []).length + 1}`, secret: token.trim() });
      await invoke("connection_account_select", { provider: "github", id });
    }
    setToken(""); setName(""); setAdding(false);
  }, "Connected. Omnex uses this GitHub account now.");
  const remove = (a: GhAccount) => run(async () => {
    if (a.id) await invoke("connection_account_remove", { id: a.id });
    else { await invoke("connection_account_select", { provider: "github", id: null }); await invoke("github_disconnect"); }
  }, `Signed out of ${a.login ? `@${a.login}` : a.label}.`);

  return (
    <div className="acc-body">
      {msg && <p className={`acc-msg ${msg.tone === "warn" ? "tone-warn" : "tone-ok"}`} role="status">{msg.text}</p>}
      {list === null && <p className="muted">Checking your GitHub accounts…</p>}
      {list?.length === 0 && !adding && <p className="muted">No GitHub account connected yet.</p>}
      <div className="acc-list">
        {(list ?? []).map((a) => (
          <div key={a.id ?? "main"} className={"acc-card" + (a.active ? " active" : "")}>
            <div className="acc-av" aria-hidden>{(a.login || a.label).charAt(0).toUpperCase()}</div>
            <div className="acc-main">
              <div className="acc-title"><strong>{a.login ? `@${a.login}` : a.label}</strong>{a.active && <span className="acc-pill in-use">● In use</span>}</div>
              <div className={"small " + (a.error ? "tone-warn" : "muted")}>{a.error ? `Token problem: ${a.error}` : [a.name, a.label].filter(Boolean).join(" · ")}</div>
            </div>
            <div className="acc-actions">
              {!a.active && !a.error && <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void run(() => invoke("connection_account_select", { provider: "github", id: a.id }), "Switched GitHub account.")}>Use this account</button>}
              <button className="btn btn-sm" disabled={busy} onClick={() => setConfirm(a)}>Sign out</button>
            </div>
          </div>
        ))}
      </div>
      {adding ? (
        <form className="acc-add acc-add-gh" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          {(list ?? []).length > 0 && <input className="input" value={name} maxLength={100} placeholder='Name it, e.g. "Work"' onChange={(e) => setName(e.target.value)} aria-label="Account name" />}
          <input className="input" type="password" autoComplete="off" required value={token} placeholder="Paste a GitHub token" onChange={(e) => setToken(e.target.value)} aria-label="GitHub token" />
          <button className="btn btn-primary" disabled={busy || token.trim().length < 20}>Connect</button>
          <button type="button" className="btn btn-ghost" onClick={() => setAdding(false)}>Cancel</button>
          <p className="muted small">No token yet? <button type="button" className="link-btn" onClick={() => void invoke("github_open_token_page")}>Create one on GitHub ↗</button> (give it access to the repositories you want, then paste it here). It's kept in your system's secure vault.</p>
        </form>
      ) : (
        <button className="acc-add-btn" disabled={busy} onClick={() => setAdding(true)}>＋ {(list ?? []).length ? "Add another GitHub account" : "Connect GitHub"}</button>
      )}
      {confirm && (
        <ConfirmDialog
          title={`Sign out of ${confirm.login ? `@${confirm.login}` : confirm.label}?`}
          body="Omnex deletes this account's GitHub token from your system's vault. Connect it again any time with a token."
          confirmLabel="Sign out"
          danger
          onConfirm={() => { const c = confirm; setConfirm(null); void remove(c); }}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}
