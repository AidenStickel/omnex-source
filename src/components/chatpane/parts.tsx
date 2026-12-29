// Small pieces of the chat pane: message helpers, action cards, summary panel, image viewer, API value.
// Split out of ChatPane.tsx (N200); the code is unchanged.

import { LIGHTBOX, openLightbox } from "../ChatExtras";
import { askYes } from "../../lib/ask";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { center, type ComputerAction, errorText, formatUsd, knowledge, type StoredSummary } from "../../lib/api";
import { invoke } from "@tauri-apps/api/core";

import { SMART_PICK } from "../../lib/smartPickKey";

/** Smart pick (2026-12-28): new chats use the quick or the smart local model, picked per message (lib/smartPick.ts). */
export const DEFAULT_MODEL = SMART_PICK;

/** Split view "send to both panes" (44): the sending pane broadcasts its text. */
export const PANE_BROADCAST = "omnex:pane-broadcast";

export function renderInline(text: string): ReactNode[] {
  // Minimal formatting: **bold** only. Everything else is literal text.
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? (
      <strong key={i}>{part.slice(2, -2)}</strong>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

export function kb(n: number) {
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

/** 5.9: errors that mean "no connection" (not a refusal or a bad request). */
export function isOfflineError(msg: string): boolean {
  return /offline mode is on|error sending request|connection (refused|reset|closed)|could not connect|network is unreachable|dns error|failed to lookup|timed out|no internet|temporary provider error/i.test(msg);
}

export function actionSummary(a: ComputerAction): string {
  const p = a.params as Record<string, string>;
  switch (a.kind) {
    case "open_url":
      return `Open ${p.url}`;
    case "open_app":
      return `Open the app "${p.name}"`;
    case "open_settings":
      return `Open Windows Settings → ${p.page}`;
    case "list_dir":
      return `List folder ${p.path}`;
    case "read_file":
      return `Read file ${p.path}`;
    case "write_file":
      return `Write ${String(p.content ?? "").length} characters to ${p.path}`;
    case "run_command":
      return `Run PowerShell: ${p.command}`;
    default:
      return a.kind;
  }
}

/** Computer actions (N15): every proposed action waits for Approve/Deny. */
export function ActionCards(props: { actions: ComputerAction[]; onDecided: (a: ComputerAction) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (props.actions.length === 0) return null;
  async function decide(a: ComputerAction, approve: boolean) {
    setBusy(a.id);
    setErr(null);
    try {
      props.onDecided(await center.actionDecide(a.id, approve));
    } catch (e) {
      setErr(errorText(e));
    }
    setBusy(null);
  }
  return (
    <div className="action-cards">
      {props.actions.map((a) => (
        <div key={a.id} className={`action-card a-${a.state}`}>
          <div className="row">
            <span className="badge">{a.kind.replace("_", " ")}</span>
            <span className="grow small mono wrap">{actionSummary(a)}</span>
            {a.state === "pending" ? (
              <>
                <button className="btn btn-sm btn-primary" disabled={busy === a.id} onClick={() => void decide(a, true)}>
                  Approve
                </button>
                <button className="btn btn-sm" disabled={busy === a.id} onClick={() => void decide(a, false)}>
                  Deny
                </button>
              </>
            ) : (
              <span className="muted small">{a.state}</span>
            )}
          </div>
          {a.kind === "write_file" && a.state === "pending" && (
            <details>
              <summary className="muted small">Show content</summary>
              <pre className="mono small wrap">{String((a.params as Record<string, string>).content ?? "")}</pre>
            </details>
          )}
          {a.result && (
            <details open={a.state === "failed"}>
              <summary className="muted small">Result</summary>
              <pre className="mono small wrap">{a.result}</pre>
            </details>
          )}
        </div>
      ))}
      {err && <div className="error-text small">{err}</div>}
    </div>
  );
}

/** Automatic Conversation Summaries (64) + Context Transfer (63). */
export function SummaryPanel(props: { conversationId: string; providerId: string; model: string; onClose: () => void }) {
  const [s, setS] = useState<StoredSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    knowledge.summary(props.conversationId).then(setS).catch(() => {});
  }, [props.conversationId]);
  async function run(provider: string, model: string, allow = false) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await knowledge.summarize(props.conversationId, provider, model, allow);
      setS(r);
      if (r.usage?.costUsd) setMsg(`Cost ${formatUsd(r.usage.costUsd)}.`);
    } catch (e) {
      const t = errorText(e);
      if (t.startsWith("PRIVACY_CONSENT_REQUIRED") && (await askYes("This conversation contains sensitive data and the selected model is in the cloud. Send it anyway?"))) {
        setBusy(false);
        return run(provider, model, true);
      }
      setMsg(t.replace(/^PRIVACY_CONSENT_REQUIRED: /, ""));
    }
    setBusy(false);
  }
  return (
    <div className="summary-panel">
      <div className="row">
        <strong className="grow">Summary</strong>
        <button className="btn btn-sm" disabled={busy} onClick={() => void run(props.providerId, props.model)} title={`Uses ${props.model}`}>
          {busy ? "Summarizing…" : `Summarize with ${props.model}`}
        </button>
        <button className="btn btn-sm" disabled={busy} onClick={() => void run("extractive", "")} title="Deterministic, uses no AI and no tokens">
          Quick summary (no AI)
        </button>
        <button className="btn btn-sm btn-ghost" onClick={props.onClose} aria-label="Close summary">
          ✕
        </button>
      </div>
      {s ? (
        <>
          <div className="summary-text">{s.summary}</div>
          <p className="muted small">
            Covers {s.covered} messages · by {s.model}. When older messages no longer fit a model's context, Omnex sends this
            summary instead, so you can switch models without losing the thread.
          </p>
        </>
      ) : (
        <p className="muted small">No summary yet.</p>
      )}
      {msg && <p className="muted small">{msg}</p>}
    </div>
  );
}

