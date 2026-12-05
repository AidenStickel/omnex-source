import { useEffect, useRef, useState, type ReactNode } from "react";
import { SupportCard } from "../components/Support";
import { ReliabilityCard } from "../components/Reliability";
import { invoke } from "@tauri-apps/api/core";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { MultiAISettingsCard } from "../components/MultiAISettingsCard";
import { VersionSwitcherCard } from "../components/VersionSwitcher";
import type { Page } from "../components/Sidebar";
import { api, center, errorText, notifyConversationsChanged, workspaces, type BackupInfo } from "../lib/api";
import { LIGHT_THEMES, useSettings, type Theme } from "../lib/settings";
import { behind, newer, platformLabel, type FleetStatus } from "../components/FleetPrompt";
import type { AuditEvent, Check } from "../lib/api";
import { listen } from "@tauri-apps/api/event";
import { AccountTools } from "../components/AccountTools";
import { account, SYNC_CHANGED, type AuthStatus } from "../lib/account";
import { playIntroSound } from "../lib/sound";
import { UPDATE_REPO } from "../lib/updater";
import type { UpdaterState } from "../lib/useUpdater";
import { DriveSettings } from "../components/DrivePanel";
import { OfficeSettings } from "../components/OfficeSettings";
import { CodeSessionSettings, LookSettings } from "../components/code/CodeSettings";
import { LiveSyncSettings } from "../components/LiveSync";

/** Custom Themes (27). Bento comes from the design directions (#10). Orbit and Synthwave Command were removed in 5.6.9;
 *  5.7.1 replaced Aurora Glass with Carbon Pro (the default). */
const ALL_THEME_CARDS: { id: Theme; name: string; note: string; bg: string; dots: string[] }[] = [
  { id: "carbon", name: "Carbon Pro", note: "Default · flat charcoal, line icons, quiet color", bg: "linear-gradient(90deg, #141414 0 30%, #111111 30%)", dots: ["#8b5cf6", "#262626", "#ededed"] },
  { id: "mica", name: "Mica Violet", note: "New look #1 · Windows 11 Fluent", bg: "radial-gradient(120% 80% at 0% 0%, #2b2436, #1f1d24 60%)", dots: ["#b794ff", "#34313b", "#f3f2f6"] },
  { id: "graphite", name: "Graphite Pro", note: "New look #2 · dense pro tool", bg: "#17181b", dots: ["#8b5cf6", "#26282d", "#e6e6ea"] },
  { id: "sand", name: "Sand & Ink", note: "New look #3 · warm paper, plum ink", bg: "#f4efe6", dots: ["#5b2a86", "#efe7da", "#2b1d3a"] },
  { id: "dark", name: "Omnex Dark", note: "Classic", bg: "#0f0d17", dots: ["#8b3df0", "#b384f8", "#ece9f6"] },
  { id: "light", name: "Light", note: "Bright", bg: "#f6f4fb", dots: ["#7a2be0", "#9a5cf0", "#1c1530"] },
  { id: "oled", name: "OLED Black", note: "Pure black", bg: "#000000", dots: ["#8b3df0", "#b384f8", "#ece9f6"] },
  { id: "bento", name: "Bento Board", note: "Design #10 · tiles + lime", bg: "#0e0e10", dots: ["#c6f432", "#ff7a1a", "#5b8cff"] },
  {
    id: "workbench",
    name: "Workbench",
    note: "Layout #22 · IDE dark, bottom panel",
    bg: "linear-gradient(180deg, #252526 0 22%, #1e1e1e 22% 91%, #007acc 91%)",
    dots: ["#007acc", "#264f78", "#d4d4d4"],
  },
];

/** 5.9: Carbon Pro and Light only. */
const THEME_CARDS = ALL_THEME_CARDS.filter((t) => t.id === "carbon" || t.id === "light");

/** 5.8 (N53): one About you profile sent to every AI (Claude, ChatGPT, local), off per chat or in temporary chats. */
function AboutYouCard() {
  const [text, setText] = useState("");
  const [on, setOn] = useState(true);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    api.settingsAll().then((s) => { setText(s["profile.aboutYou"] ?? ""); setOn(s["profile.aboutOn"] !== "0"); }).catch(() => {});
  }, []);
  // 5.8 (N105): the same About you and memories in Claude Code's CLAUDE.md and Codex's AGENTS.md.
  const [shared, setShared] = useState<{ synced: string[]; targets: string[] } | null>(null);
  const loadShared = () => void invoke<{ synced: string[]; targets: string[] }>("shared_memory_status").then(setShared).catch(() => {});
  useEffect(loadShared, []);
  const share = async (v: boolean) => {
    try {
      const n = await invoke<number>("shared_memory_sync", { on: v });
      setSaved(v ? `Shared with Claude Code and Codex (${n} file${n === 1 ? "" : "s"} updated).` : "Removed from Claude Code and Codex.");
      loadShared();
    } catch (e) { setSaved(errorText(e)); }
  };
  const save = async () => {
    await api.settingsSet("profile.aboutYou", text.trim().slice(0, 4000));
    await api.settingsSet("profile.aboutOn", on ? "1" : "0");
    if (shared?.synced.length) await invoke("shared_memory_sync", { on: true }).catch(() => {});
    setSaved("Saved. Every AI gets this from your next message.");
  };
  return (
    <div className="card">
      <h3>About you</h3>
      <p className="muted small">What every AI in Omnex should know about you: your work, how you like answers, what to avoid. It's added to Claude, ChatGPT and local AI chats (not to temporary chats). Turn it off for one chat with the About you button in that chat. Synced to your other computers.</p>
      <textarea className="input" rows={5} value={text} maxLength={4000} onChange={(e) => { setText(e.target.value); setSaved(null); }} placeholder="e.g. I build the Omnex desktop app (Tauri, React, Rust). Keep answers short and practical; show code, not theory." style={{ width: "100%" }} />
      <div className="row" style={{ marginTop: 8, gap: 10 }}>
        <label className="row toggle grow"><input type="checkbox" checked={on} onChange={(e) => { setOn(e.target.checked); setSaved(null); }} /> Send About you to every AI</label>
        <span className="small muted">{text.length} / 4000</span>
        <button className="btn btn-primary btn-sm" onClick={() => void save()}>Save</button>
      </div>
      {shared && shared.targets.length > 0 && (
        <div className="row" style={{ marginTop: 10, gap: 8, flexWrap: "wrap" }}>
          <span className="small muted grow">
            {shared.synced.length ? `Also in Claude Code and Codex in the terminal (${shared.synced.length} file${shared.synced.length === 1 ? "" : "s"}: CLAUDE.md / AGENTS.md).` : "Claude Code and Codex in the terminal don't know this yet. Share it to add About you and your global memories to their CLAUDE.md / AGENTS.md (your own text there stays as it is)."}
          </span>
          {shared.synced.length ? (
            <>
              <button className="btn btn-sm" onClick={() => void share(true)}>Update</button>
              <button className="btn btn-sm btn-ghost" onClick={() => void share(false)}>Remove</button>
            </>
          ) : (
            <button className="btn btn-sm" onClick={() => void share(true)}>Share with Claude Code and Codex</button>
          )}
        </div>
      )}
      {saved && <p className="small tone-ok">{saved}</p>}
    </div>
  );
}

