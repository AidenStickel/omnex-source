// 5.6.10 "new look" for the main menu (owner's mix of the designs in docs/menu-chat-designs):
// colored spaces (#4) with quick space tiles, a workspace switcher (#3) for connected accounts and the
// local offline workspace, and live plan usage (#8) at the bottom.
import { useEffect, useRef, useState } from "react";
import { errorText } from "../lib/api";
import { account, PROFILE_CHANGED, type Profile } from "../lib/account";
import { onAiAccountSwitched, switchAiAccount } from "../lib/accountSwitch";
import { ACCOUNTS_TAB_EVENT, useAiAccounts, type AiAccount } from "../pages/AccountsPage";
import { resetText, tightest, usePlanUsage } from "./PlanUsage";
import { LiveLine, liveFor, useLiveUsage } from "./LiveUsage";
import type { Page } from "./Sidebar";

/** One color per area of the app (colored spaces). */
export const SPACE_COLOR: Partial<Record<Page, string>> = {
  overview: "#a78bfa", chat: "#8b6cf6", messages: "#60a5fa", projects: "#f472b6", documents: "#fb923c",
  automation: "#2dd4bf", usage: "#fbbf24", connections: "#34d399", installs: "#c084fc", studio: "#94a3b8",
  accounts: "#5eead4", settings: "#cbd5e1", whatsnew: "#f9a8d4", developer: "#94a3b8",
};

/** Quick space tiles under the workspace switcher. */
export function SpaceTiles(props: { page: Page; onNavigate: (p: Page) => void }) {
  const spaces: [Page, string, string][] = [["chat", "✦", "AI Chat"], ["projects", "▤", "Projects"], ["automation", "⟳", "Automation"], ["usage", "▥", "Usage & Stats"]];
  return (
    <div className="space-tiles" role="group" aria-label="Quick spaces">
      {spaces.map(([id, icon, label]) => (
        <button key={id} className={"space-tile" + (props.page === id ? " on" : "")} style={{ ["--c" as string]: SPACE_COLOR[id] }} onClick={() => props.onNavigate(id)} title={label} aria-label={label}>
          {icon}
        </button>
      ))}
    </div>
  );
}

const shortName = (a: AiAccount) => (a.id ? a.label : a.email?.split("@")[0] || "This computer");