export interface PaneActions {
  onBranch?: (messageId: string) => void;
  onRemember?: (text: string) => void;
  onSummarize?: () => void;
}

/** 5.8.4: the AI's reasoning, open while it thinks and folded once the answer starts. */
export function Reasoning({ text, live }: { text: string; live: boolean }) {
  const [open, setOpen] = useState<boolean | null>(null);
  const isOpen = open ?? live;
  const words = text.trim().split(/\s+/).length;
  return (
    <details className={"reasoning" + (live ? " live" : "")} open={isOpen} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>{live ? "Thinking…" : `Thought process (${words} word${words === 1 ? "" : "s"})`}</summary>
      <div className="reasoning-text">{text.trim()}</div>
    </details>
  );
}

/** 5.8.4 (N130): a small preview of an image waiting to be sent. */
export function AttachThumb({ id, big, alt }: { id: string; big?: boolean; alt?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    void invoke<string | null>("attachment_preview", { id }).then(setSrc).catch(() => {});
  }, [id]);
  if (!src) return <>🖼</>;
  // 5.9: pictures you sent show as real thumbnails; click for full size.
  return big ? (
    <button className="chat-image-btn" onClick={() => openLightbox(src, alt)} title={`${alt ?? "Image"} (click to enlarge)`}><img className="sent-thumb" src={src} alt={alt ?? ""} /></button>
  ) : <img className="attach-thumb" src={src} alt="" />;
}

/** 5.9: "make an image" typed into a text chat (pure, for tests). */
export function wantsImage(text: string): boolean {
  return /\b(make|create|generate|draw|paint|design|render)\b[^.?!]{0,40}\b(image|picture|photo|drawing|illustration|logo|icon|wallpaper|art)\b/i.test(text);
}

/** 5.12 (CHAT-10): only a plain picture request goes straight to the image engine: it starts with the verb
 *  and names nothing that sounds like code ("generate an icon component in React" stays with the chat AI).
 *  Anything else that looks like a picture request shows a "Make it as a picture" button instead (pure). */
export function autoRoutesImage(text: string): boolean {
  const t = text.trim();
  return wantsImage(t) && /^(please\s+)?(make|create|generate|draw|paint|design|render)\b/i.test(t) && !/\b(component|react|vue|svelte|code|function|class|css|html|svg|script|app|website|web ?page|ui|button|api|json)\b/i.test(t);
}

/** 5.9: full-size image viewer for chat images (opened by openLightbox). */
export function Lightbox() {
  const [img, setImg] = useState<{ src: string; alt: string } | null>(null);
  useEffect(() => {
    const h = (e: Event) => setImg((e as CustomEvent<{ src: string; alt: string }>).detail);
    window.addEventListener(LIGHTBOX, h);
    const k = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") setImg(null); };
    window.addEventListener("keydown", k);
    return () => { window.removeEventListener(LIGHTBOX, h); window.removeEventListener("keydown", k); };
  }, []);
  if (!img) return null;
  return (
    <div className="lightbox" role="dialog" aria-label={img.alt || "Image"} onClick={() => setImg(null)}>
      <img src={img.src} alt={img.alt} onClick={(e) => e.stopPropagation()} />
      <div className="lightbox-bar" onClick={(e) => e.stopPropagation()}>
        <span className="grow small">{img.alt}</span>
        <a className="btn btn-sm" href={img.src} download={(img.alt || "image").replace(/[^a-z0-9-_ ]/gi, "").slice(0, 40) + ".png"}>Save</a>
        <button className="btn btn-sm" onClick={() => setImg(null)}>Close</button>
      </div>
    </div>
  );
}

// 5.7 (N73): subscription answers cost nothing extra, so show what they would cost at API list prices.
export const PRICE_CACHE = new Map<string, Promise<[number, number] | null>>();
export function ApiValue(props: { provider: string; model: string; input: number | null; output: number | null }) {
  const [p, setP] = useState<[number, number] | null>(null);
  const sub = props.provider === "claude-cli" || props.provider === "codex-cli";
  useEffect(() => {
    if (!sub || !props.model) return;
    const key = props.provider + "|" + props.model;
    if (!PRICE_CACHE.has(key)) PRICE_CACHE.set(key, invoke<[number, number] | null>("model_list_price", { ai: props.provider, model: props.model }).catch(() => null));
    void PRICE_CACHE.get(key)!.then(setP);
  }, [sub, props.provider, props.model]);
  if (!sub || !p) return null;
  const usd = ((props.input ?? 0) * p[0] + (props.output ?? 0) * p[1]) / 1_000_000;
  return <span title="What this answer would cost at API list prices; your subscription covers it."> · ≈{formatUsd(usd)} API value</span>;
}