/** Privacy firewall (109), offline switch (110), budget (36, 93), price overrides. */
function PrivacySpending() {
  const { settings, set } = useSettings();
  const [budget, setBudget] = useState(settings.budgetMonthlyUsd);
  const [price, setPrice] = useState({ provider: "openai", model: "", input: "", output: "" });
  const [msg, setMsg] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<[string, string][]>([]);

  const loadOverrides = () =>
    api
      .settingsAll()
      .then((all) => setOverrides(Object.entries(all).filter(([k, v]) => k.startsWith("price.") && v)))
      .catch(() => {});
  useEffect(() => {
    void loadOverrides();
  }, []);
  useEffect(() => setBudget(settings.budgetMonthlyUsd), [settings.budgetMonthlyUsd]);

  async function saveBudget() {
    const v = budget.trim();
    if (v !== "none" && v !== "" && !(Number(v) >= 0)) return setMsg("Enter a dollar amount, or 'none' for no limit.");
    await set("budgetMonthlyUsd", v || "none");
    setMsg("Budget saved.");
  }

  async function savePrice() {
    const { provider, model, input, output } = price;
    if (!model.trim() || !(Number(input) >= 0) || !(Number(output) >= 0)) return setMsg("Enter a model and both prices.");
    await api.settingsSet(`price.${provider}.${model.trim()}`, `${Number(input)},${Number(output)}`);
    setPrice({ ...price, model: "", input: "", output: "" });
    setMsg("Price saved.");
    void loadOverrides();
  }

  return (
    <div className="card">
      <h3>Privacy and spending</h3>
      <label className="row toggle">
        <input type="checkbox" checked={settings.offlineEnabled} onChange={(e) => void set("offlineEnabled", e.target.checked)} />
        <span>
          <strong>Offline mode:</strong> block every cloud request and use local models only
        </span>
      </label>
      <label className="row toggle">
        <input type="checkbox" checked={settings.privacyFirewall} onChange={(e) => void set("privacyFirewall", e.target.checked)} />
        Privacy firewall: ask before sending emails, phone numbers, SSNs, card numbers, keys, MRNs or dates of birth to a cloud model
      </label>
      {settings.privacyFirewall && <LocalOnlyToggle />}
      <div className="row">
        <label htmlFor="budget">Monthly cloud budget (USD)</label>
        <input id="budget" className="input narrow" value={budget} onChange={(e) => setBudget(e.target.value)} />
        <button className="btn btn-sm" onClick={() => void saveBudget()} disabled={budget === settings.budgetMonthlyUsd}>
          Save
        </button>
        <span className="muted small">Requests that would go over are blocked. "none" removes the limit.</span>
      </div>
      <h4>Model prices (per 1M tokens)</h4>
      <p className="muted small">
        Claude prices are built in. For other cloud models, enter the provider's current price so their cost counts toward the
        budget.
      </p>
      <div className="row">
        <select className="select" value={price.provider} onChange={(e) => setPrice({ ...price, provider: e.target.value })} aria-label="Provider">
          {["openai", "gemini", "openrouter", "mistral", "deepseek", "groq", "xai", "anthropic"].map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <input className="input narrow-l" placeholder="model id" value={price.model} onChange={(e) => setPrice({ ...price, model: e.target.value })} />
        <input className="input narrow" placeholder="$ in" value={price.input} onChange={(e) => setPrice({ ...price, input: e.target.value })} />
        <input className="input narrow" placeholder="$ out" value={price.output} onChange={(e) => setPrice({ ...price, output: e.target.value })} />
        <button className="btn btn-sm" onClick={() => void savePrice()}>
          Add
        </button>
      </div>
      {overrides.length > 0 && (
        <table className="table">
          <tbody>
            {overrides.map(([k, v]) => (
              <tr key={k}>
                <td className="mono">{k.replace(/^price\./, "")}</td>
                <td className="mono">{v.replace(",", " in / ")} out</td>
                <td>
                  <button
                    className="link-btn"
                    onClick={() => void api.settingsSet(k, "").then(loadOverrides)}
                    aria-label={`Remove price for ${k}`}
                  >
                    remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {msg && <p className="muted small">{msg}</p>}
    </div>
  );
}


/** 4.6: account, cloud sync status and the sync passphrase. */
function AccountCard() {
  const [s, setS] = useState<AuthStatus | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pass, setPass] = useState("");
  const load = () => account.status().then(setS).catch(() => {});
  useEffect(() => {
    void load();
    const un = listen(SYNC_CHANGED, () => void load());
    const t = window.setInterval(() => void load(), 5000);
    return () => {
      void un.then((f) => f());
      window.clearInterval(t);
    };
  }, []);
  if (!s) return null;
  const sync = s.sync;
  const label: Record<string, string> = { idle: "Synced", syncing: "Syncing…", error: "Sync error", offline: "Paused (offline mode)", off: "Not syncing", "": "Starting…" };
  const authChanged = () => window.dispatchEvent(new Event("omnex:auth-changed"));
  return (
    <div className="card">
      <h3>Account and cloud sync</h3>
      {s.localAccount ? (
        <>
          <div className="row">
            <span className="grow">
              Signed in as <strong>{s.email}</strong>
            </span>
            <span className="sync-pill">● Local account</span>
          </div>
          <p className="muted small">
            This account is stored only on this PC, because the sync server couldn't be reached when you signed in. Your data
            stays on this PC. To back it up and use it on other computers, sign in to the cloud once the server is reachable.
          </p>
          <div className="row">
            <button
              className="btn btn-sm btn-primary"
              onClick={() =>
                void account
                  .signOut()
                  .then(() => account.useOffline(false))
                  .then(authChanged)
                  .catch((e) => setMsg(errorText(e)))
              }
            >
              Sign in to cloud
            </button>
            <button
              className="btn btn-sm btn-ghost"
              onClick={() =>
                void account
                  .signOut()
                  .then(() => {
                    authChanged();
                    void load();
                  })
                  .catch((e) => setMsg(errorText(e)))
              }
            >
              Sign out
            </button>
          </div>
        </>
      ) : !s.signedIn ? (
        <>
          <p className="muted small">
            {s.offlineChosen
              ? "You're using Omnex offline on this PC. Sign in to back up everything to the cloud and use it on your other computers."
              : "Not signed in."}
          </p>
          <button className="btn btn-primary" onClick={() => void account.useOffline(false).then(authChanged)}>
            Sign in or create account
          </button>
        </>
      ) : (
        <>
          <div className="row">
            <span className="grow">
              Signed in as <strong>{s.email}</strong>
            </span>
            <span className={`sync-pill ${sync.state}`}>● {label[sync.state] ?? sync.state}</span>
          </div>
          <p className="muted small">
            Everything syncs: chats, projects, memories, knowledge, tasks, templates, settings, attachments and snapshots.
            {sync.lastSyncAt > 0 && ` Last sync ${new Date(sync.lastSyncAt).toLocaleTimeString()}.`}
            {sync.pending > 0 && ` ${sync.pending} change${sync.pending === 1 ? "" : "s"} waiting to upload.`}
          </p>
          {sync.lastError && <p className="error-text small">{sync.lastError}</p>}
          <div className="row">
            <button className="btn btn-sm" onClick={() => void account.syncNow()}>
              Sync now
            </button>
            <button
              className="btn btn-sm btn-ghost"
              onClick={() =>
                void account
                  .signOut()
                  .then(() => {
                    setMsg("Signed out. Your data stays on this PC.");
                    authChanged();
                    void load();
                  })
                  .catch((e) => setMsg(errorText(e)))
              }
            >
              Sign out
            </button>
          </div>
          <h3 style={{ marginTop: 16 }}>API keys and tokens</h3>
          {sync.vaultUnlocked ? (
            <p className="muted small">✓ Encrypted with your sync passphrase and synced. The cloud can't read them.</p>
          ) : (
            <>
              <p className="muted small">
                {sync.hasVault
                  ? "Enter your sync passphrase to restore your keys on this computer."
                  : "Choose a sync passphrase to sync your keys end-to-end encrypted. Until then, keys stay on this PC."}
              </p>
              <div className="row">
                <input className="input grow" type="password" placeholder="Sync passphrase (8+ characters)" value={pass} onChange={(e) => setPass(e.target.value)} />
                <button
                  className="btn btn-sm"
                  disabled={pass.length < 8}
                  onClick={() =>
                    void (sync.hasVault ? account.vaultUnlock(pass).then((n) => setMsg(`Restored ${n} key${n === 1 ? "" : "s"}.`)) : account.vaultCreate(pass).then(() => setMsg("Keys are now synced, encrypted.")))
                      .then(() => {
                        setPass("");
                        void load();
                      })
                      .catch((e) => setMsg(errorText(e)))
                  }
                >
                  {sync.hasVault ? "Unlock" : "Set passphrase"}
                </button>
              </div>
            </>
          )}
        </>
      )}
      {msg && <p className="muted small">{msg}</p>}
      <ServerPicker current={s.configured ? s.url : ""} onSaved={() => void load()} />
    </div>
  );
}

/** Change the sync server (hosted Supabase or your own). */
function ServerPicker(props: { current: string; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [err, setErr] = useState<string | null>(null);
  return (
    <div>
      <p className="muted small">
        Server: {props.current || "not set up"}{" "}
        <button className="link-btn" onClick={() => setOpen(!open)}>
          {open ? "Cancel" : "Change server"}
        </button>
      </p>
      {open && (
        <>
          <p className="muted small">
            Enter your Supabase project URL (hosted or self-hosted) and its public (anon) key. Omnex tests them before
            saving. Leave the key blank to use the built-in one. Sign out first if you're moving to a new server.
          </p>
          <div className="row">
            <input className="input grow mono" placeholder="https://sync.example.com" value={url} onChange={(e) => setUrl(e.target.value)} />
          </div>
          <div className="row">
            <input className="input grow mono" placeholder="Public (anon) key — leave blank for the built-in key" value={key} onChange={(e) => setKey(e.target.value)} />
            <button
              className="btn btn-sm"
              onClick={() =>
                void account
                  .configure(url, key)
                  .then(() => {
                    setOpen(false);
                    setErr(null);
                    props.onSaved();
                  })
                  .catch((e) => setErr(errorText(e)))
              }
            >
              Save
            </button>
          </div>
          {err && <p className="error-text small">{err}</p>}
        </>
      )}
    </div>
  );
}

/** 4.6: full screen (on by default at launch; F11 toggles). */
function DisplayCard() {
  const [on, setOn] = useState(true);
  useEffect(() => {
    api.settingsAll().then((v) => setOn(v["ui.fullscreen"] !== "0")).catch(() => {});
  }, []);
  return (
    <div className="card">
      <h3>Display</h3>
      <label className="row toggle">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            const next = e.target.checked;
            setOn(next);
            void center.fullscreen(next, true).catch(() => {});
          }}
        />
        Full screen (Omnex opens in full screen every time)
      </label>
      <p className="muted small">Press F11 any time to switch between full screen and a window.</p>
    </div>
  );
}

type MobileStatus = { host: boolean; waiting: number; accepted: number; rejected: number; lastAt: number | null; automationOn: boolean; dryRun: boolean };

/** 5.2 Omnex Mobile: this computer runs prompts queued on the Android app. */
function MobileCard() {
  const [st, setSt] = useState<MobileStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => invoke<MobileStatus>("mobile_status").then(setSt).catch((e) => setErr(errorText(e)));
  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), 15000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div className="card mobile-card">
      <h3>Omnex Mobile</h3>
      <p className="muted small">
        Queue prompts from the Omnex Android app. The phone signs in to the same account and sync server; this computer turns each prompt into an
        automation task, so it runs here (after a usage limit resets, if needed) and the answer syncs back to the phone.
      </p>
      {err && <div className="alert alert-error" role="alert">{err}</div>}
      <label className="row toggle">
        <input
          type="checkbox"
          checked={!!st?.host}
          disabled={!st}
          onChange={(e) => void invoke<MobileStatus>("mobile_set_host", { host: e.target.checked }).then(setSt).catch((x) => setErr(errorText(x)))}
        />
        Run prompts from my phone on this computer
      </label>
      <p className="muted small">Turn this on for one computer only. It applies to this computer and does not sync.</p>
      {st && (
        <p className="small" role="status">
          {st.waiting} waiting · {st.accepted} queued as tasks · {st.rejected} rejected
          {st.lastAt ? ` · last from phone ${new Date(st.lastAt).toLocaleString()}` : ""}
        </p>
      )}
      {st?.host && !st.automationOn && <div className="alert alert-warn">Automation is off, so phone prompts will wait in the queue. Turn it on in Automation.</div>}
      {st?.host && st.dryRun && <div className="alert alert-warn">Global dry run is on, so phone prompts are recorded but nothing is sent. Turn it off in Automation.</div>}
      <div className="row">
        <button className="btn btn-sm" onClick={() => void invoke("mobile_open_download").catch((x) => setErr(errorText(x)))}>Get the Android app</button>
      </div>
      <p className="muted small">On the phone: install the APK, turn on Tailscale, then sign in with your Omnex account.</p>
      {st?.host && <MobileLinkSection />}
      <p className="muted small">Phone notifications are built into Omnex Mobile: it shows this computer's notices as normal Android notifications. No extra app needed.</p>
    </div>
  );
}

type LinkState = { running: boolean; port?: number; fingerprint?: string; addresses?: { kind: string; ip: string }[] };

/** 5.4: the live link the phone uses for streaming chat, statistics and PC control. */
function MobileLinkSection() {
  const [link, setLink] = useState<LinkState | null>(null);
  const [on, setOn] = useState(true);
  const [port, setPort] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const load = () => invoke<LinkState>("mobile_link_status").then((l) => { setLink(l); setOn(l.running); if (l.port) setPort(String(l.port)); }).catch((e) => setErr(errorText(e)));
  useEffect(() => { void load(); }, []);
  const apply = (enabled: boolean, p?: number) => invoke<LinkState>("mobile_link_set", { enabled, port: p ?? null }).then((l) => { setLink(l); setOn(l.running); setErr(null); }).catch((e) => setErr(errorText(e)));
  return (
    <div className="mobile-sub">
      <h4>Live link</h4>
      <label className="row toggle">
        <input type="checkbox" checked={on} onChange={(e) => { setOn(e.target.checked); void apply(e.target.checked); }} />
        Let my phone chat, see statistics and control this computer directly (streams replies)
      </label>
      {err && <div className="alert alert-error" role="alert">{err}</div>}
      {link?.running && (
        <>
          <p className="small" role="status">
            Listening on port {link.port} · {(link.addresses ?? []).map((a) => `${a.kind === "tailscale" ? "Tailscale" : "Wi-Fi"} ${a.ip}`).join(" · ") || "no network address found"}
          </p>
          <p className="muted small mono wrap">Certificate fingerprint {link.fingerprint}</p>
        </>
      )}
      <p className="muted small">
        Only devices on your Tailscale network or home network can connect, and only when signed in to your Omnex account. The connection is encrypted with a
        certificate your phone learns through sync. If Windows asks whether Omnex may use private networks, allow it. Without the live link, the phone still works
        through your sync server (slower, no streaming).
      </p>
      <div className="row">
        <label>Port <input className="input" style={{ width: 90 }} value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, ""))} /></label>
        <button className="btn btn-sm" disabled={!port || !on} onClick={() => void apply(true, Number(port))}>Use port</button>
      </div>
    </div>
  );
}