/** Workspace switcher: who you are, which Claude / ChatGPT account is in use, and the local (offline) workspace. */
export function WorkspaceSwitcher(props: { offline: boolean; onToggleOffline: () => void; onNavigate: (p: Page) => void }) {
  const [open, setOpen] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [all] = useAiAccounts();
  const [err, setErr] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  // 5.6.11: whichever screen switches the account, the workspace card follows it and says so for a moment.
  const [flash, setFlash] = useState<string | null>(null);
  useEffect(() => {
    let t = 0;
    const off = onAiAccountSwitched((d) => {
      if (d.provider !== "claude-cli" && d.provider !== "codex-cli") return;
      setFlash(`Switched to ${d.label ?? "this computer's sign-in"} (${d.provider === "claude-cli" ? "Claude" : "ChatGPT"})`);
      window.clearTimeout(t); t = window.setTimeout(() => setFlash(null), 3000);
    });
    return () => { off(); window.clearTimeout(t); };
  }, []);
  useEffect(() => {
    const load = () => void account.profile().then(setProfile).catch(() => {});
    load();
    window.addEventListener(PROFILE_CHANGED, load);
    return () => window.removeEventListener(PROFILE_CHANGED, load);
  }, []);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("mousedown", close); window.removeEventListener("keydown", esc); };
  }, [open]);

  const name = profile?.name || profile?.email?.split("@")[0] || "";
  const claude = (all ?? []).find((a) => a.providerId === "claude-cli" && a.active);
  const chatgpt = (all ?? []).find((a) => a.providerId === "codex-cli" && a.active);
  const sub = props.offline ? "Local workspace · offline" : [claude && `Claude · ${shortName(claude)}`, chatgpt && `ChatGPT · ${shortName(chatgpt)}`].filter(Boolean).join("  ·  ") || "Connect an account";
  const use = async (a: AiAccount) => {
    setErr(null);
    try {
      await switchAiAccount(a.providerId, a.id, a.label);
      setOpen(false);
    } catch (e) { setErr(errorText(e)); }
  };
  const manage = () => {
    setOpen(false);
    props.onNavigate("accounts");
    window.setTimeout(() => window.dispatchEvent(new CustomEvent(ACCOUNTS_TAB_EVENT, { detail: "claude" })), 50);
  };
  const section = (provider: "claude-cli" | "codex-cli", title: string) => {
    const list = (all ?? []).filter((a) => a.providerId === provider && a.signedIn);
    if (!list.length) return null;
    return (
      <>
        <div className="ws-head">{title}</div>
        {list.map((a) => {
          const w = tightest(a.usage);
          return (
            <button key={`${provider}${a.id ?? "d"}`} role="menuitemradio" aria-checked={a.active && !props.offline} className={a.active && !props.offline ? "on" : ""} onClick={() => void (props.offline ? (props.onToggleOffline(), use(a)) : use(a))}>
              <span className="ws-dot" aria-hidden>{shortName(a).charAt(0).toUpperCase()}</span>
              <span className="grow"><b>{a.label}</b><small>{[a.email, w && `${Math.round(w.percent)}% used`].filter(Boolean).join(" · ")}</small></span>
              {a.active && !props.offline && <span aria-hidden>✓</span>}
            </button>
          );
        })}
      </>
    );
  };

  return (
    <div className="ws-wrap" ref={box}>
      <button className={"ws-card" + (props.offline ? " offline" : "") + (flash ? " flash" : "")} onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} title="Switch account or go to your local (offline) workspace">
        <span className="ws-av" aria-hidden>{profile?.avatar ? <img src={profile.avatar} alt="" /> : (name || "O").charAt(0).toUpperCase()}</span>
        <span className="ws-text">
          <b>{name ? `${name}'s Omnex` : "Omnex"}</b>
          <small className={flash ? "ws-flash" : undefined}>{flash ? `✓ ${flash}` : sub}</small>
        </span>
        <span className="ws-caret" aria-hidden>▾</span>
      </button>
      {open && (
        <div className="ws-menu" role="menu" aria-label="Workspaces and accounts">
          {section("claude-cli", "Claude")}
          {section("codex-cli", "ChatGPT")}
          <div className="ws-sep" />
          <button role="menuitemcheckbox" aria-checked={props.offline} className={"ws-local" + (props.offline ? " on" : "")} onClick={() => { props.onToggleOffline(); setOpen(false); }}>
            <span className="ws-dot local" aria-hidden>⌂</span>
            <span className="grow"><b>Local workspace (offline)</b><small>Only AI on this PC; every cloud request is blocked</small></span>
            {props.offline && <span aria-hidden>✓</span>}
          </button>
          <div className="ws-sep" />
          {err && <p className="small tone-warn ws-err">{err}</p>}
          <button role="menuitem" onClick={manage}><span className="ws-dot add" aria-hidden>＋</span><span className="grow">Add or manage accounts</span></button>
        </div>
      )}
    </div>
  );
}

/** Live plan usage at the bottom of the menu. */
export function MenuUsage(props: { offline: boolean; onNavigate: (p: Page) => void }) {
  const [plans] = usePlanUsage();
  const live = useLiveUsage();
  const rows = plans.map((u) => ({ u, w: tightest(u) })).filter((r) => r.w);
  if (!rows.length) return null;
  return (
    <button className="menu-usage" onClick={() => props.onNavigate("usage")} title="Usage & Stats → Limits & resets">
      {rows.map(({ u, w }) => (
        <span key={u.providerId} className="mu-row">
          <span className="mu-top"><span className="grow">{u.providerId === "claude-cli" ? "Claude" : "ChatGPT"} · {w!.label.replace(" session", "").replace(" (all models)", "")}</span><b className={w!.percent >= 100 ? "tone-bad" : w!.percent >= 80 ? "tone-warn" : ""}>{Math.round(w!.percent)}%</b></span>
          <span className="mu-bar"><i className={w!.percent >= 100 ? "bad" : w!.percent >= 80 ? "warn" : ""} style={{ width: `${Math.max(3, Math.min(100, w!.percent))}%` }} /></span>
          {w!.percent >= 100 && w!.resetsAt && <span className="mu-reset">{resetText(w!.resetsAt)}</span>}
          <LiveLine live={liveFor(live, u.providerId)} />
        </span>
      ))}
      {props.offline && <span className="mu-off">⌂ Local workspace: cloud AI paused</span>}
    </button>
  );
}
