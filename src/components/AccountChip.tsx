// 5.6.10: quick account switcher next to the model picker (Claude / ChatGPT subscriptions):
// shows which account is in use and how much of its plan is left; one click switches.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText, NAVIGATE } from "../lib/api";
import { clearModelCache, refreshProviders } from "../lib/providers";
import { ACCOUNTS_TAB_EVENT, useAiAccounts, type AiAccount } from "../pages/AccountsPage";
import { tightest } from "./PlanUsage";

const short = (a: AiAccount) => (a.id ? a.label : a.email?.split("@")[0] || "This computer");
const pct = (a: AiAccount) => { const w = tightest(a.usage); return w ? `${Math.round(w.percent)}%` : ""; };

export function AccountChip(props: { provider: "claude-cli" | "codex-cli"; disabled?: boolean }) {
  const [all, reload] = useAiAccounts();
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);
  const mine = (all ?? []).filter((a) => a.providerId === props.provider);
  const active = mine.find((a) => a.active);
  // Only worth showing when there's more than one account, or to offer adding one.
  if (!active) return null;
  const go = (tab: string) => {
    setOpen(false);
    window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "accounts" }));
    window.setTimeout(() => window.dispatchEvent(new CustomEvent(ACCOUNTS_TAB_EVENT, { detail: tab })), 50);
  };
  const tab = props.provider === "claude-cli" ? "claude" : "chatgpt";
  const use = async (a: AiAccount) => {
    setErr(null);
    try {
      await invoke("connection_account_select", { provider: props.provider, id: a.id });
      clearModelCache(); await refreshProviders().catch(() => {}); await reload(true); setOpen(false);
    } catch (e) { setErr(errorText(e)); }
  };
  const w = tightest(active.usage);
  return (
    <div className="acct-chip-wrap" ref={box}>
      <button type="button" className={"acct-chip" + (w && w.percent >= 100 ? " full" : "")} disabled={props.disabled} onClick={() => setOpen((o) => !o)} title={`Account in use: ${active.label}${active.email ? ` (${active.email})` : ""}`} aria-haspopup="menu" aria-expanded={open}>
        <span className="acct-dot" aria-hidden>{short(active).charAt(0).toUpperCase()}</span>
        <span className="acct-name">{short(active)}</span>
        {w && <span className="acct-pct">{pct(active)}</span>}
        <span aria-hidden>▾</span>
      </button>
      {open && (
        <div className="acct-menu" role="menu">
          <div className="acct-menu-head">{props.provider === "claude-cli" ? "Claude" : "ChatGPT"} accounts</div>
          {mine.filter((a) => a.signedIn).map((a) => (
            <button key={a.id ?? "default"} role="menuitemradio" aria-checked={a.active} className={a.active ? "on" : ""} onClick={() => void (a.active ? setOpen(false) : use(a))}>
              <span className="acct-dot" aria-hidden>{short(a).charAt(0).toUpperCase()}</span>
              <span className="grow"><strong>{a.label}</strong><small>{[a.email, pct(a) && `${pct(a)} used`].filter(Boolean).join(" · ")}</small></span>
              {a.active && <span aria-hidden>✓</span>}
            </button>
          ))}
          {err && <p className="small tone-warn">{err}</p>}
          <button role="menuitem" onClick={() => go(tab)}>＋ Add or manage accounts</button>
        </div>
      )}
    </div>
  );
}