/** 4.5: notifications, global shortcuts (off until set) and computer-action folder access. */
function DesktopCard() {
  const [vals, setVals] = useState<Record<string, string>>({});
  const [grants, setGrants] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    api.settingsAll().then(setVals).catch(() => {});
    center.grants().then(setGrants).catch(() => {});
  }, []);
  const notifOn = vals["notifications.enabled"] !== "0";
  const sc = (k: string) => vals[`shortcut.${k}`] ?? "";
  async function saveShortcuts() {
    try {
      const problems = await center.shortcutsSet(sc("open"), sc("automation"), sc("stop"), vals["shortcut.quick"] ?? "Ctrl+Alt+Space");
      setMsg(problems.length ? problems.join(" ") : "Shortcuts saved. Leave a box empty to turn that shortcut off.");
    } catch (e) {
      setMsg(errorText(e));
    }
  }
  return (
    <div className="card">
      <h3>Desktop</h3>
      <label className="row toggle">
        <input
          type="checkbox"
          checked={notifOn}
          onChange={(e) => {
            const v = e.target.checked ? "1" : "0";
            setVals({ ...vals, "notifications.enabled": v });
            void api.settingsSet("notifications.enabled", v);
          }}
        />
        Windows notifications (task finished, failed, waiting for approval, usage limit reset)
      </label>
      <p className="muted small">
        Global shortcuts work even when Omnex is in the background. They are off until you type one, for example
        Ctrl+Alt+O.
      </p>
      <div className="shortcut-grid">
        {[
          ["open", "Show Omnex"],
          ["automation", "Turn automation on/off"],
          ["stop", "Emergency stop"],
          ["quick", "Quick entry over any app (5.9)"],
        ].map(([k, label]) => (
          <label key={k} className="field">
            <span>{label}</span>
            <input
              className="input mono"
              placeholder="Off"
              value={k === "quick" ? (vals["shortcut.quick"] ?? "Ctrl+Alt+Space") : sc(k)}
              onChange={(e) => setVals({ ...vals, [`shortcut.${k}`]: e.target.value })}
            />
          </label>
        ))}
      </div>
      <div className="row">
        <button className="btn btn-sm" onClick={() => void saveShortcuts()}>
          Save shortcuts
        </button>
      </div>
      <h3 style={{ marginTop: 16 }}>Computer actions: folder access</h3>
      <p className="muted small">
        Turn on 🖱 Actions in a chat to let the AI propose actions on this PC. You approve every action. File actions only
        work inside the folders listed here.
      </p>
      {grants.length === 0 && <p className="muted small">No folders yet. File actions are blocked.</p>}
      {grants.map((g) => (
        <div key={g} className="cp-row">
          <span className="grow mono small">{g}</span>
          <button className="link-btn danger-text" onClick={() => void center.grantRemove(g).then(setGrants)} aria-label={`Remove ${g}`}>
            ✕
          </button>
        </div>
      ))}
      <div className="row">
        <button className="btn btn-sm" onClick={() => void center.grantAdd().then(setGrants).catch((e) => setMsg(errorText(e)))}>
          + Add folder
        </button>
      </div>
      {msg && <p className="muted small">{msg}</p>}
    </div>
  );
}

/** Automatic Backups (31). */
function BackupsCard() {
  const [list, setList] = useState<BackupInfo[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => workspaces.backups().then(setList).catch(() => {});
  useEffect(() => {
    void load();
  }, []);
  return (
    <div className="card">
      <h3>Backups</h3>
      <p className="muted small">
        Omnex copies its database once a day when it starts and keeps the newest 7 copies. API keys stay in Windows Credential
        Manager and are not in backups. To restore, close Omnex and replace omnex.db in the data folder with a backup copy.
      </p>
      <div className="row">
        <button
          className="btn"
          onClick={() =>
            void workspaces
              .backupNow()
              .then((b) => {
                setMsg(`Backed up: ${b.name}`);
                void load();
              })
              .catch((e) => setMsg(errorText(e)))
          }
        >
          Back up now
        </button>
        <button className="btn" onClick={() => void workspaces.backupOpenDir().catch((e) => setMsg(errorText(e)))}>
          Open backups folder
        </button>
        {list[0] && <span className="muted small">Latest: {new Date(list[0].createdAt).toLocaleString()}</span>}
      </div>
      {msg && <p className="muted small">{msg}</p>}
    </div>
  );
}

type GroupId = "general" | "appearance" | "account" | "sync" | "privacy" | "devices" | "updates" | "data" | "advanced" | "developer";
interface SettingsGroupDef { id: GroupId; icon: string; color: string; title: string; summary: string; keywords: string }
/** 5.6.11: Settings are grouped into categories you click to open (owner: more compact and organized, with search). */
const SETTINGS_GROUPS: SettingsGroupDef[] = [
  { id: "general", icon: "⚙", color: "#a78bfa", title: "General", summary: "About you, mode, workflow autonomy, push-to-talk, desktop and folder access", keywords: "about you profile personal instructions custom instructions simple advanced mode autonomy approve approval workflow steps ask automatic push to talk voice microphone whisper speech dictation desktop notifications windows tray global shortcuts hotkeys computer actions folder access allowed folders" },
  { id: "appearance", icon: "🎨", color: "#f472b6", title: "Appearance", summary: "Theme, logo animation, display and intro", keywords: "chat code layout look menu button split panel icon launcher sidebar environments theme carbon pro dark light oled mica graphite sand bento workbench colors icons logo animation animate display full screen zoom size startup intro sound volume replay" },
  { id: "account", icon: "👤", color: "#5eead4", title: "Account, sync & server", summary: "Omnex account, cloud sync, API keys, private server and backups", keywords: "account sign in sign out profile email cloud sync supabase server self-host api keys tokens vault docker private server backups restore export import" },
  { id: "sync", icon: "⇅", color: "#a5b4fc", title: "Live sync", summary: "Claude and ChatGPT chats, Claude Code and Codex sessions, synced into Omnex as they happen", keywords: "live sync claude chatgpt claude.ai chatgpt.com conversations chats sessions claude code codex browser extension import carry over continue sync now last sync badge" },
  { id: "privacy", icon: "🛡", color: "#34d399", title: "Privacy & spending", summary: "Privacy firewall, offline switch, monthly budget and prices", keywords: "privacy firewall sensitive data offline local only switch budget spending cost money monthly limit price overrides dollars" },
  { id: "devices", icon: "📱", color: "#60a5fa", title: "Phone & devices", summary: "Omnex Mobile, linking your phone and your other computers", keywords: "mobile phone android app link pair qr ntfy notifications widget devices mac pc fleet update all devices versions" },
  { id: "updates", icon: "⟳", color: "#fbbf24", title: "Updates & about", summary: "Automatic updates, version, what's new, support and feedback", keywords: "updates update check automatically install github releases previous versions version about what's new tutorial tour support paypal ko-fi kofi sponsor donate pay what you want feedback bug report developer mode" },
  { id: "data", icon: "🗂", color: "#fb923c", title: "Data", summary: "Delete all conversations and open the data folder", keywords: "data delete all conversations chats history data folder files storage database" },
  { id: "developer", icon: "⌘", color: "#f472b6", title: "Developer", summary: "Version switcher: run any Omnex version, download or downgrade from GitHub", keywords: "developer version switcher versions history downgrade older version rollback github release test copy build portable relaunch" },
  { id: "advanced", icon: "🧪", color: "#94a3b8", title: "Advanced", summary: "Multi-AI defaults and diagnostics", keywords: "advanced multi-ai compare defaults diagnostics health checks audit log debug" },
];

function SettingsGroup(props: { group: SettingsGroupDef; open: boolean; onToggle: () => void; children: ReactNode }) {
  const g = props.group;
  return (
    <section className={"set-group" + (props.open ? " open" : "")} style={{ ["--c" as string]: g.color }}>
      <button className="set-head" aria-expanded={props.open} onClick={props.onToggle}>
        <span className="set-ico" aria-hidden>{g.icon}</span>
        <span className="set-titles"><b>{g.title}</b><small>{g.summary}</small></span>
        <span className="set-chev" aria-hidden>▾</span>
      </button>
      {props.open && <div className="set-body">{props.children}</div>}
    </section>
  );
}

type DockerApp = { installed: boolean; running: boolean; autoStart: boolean };

/** 5.5: Docker Desktop keeps the private sync server running. */
function DockerCard(props: { onGuide: () => void }) {
  const [d, setD] = useState<DockerApp | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    void invoke<DockerApp>("docker_app_status").then(setD).catch(() => {});
  }, []);
  const state = d ? (d.installed ? (d.running ? "Docker Desktop is running on this computer." : "Docker Desktop is installed but not running.") : "Docker Desktop isn't installed on this computer.") : "";
  return (
    <div className="card">
      <h3>Private server (Docker)</h3>
      <p className="muted small">Your own sync server runs in Docker Desktop. If Docker isn't running, sync fails with "502 Bad Gateway". {state}</p>
      {d?.installed && (
        <label className="row toggle">
          <input
            type="checkbox"
            checked={d.autoStart}
            onChange={(e) => void invoke<DockerApp>("docker_app_set_autostart", { enabled: e.target.checked }).then(setD).catch((x) => setErr(errorText(x)))}
          />
          Open Docker Desktop when Omnex opens (this computer)
        </label>
      )}
      {err && <div className="alert alert-error">{err}</div>}
      <div className="row">
        {d?.installed && !d.running && (
          <button className="btn btn-sm btn-primary" onClick={() => void invoke<DockerApp>("docker_app_start").then(setD).catch((x) => setErr(errorText(x)))}>
            Start Docker Desktop
          </button>
        )}
        <button className="btn btn-sm" onClick={props.onGuide}>
          Open the private server guide
        </button>
      </div>
    </div>
  );
}

/** 5.5: every device on your account, its Omnex version, and Update all. */
function DevicesCard(props: { version: string }) {
  const [s, setS] = useState<FleetStatus | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => void invoke<FleetStatus>("fleet_status").then(setS).catch((e) => setMsg(errorText(e)));
  useEffect(load, []);
  const late = s ? behind(s, props.version) : [];
  const plural = late.length === 1 ? "" : "s";
  return (
    <div className="card">
      <h3>Your devices</h3>
      <p className="muted small">Every computer and phone signed in to this account, and the Omnex version it runs.</p>
      <ul className="health-list">
        {(s?.devices ?? []).map((d) => (
          <li key={d.id}>
            <b>{d.name}</b>
            {d.me && <span className="muted small"> (this computer)</span>} · {platformLabel(d.platform)} · {d.version}
            {newer(props.version, d.version) && <span className="warn-text"> · needs update</span>}
            <span className="muted small"> · seen {new Date(d.at).toLocaleString()}</span>
          </li>
        ))}
      </ul>
      {s?.request && (
        <p className="muted small">
          Last update request: {s.request.version} from {s.request.fromName}, {new Date(s.request.at).toLocaleString()}.
        </p>
      )}
      {msg && (
        <p className="small" role="status">
          {msg}
        </p>
      )}
      <div className="row">
        <button
          className="btn btn-sm btn-primary"
          disabled={!late.length}
          onClick={() =>
            void invoke("fleet_request_update", { version: props.version, targets: late.map((d) => d.id) })
              .then(() => {
                setMsg(`Asked ${late.length} device${plural} to update to ${props.version}. Computers install it on their own while Omnex is open; phones show an Update button.`);
                load();
              })
              .catch((e) => setMsg(errorText(e)))
          }
        >
          {late.length ? `Update ${late.length} device${plural} to ${props.version}` : "All devices are up to date"}
        </button>
        <button className="btn btn-sm btn-ghost" onClick={load}>
          Refresh
        </button>
      </div>
    </div>
  );
}

/** 5.5 (Advanced mode): health checks and the recent audit log. */
function DiagnosticsCard() {
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [audit, setAudit] = useState<AuditEvent[] | null>(null);
  const run = () => {
    void api.diagnostics().then(setChecks).catch(() => setChecks([]));
    void api.auditRecent(40).then(setAudit).catch(() => setAudit([]));
  };
  useEffect(run, []);
  return (
    <div className="card">
      <div className="row">
        <h3 className="grow">Diagnostics</h3>
        <button className="btn btn-sm" onClick={run}>
          Run again
        </button>
      </div>
      <ul className="health-list">
        {(checks ?? []).map((c) => (
          <li key={c.name}>
            <span className={c.ok ? "ok-text" : "error-text"}>{c.ok ? "✓" : "✗"}</span> {c.name} <span className="muted small">· {c.detail}</span>
          </li>
        ))}
      </ul>
      <h4>Recent activity (audit log)</h4>
      <div className="dev-raw">
        {(audit ?? []).map((a) => (
          <div key={a.id} className="mono small">
            {new Date(a.createdAt).toLocaleString()} {a.kind} {a.detail}
          </div>
        ))}
      </div>
    </div>
  );
}

/** 5.6: how much workflows may do on their own (synced: automation.autonomy). */
function AutonomyCard() {
  const [v, setV] = useState("limits");
  useEffect(() => {
    void api.settingsAll().then((s) => setV(s["automation.autonomy"] || "limits")).catch(() => {});
  }, []);
  const opts: [string, string, string][] = [
    ["ask", "Ask before each step", "Every workflow step waits in Automation until you approve it."],
    ["limits", "Automatic within limits", "Steps run on their own within your budget, privacy firewall and allowed folders (recommended)."],
    ["full", "Fully automatic", "Steps run on their own; you review the results afterwards. Budget and privacy firewall still apply."],
  ];
  return (
    <div className="card">
      <h3>Workflow autonomy</h3>
      {opts.map(([id, label, hint]) => (
        <label key={id} className="row toggle">
          <input type="radio" name="autonomy" checked={v === id} onChange={() => { setV(id); void api.settingsSet("automation.autonomy", id); }} />
          <span>
            <b>{label}</b> <span className="muted small">{hint}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

/** 5.6: push-to-talk engine (speech.rs). Local whisper.cpp first; cloud is opt-in. */
function PushToTalkCard() {
  const [s, setS] = useState<{ engine: string; localReady: boolean; cloudReady: boolean; localUrl: string } | null>(null);
  const load = () => void invoke<{ engine: string; localReady: boolean; cloudReady: boolean; localUrl: string }>("speech_status").then(setS).catch(() => {});
  useEffect(load, []);
  const setEngine = (e: string) => void api.settingsSet("speech.engine", e).then(load);
  return (
    <div className="card">
      <h3>Push-to-talk</h3>
      <p className="muted small">Hold 🎙 in the chat box, speak, and let go: your words are typed into the message. Omnex never reads anything aloud.</p>
      <label className="row toggle">
        <input type="radio" name="speech" checked={s?.engine !== "cloud"} onChange={() => setEngine("local")} />
        <span>
          <b>Local (private)</b>{" "}
          <span className="muted small">{s ? (s.localReady ? "· speech server running" : "· not running") : ""}</span>
        </span>
      </label>
      <label className="row toggle">
        <input type="radio" name="speech" checked={s?.engine === "cloud"} onChange={() => setEngine("cloud")} />
        <span>
          <b>Cloud (OpenAI)</b> <span className="muted small">{s ? (s.cloudReady ? "· key found" : "· needs an OpenAI key") : ""} · audio leaves this PC</span>
        </span>
      </label>
      <details>
        <summary className="small">Set up local speech (whisper.cpp, free)</summary>
        <ol className="small">
          <li>Download whisper.cpp for Windows from its GitHub releases (whisper-bin-x64.zip) and unzip it.</li>
          <li>Download a model, e.g. ggml-base.en.bin (English, 150 MB) or ggml-small.bin (multilingual), from Hugging Face (ggerganov/whisper.cpp).</li>
          <li>
            In that folder run: <code>whisper-server.exe -m ggml-base.en.bin --port 8081</code>
          </li>
          <li>Omnex then uses {s?.localUrl ?? "http://127.0.0.1:8081/inference"}.</li>
        </ol>
      </details>
    </div>
  );
}

export function SettingsPage(props: {
  version: string;
  updater: UpdaterState;
  onNavigate: (p: Page) => void;
  onReplayIntro: () => void;
}) {
  const { settings, set } = useSettings();
  const [toast, setToast] = useState<string | null>(null);
  const [locationWarning, setLocationWarning] = useState<string | null>(null);
  useEffect(() => {
    center.locationWarning().then(setLocationWarning).catch(() => {});
  }, []);
  const [confirmAll, setConfirmAll] = useState(false);
  // 5.6.11: categories you open or close are remembered on this computer.
  const [open, setOpenState] = useState<GroupId[]>(() => {
    try { const v = JSON.parse(localStorage.getItem("omnex.settingsOpen") || "null"); if (Array.isArray(v)) return v; } catch { /* default */ }
    return ["general"];
  });
  const setOpen = (v: GroupId[]) => { setOpenState(v); localStorage.setItem("omnex.settingsOpen", JSON.stringify(v)); };
  const toggle = (id: GroupId) => setOpen(open.includes(id) ? open.filter((x) => x !== id) : [...open, id]);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const groups = SETTINGS_GROUPS.filter((g) => (g.id === "advanced" ? settings.advancedMode : g.id === "developer" ? settings.advancedMode || settings.devUnlocked : true));
  const matches = (g: SettingsGroupDef) => q.split(/\s+/).every((w) => `${g.title} ${g.summary} ${g.keywords}`.toLowerCase().includes(w));
  const allOpen = groups.every((g) => open.includes(g.id));
  const searchBox = useRef<HTMLInputElement>(null);
  const groupsBox = useRef<HTMLDivElement>(null);
  // Ctrl+F jumps to the settings search.
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") { e.preventDefault(); searchBox.current?.focus(); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  // While searching, hide the cards inside a matching category that don't mention the words (if none do, show them all).
  useEffect(() => {
    const box = groupsBox.current;
    if (!box) return;
    box.querySelectorAll<HTMLElement>(".set-body").forEach((body) => {
      const cards = [...body.querySelectorAll<HTMLElement>(":scope > .card")];
      const hit = (el: HTMLElement) => q.split(/\s+/).every((w) => (el.textContent || "").toLowerCase().includes(w));
      const any = !!q && cards.some(hit);
      cards.forEach((c) => { c.dataset.hide = any && !hit(c) ? "1" : "0"; });
    });
  });
  const taps = useRef({ n: 0, last: 0 });
  const u = props.updater;

  // Tap the version 7 times to unlock developer options (same as NestEgg / Android).
  async function tapVersion() {
    const now = Date.now();
    taps.current.n = now - taps.current.last > 2000 ? 1 : taps.current.n + 1;
    taps.current.last = now;
    if (settings.devUnlocked) {
      if (taps.current.n === 1) setToast("Developer options are already unlocked.");
      return;
    }
    const left = 7 - taps.current.n;
    if (left <= 0) {
      taps.current.n = 0;
      await set("devUnlocked", true);
      await set("devMode", true);
      setToast("Developer mode unlocked.");
    } else if (taps.current.n >= 4) {
      setToast(`${left} more tap${left === 1 ? "" : "s"} to unlock developer mode.`);
    }
  }

  async function deleteAll() {
    try {
      const ids = (await api.conversations()).map((c) => c.id);
      const n = await api.conversationDeleteAll();
      await notifyConversationsChanged({ deletedIds: ids });
      setToast(`Deleted ${n} conversation${n === 1 ? "" : "s"}.`);
    } catch (e) {
      setToast(errorText(e));
    }
    setConfirmAll(false);
  }

  return (
    <div className="page settings-page">
      <div className="set-top">
        <label className="set-search">
          <span aria-hidden>⌕</span>
          <input ref={searchBox} type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search settings" aria-label="Search settings" />
          {query && <button className="icon-btn" onClick={() => setQuery("")} aria-label="Clear search">✕</button>}
        </label>
        <button className="btn btn-sm btn-ghost" onClick={() => setOpen(allOpen ? [] : groups.map((g) => g.id))}>{allOpen ? "Collapse all" : "Expand all"}</button>
      </div>
      {toast && (
        <div className="alert" role="status" onClick={() => setToast(null)}>
          {toast}
        </div>
      )}
      {q && !groups.some((g) => matches(g)) && <p className="muted set-none">No settings match “{query}”.</p>}
      <div className="set-groups" ref={groupsBox}>
        {groups.filter((g) => !q || matches(g)).map((g) => (
          <SettingsGroup key={g.id} group={g} open={!!q || open.includes(g.id)} onToggle={() => toggle(g.id)}>
            {g.id === "general" && (
              <>
      <AboutYouCard />
      <div className="card">
        <h3>Mode</h3>
        <label className="row toggle">
          <input type="checkbox" checked={settings.advancedMode} onChange={(e) => void set("advancedMode", e.target.checked)} />
          Advanced mode: show every page (like Developer), the chat side panel, more detail and diagnostics
        </label>
        <p className="muted small">Off: a simpler, more compact Omnex with the essentials. Applies to this computer only. Shortcut: Ctrl+Shift+A.</p>
      </div>
      <AutonomyCard />
      <PushToTalkCard />
      <DesktopCard />
      <CodeSessionSettings />
      <DriveSettings />
      <OfficeSettings />
              </>
            )}
            {g.id === "appearance" && (
              <>
      <LookSettings />
      <div className="card">
        <h3>Appearance</h3>
        {(["dark", "light"] as const).map((group) => (
          <div key={group}>
            <div className="theme-group-title">{group === "dark" ? "Dark" : "Light"}</div>
            <div className="theme-grid" role="radiogroup" aria-label={group === "dark" ? "Dark themes" : "Light themes"}>
              {THEME_CARDS.filter((t) => LIGHT_THEMES.includes(t.id) === (group === "light")).map((t) => (
                <button
                  key={t.id}
                  role="radio"
                  aria-checked={settings.theme === t.id}
                  className={"theme-card" + (settings.theme === t.id ? " active" : "")}
                  onClick={() => void set("theme", t.id)}
                >
                  <div className="theme-swatch" style={{ background: t.bg }}>
                    {t.dots.map((d) => (
                      <i key={d} style={{ background: d }} />
                    ))}
                  </div>
                  <div className="theme-name">
                    {t.name}
                    <small>{t.note}</small>
                  </div>
                </button>
              ))}
            </div>
          </div>
        ))}
        <label className="row toggle">
          <input
            type="checkbox"
            checked={settings.logoAnimation}
            onChange={(e) => void set("logoAnimation", e.target.checked)}
          />
          Animate the Omnex logo on the new-chat page (a loop of light runs around the ring)
        </label>
        <label className="row toggle">
          <input type="checkbox" checked={settings.reduceMotion} onChange={(e) => void set("reduceMotion", e.target.checked)} />
          Reduce motion: turn off page and panel animations on this computer (also follows the Windows and macOS setting)
        </label>
        <WebImagesToggle />
        <ChatImageToggles />
      </div>
      <DisplayCard />
      <div className="card">
        <h3>Startup intro</h3>
        <label className="row toggle">
          <input type="checkbox" checked={settings.introEnabled} onChange={(e) => void set("introEnabled", e.target.checked)} />
          Show the logo intro when Omnex opens
        </label>
        <label className="row toggle">
          <input
            type="checkbox"
            checked={settings.introSound}
            disabled={!settings.introEnabled}
            onChange={(e) => void set("introSound", e.target.checked)}
          />
          Play the intro sound
        </label>
        <div className="row">
          <label htmlFor="vol">Volume</label>
          <input
            id="vol"
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={settings.introVolume}
            onChange={(e) => void set("introVolume", Number(e.target.value))}
          />
          <button className="btn btn-sm" onClick={() => playIntroSound(settings.introVolume)}>
            ▶ Preview sound
          </button>
          <button className="btn btn-sm" onClick={props.onReplayIntro}>
            Replay intro
          </button>
        </div>
      </div>
              </>
            )}
            {g.id === "account" && (
              <>
      <AccountCard />
      <AccountTools />
      <DockerCard onGuide={() => props.onNavigate("server")} />
      <BackupsCard />
              </>
            )}
            {g.id === "sync" && <LiveSyncSettings />}
            {g.id === "privacy" && <PrivacySpending />}
            {g.id === "devices" && (
              <>
      <MobileCard />
      <DevicesCard version={props.version} />
              </>
            )}
            {g.id === "updates" && (
              <>
      <div className="card">
        <h3>Updates</h3>
        <label className="row toggle">
          <input
            type="checkbox"
            checked={settings.updateAutoCheck}
            onChange={(e) => void set("updateAutoCheck", e.target.checked)}
          />
          Check GitHub for updates automatically (on startup and every hour)
        </label>
        <div className="row">
          <button
            className="btn"
            onClick={() => void u.checkNow()}
            disabled={u.phase === "checking" || u.phase === "downloading" || u.phase === "installing"}
          >
            {u.phase === "checking" ? "Checking…" : "Check for updates"}
          </button>
          {u.phase === "available" && u.update && (
            <button className="btn btn-primary" onClick={u.openDialog}>
              Omnex {u.update.version} available: view and install
            </button>
          )}
          {(u.phase === "downloading" || u.phase === "installing") && (
            <span className="muted">{u.phase === "installing" ? "Installing…" : "Downloading…"}</span>
          )}
        </div>
        {locationWarning && (
          <div className="alert" role="alert">
            {locationWarning}{" "}
            <button className="btn btn-sm btn-primary" onClick={() => void center.moveToApplications().catch((e) => setToast(errorText(e)))}>
              Move to Applications and reopen
            </button>
          </div>
        )}
        {u.message && <p className={u.phase === "error" ? "error-text" : "muted"}>{u.message}</p>}
        <p className="muted small">
          Source: github.com/{UPDATE_REPO}/releases. Each update is signature-checked before it installs.
          {settings.updateSkipVersion && ` Skipped version: ${settings.updateSkipVersion}.`}
          {settings.updateLastCheck > 0 && ` Last checked ${new Date(settings.updateLastCheck).toLocaleString()}.`}
        </p>
        <p className="muted small">
          Need to go back? Every earlier version stays on GitHub. Download the installer for the version you want (Windows: …_x64-setup.exe, Mac: …
          .dmg) and run it; your data is kept.{" "}
          <button className="link-btn" onClick={() => void invoke("open_releases_page").catch(() => {})}>
            Previous versions…
          </button>
        </p>
      </div>
      <ReliabilityCard />
      <div className="card">
        <h3>About</h3>
        <div className="row">
          <button className="version-tap" onClick={() => void tapVersion()} aria-label="Version">
            Omnex version {props.version}
          </button>
          <button className="btn btn-sm" onClick={() => props.onNavigate("whatsnew")}>
            What's new
          </button>
          <button className="btn btn-sm" onClick={() => window.dispatchEvent(new Event("omnex:open-tour"))}>
            ? Feature tutorial
          </button>
        </div>
        {/* 5.8.5: pay what you want (Ko-fi, PayPal, GitHub Sponsors once approved). */}
        <SupportCard />
        <div className="support-row">
          <p className="muted small">Found a bug or have an idea? Tell the person who makes Omnex.</p>
          <button className="btn btn-sm" onClick={() => window.dispatchEvent(new Event("omnex:open-feedback"))}>
            ✉ Report a bug or send feedback
          </button>
        </div>
        {settings.devUnlocked && (
          <label className="row toggle">
            <input type="checkbox" checked={settings.devMode} onChange={(e) => void set("devMode", e.target.checked)} />
            Developer mode
          </label>
        )}
      </div>
              </>
            )}
            {g.id === "data" && (
      <div className="card">
        <h3>Data</h3>
        <div className="row">
          <button className="btn btn-danger" onClick={() => setConfirmAll(true)}>
            Delete all conversations
          </button>
          <button className="btn" onClick={() => void api.openDataDir().catch((e) => setToast(errorText(e)))}>
            Open data folder
          </button>
        </div>
      </div>
            )}
            {g.id === "developer" && <VersionSwitcherCard />}
            {g.id === "advanced" && (
              <>
      <MultiAISettingsCard />
      <DiagnosticsCard />
              </>
            )}
          </SettingsGroup>
        ))}
      </div>

      {confirmAll && (
        <ConfirmDialog
          title="Delete all conversations?"
          body="Every conversation and message will be permanently deleted. This cannot be undone."
          confirmLabel="Delete all"
          danger
          onConfirm={() => void deleteAll()}
          onCancel={() => setConfirmAll(false)}
        />
      )}
    </div>
  );
}

/** 5.9: show web pictures in AI answers (Omnex fetches them, so the window never loads remote content). */
/** 5.9: picture requests in chat go to Omnex's image engines; the free online engine can be turned off. */
function ChatImageToggles() {
  const [auto, setAuto] = useState(true);
  const [free, setFree] = useState(true);
  useEffect(() => void api.settingsAll().then((s) => { setAuto(s["chat.autoImage"] !== "0"); setFree(s["images.freeEngine"] !== "0"); }).catch(() => {}), []);
  return (
    <>
      <label className="row toggle">
        <input type="checkbox" checked={auto} onChange={(e) => { setAuto(e.target.checked); void api.settingsSet("chat.autoImage", e.target.checked ? "1" : "0"); }} />
        Make pictures in chat when I ask for one ("make an image of…"), with any AI
      </label>
      <label className="row toggle">
        <input type="checkbox" checked={free} onChange={(e) => { setFree(e.target.checked); void api.settingsSet("images.freeEngine", e.target.checked ? "1" : "0"); }} />
        Use the free online image engine when no local engine or OpenAI key is set up (the description goes to Pollinations)
      </label>
    </>
  );
}

function WebImagesToggle() {
  const [on, setOn] = useState(true);
  useEffect(() => void api.settingsAll().then((s) => setOn(s["chat.webImages"] !== "0")).catch(() => {}), []);
  return (
    <label className="row toggle">
      <input type="checkbox" checked={on} onChange={(e) => { setOn(e.target.checked); void api.settingsSet("chat.webImages", e.target.checked ? "1" : "0"); }} />
      Show web pictures in AI answers (Omnex loads them for you; the website can see your internet address)
    </label>
  );
}

/** 5.9 (N91): messages the privacy firewall flags go to a local model only. */
function LocalOnlyToggle() {
  const [on, setOn] = useState(false);
  useEffect(() => void api.settingsAll().then((s) => setOn(s["privacy.localOnly"] === "1")).catch(() => {}), []);
  return (
    <label className="row toggle">
      <input type="checkbox" checked={on} onChange={(e) => { setOn(e.target.checked); void api.settingsSet("privacy.localOnly", e.target.checked ? "1" : "0"); }} />
      Send flagged messages to a local model only (no question; asks first when no local model is running)
    </label>
  );
}
