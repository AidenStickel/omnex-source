// One chat surface. The Chat page shows one or two of these side by side;
// each pane has its own conversation, model and stream.

import { Fragment, useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  api,
  automation,
  center,
  ACTIONS_CHANGED,
  type ComputerAction,
  errorText,
  formatTokens,
  formatUsd,
  knowledge,
  type StoredSummary,
  notifyConversationsChanged,
  onConversationsChanged,
  onConversationUpdated,
  type AttachmentInfo,
  type ChatEvent,
  type Conversation,
  type Message,
  type Preflight,
  type Privacy,
  type SendResult,
} from "../lib/api";
import { ModelPicker } from "./ModelPicker";
import { TemplatePicker } from "./TemplatePicker";
import { LocalTuningButton } from "./LocalTuningButton";
import { listen } from "@tauri-apps/api/event";
import { HexMark } from "./HexMark";
import { PrivacyDialog } from "./PrivacyDialog";

export const DEFAULT_MODEL = "mock::mock-claude-style";

function renderInline(text: string): ReactNode[] {
  // Minimal formatting: **bold** only. Everything else is literal text.
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? (
      <strong key={i}>{part.slice(2, -2)}</strong>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

function kb(n: number) {
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

function actionSummary(a: ComputerAction): string {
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
function ActionCards(props: { actions: ComputerAction[]; onDecided: (a: ComputerAction) => void }) {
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
function SummaryPanel(props: { conversationId: string; providerId: string; model: string; onClose: () => void }) {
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
      if (t.startsWith("PRIVACY_CONSENT_REQUIRED") && window.confirm("This conversation contains sensitive data and the selected model is in the cloud. Send it anyway?")) {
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

export function ChatPane(props: {
  conversationId: string | null;
  conversations: Conversation[];
  defaultModel?: string;
  focused: boolean;
  label: string;
  onFocus: () => void;
  onSelect: (id: string | null) => void;
  onClose?: () => void;
  newConversation?: (providerId: string, model: string) => Promise<Conversation>;
  actions?: PaneActions;
  /** Optional controlled model (Bento's "Active model" tile drives pane 0). */
  modelKey?: string;
  onModelKeyChange?: (key: string) => void;
}) {
  const { conversationId } = props;
  const conv = props.conversations.find((c) => c.id === conversationId) ?? null;

  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<AttachmentInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [streamId, setStreamId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [modelKey, setModelKeyState] = useState(props.modelKey ?? props.defaultModel ?? DEFAULT_MODEL);
  const onModelKeyChange = props.onModelKeyChange;
  const setModelKey = useCallback(
    (k: string) => {
      setModelKeyState(k);
      onModelKeyChange?.(k);
    },
    [onModelKeyChange],
  );
  useEffect(() => {
    if (props.modelKey) setModelKeyState(props.modelKey);
  }, [props.modelKey]);
  // Smart Idle Detection (10): tell automation the user is active here.
  const lastActive = useRef(0);
  const markActive = useCallback(() => {
    if (!conversationId || Date.now() - lastActive.current < 10_000) return;
    lastActive.current = Date.now();
    void automation.userActive(conversationId).catch(() => {});
  }, [conversationId]);
  const [consent, setConsent] = useState<{ pf: Preflight; regenerate: boolean } | null>(null);
  const [lastPf, setLastPf] = useState<Preflight | null>(null);
  const [showSummary, setShowSummary] = useState(false);
  const [actions, setActions] = useState<ComputerAction[]>([]);
  const [actionsOn, setActionsOn] = useState(false);
  useEffect(() => setActionsOn(!!conv?.actionsEnabled), [conv?.id, conv?.actionsEnabled]);
  const loadActions = useCallback(() => {
    if (!conversationId) return setActions([]);
    center.actions(conversationId).then(setActions).catch(() => {});
  }, [conversationId]);
  useEffect(() => {
    loadActions();
    const un = listen<{ conversationId: string }>(ACTIONS_CHANGED, (e) => e.payload?.conversationId === conversationId && loadActions());
    return () => {
      void un.then((f) => f());
    };
  }, [conversationId, loadActions]);
  const streamMsgId = useRef<string | null>(null);
  const streamIdRef = useRef<string | null>(null);
  const busyRef = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);

  const reload = useCallback(() => {
    if (!conversationId || busyRef.current) return;
    api.messages(conversationId).then(setMessages).catch((e) => setError(errorText(e)));
  }, [conversationId]);

  // Load history when the conversation changes.
  useEffect(() => {
    // A conversation this pane just created mid-send keeps its notices and meter.
    if (busyRef.current) return;
    setError(null);
    setNotice(null);
    setLastPf(null);
    if (!conversationId) {
      setMessages([]);
      return;
    }
    reload();
  }, [conversationId, reload]);

  // Follow the conversation's saved model.
  useEffect(() => {
    if (conv) setModelKey(`${conv.providerId}::${conv.model}`);
  }, [conv?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Changes from other windows or automation.
  useEffect(() => {
    const un = onConversationUpdated((id) => id === conversationId && reload());
    return () => {
      void un.then((f) => f());
    };
  }, [conversationId, reload]);

  // A conversation deleted here or in another window closes in this pane.
  useEffect(() => {
    const un = onConversationsChanged(({ deletedIds }) => {
      if (conversationId && deletedIds?.includes(conversationId)) {
        if (streamIdRef.current) void api.chatCancel(streamIdRef.current);
        streamIdRef.current = null;
        streamMsgId.current = null;
        busyRef.current = false;
        setStreamId(null);
        setSending(false);
        props.onSelect(null);
      }
    });
    return () => {
      void un.then((f) => f());
    };
  }, [conversationId, props]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [messages]);

  const onEvent = useCallback((e: ChatEvent) => {
    if (e.event === "started") {
      streamMsgId.current = e.data.messageId;
      streamIdRef.current = e.data.streamId;
      setStreamId(e.data.streamId);
    } else if (e.event === "delta") {
      const id = streamMsgId.current;
      setMessages((ms) => ms.map((m) => (m.id === id ? { ...m, content: m.content + e.data.text } : m)));
    } else {
      const id = streamMsgId.current;
      const u = e.data.usage;
      setMessages((ms) =>
        ms.map((m) =>
          m.id === id
            ? {
                ...m,
                status: e.data.status,
                error: e.data.error,
                inputTokens: u?.inputTokens ?? null,
                outputTokens: u?.outputTokens ?? null,
                costUsd: u?.costUsd ?? null,
              }
            : m,
        ),
      );
      streamMsgId.current = null;
      streamIdRef.current = null;
      busyRef.current = false;
      setStreamId(null);
      setSending(false);
      void notifyConversationsChanged();
    }
  }, []);

  // Merge the command result with whatever the stream already added.
  const applyResult = (res: SendResult) => {
    setMessages((ms) => {
      const known = new Set(ms.map((m) => m.id));
      const out = [...ms];
      for (const m of res.before) if (!known.has(m.id)) out.push(m);
      if (!known.has(res.assistantMessage.id)) {
        out.push({ ...res.assistantMessage });
      }
      return out;
    });
  };

  const [providerId, model] = modelKey.split("::");
  const busy = sending || streamId !== null;

  async function send(privacy: Privacy = "check") {
    const text = input.trim();
    if ((!text && pending.length === 0) || busy) return;
    setError(null);
    setNotice(null);
    busyRef.current = true;
    setSending(true);
    try {
      const ids = pending.map((a) => a.id);
      const pf = await api.chatPreflight(conversationId, providerId, model, text, ids, privacy === "redact" ? "redact" : "check");
      setLastPf(pf);
      if (pf.blocked) throw new Error(pf.blocked);
      if (pf.needsConsent && privacy === "check") {
        setConsent({ pf, regenerate: false });
        busyRef.current = false;
        setSending(false);
        return;
      }
      if (pf.warnings.length) setNotice(pf.warnings.join(" "));
      let id = conversationId;
      if (!id) {
        const c = props.newConversation ? await props.newConversation(providerId, model) : await api.conversationCreate(providerId, model);
        id = c.id;
        props.onSelect(id);
        void notifyConversationsChanged();
      }
      const res = await api.chatSend(id, providerId, model, text, ids, privacy, onEvent);
      setInput("");
      setPending([]);
      applyResult(res);
      void notifyConversationsChanged();
    } catch (e) {
      setError(errorText(e).replace(/^PRIVACY_CONSENT_REQUIRED: /, ""));
      busyRef.current = false;
      setSending(false);
    }
  }

  async function regenerate(privacy: Privacy = "check") {
    if (!conversationId || busy) return;
    setError(null);
    busyRef.current = true;
    setSending(true);
    try {
      const res = await api.chatRegenerate(conversationId, providerId, model, privacy, onEvent);
      setMessages((ms) => {
        const lastAssistant = [...ms].reverse().find((m) => m.role === "assistant");
        return ms.filter((m) => m.id !== lastAssistant?.id);
      });
      applyResult(res);
    } catch (e) {
      const msg = errorText(e);
      busyRef.current = false;
      setSending(false);
      if (msg.startsWith("PRIVACY_CONSENT_REQUIRED")) {
        const pf = await api.chatPreflight(conversationId, providerId, model, "", []).catch(() => null);
        if (pf) {
          setConsent({ pf, regenerate: true });
          return;
        }
      }
      setError(msg);
      reload();
    }
  }

  async function stop() {
    if (streamIdRef.current) await api.chatCancel(streamIdRef.current);
  }

  async function attach() {
    try {
      const picked = await api.attachmentsPick();
      setPending((p) => [...p, ...picked]);
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function unattach(a: AttachmentInfo) {
    setPending((p) => p.filter((x) => x.id !== a.id));
    await api.attachmentDiscard(a.id).catch(() => {});
  }

  async function changeModel(key: string) {
    setModelKey(key);
    // The conversation's stored model changes on the next send, which adds a
    // visible "switched model" divider; nothing to persist yet.
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  }

  const last = [...messages].reverse().find((m) => m.role !== "system");
  const ctxPct = lastPf ? Math.min(100, Math.round((lastPf.estInputTokens / Math.max(1, lastPf.context.contextTokens)) * 100)) : null;

  return (
    <section className={"pane" + (props.focused ? " focused" : "")} onMouseDown={props.onFocus} aria-label={props.label}>
      <header className="pane-header">
        <div className="pane-title" title={conv?.title}>
          <span className="pane-label">{props.label}</span>
          {conv?.parentId && <span className="badge" title="Branched conversation">⑂ branch</span>}{" "}
          {conv ? conv.title : "New conversation"}
        </div>
        <ModelPicker value={modelKey} onChange={(v) => void changeModel(v)} disabled={busy} />
        {conv && (
          <button
            className={"btn btn-ghost" + (showSummary ? " btn-active" : "")}
            onClick={() => setShowSummary((s) => !s)}
            disabled={busy}
            title="Conversation summary (used to carry context to other models)"
          >
            ≡ Summary
          </button>
        )}
        {conv && (
          <button
            className={"btn btn-ghost" + (actionsOn ? " btn-active" : "")}
            title="Computer actions: let the AI propose actions on this PC. You approve each one."
            onClick={() => {
              const next = !actionsOn;
              setActionsOn(next);
              void center.actionsSetEnabled(conv.id, next).then(() => notifyConversationsChanged());
            }}
          >
            🖱 {actionsOn ? "Actions on" : "Actions"}
          </button>
        )}
        {conv?.providerId === "claude-cli" && conv.cliSessionId && (
          <button className="btn btn-ghost" title="Open this chat as a Claude Code session in a terminal" onClick={() => void center.openClaudeSession(conv.id).catch((e) => setError(errorText(e)))}>
            ⧉ Claude Code
          </button>
        )}
        <button className="btn btn-ghost" onClick={() => props.onSelect(null)} disabled={busy} title="New chat">
          + New
        </button>
        {props.onClose && (
          <button className="btn btn-ghost" onClick={props.onClose} disabled={busy} aria-label="Close pane" title="Close pane">
            ✕
          </button>
        )}
      </header>

      {showSummary && conversationId && (
        <SummaryPanel conversationId={conversationId} providerId={providerId} model={model} onClose={() => setShowSummary(false)} />
      )}
      <div className="messages" ref={scroller} aria-live="polite">
        {messages.length === 0 && (
          <div className="empty">
            <div className="empty-title">Start a conversation</div>
            <div className="muted">
              Pick any connected model above. Local models never leave this PC; cloud requests pass the privacy firewall
              and budget first. Use 📎 to attach text, code or images.
            </div>
          </div>
        )}
        {messages.map((m) =>
          m.role === "system" ? (
            <div key={m.id} className="divider" role="note">
              <span>⇄ {m.content}</span>
            </div>
          ) : (
            <div key={m.id} className={`msg msg-${m.role}`}>
              {m.role === "assistant" && (
                <span className="msg-avatar" aria-hidden>
                  <HexMark size={18} />
                </span>
              )}
              <div className="msg-meta">
                {m.role === "user" ? "You" : m.model ?? "Assistant"}
                {m.status === "streaming" && <span className="badge badge-live">streaming</span>}
                {m.status === "cancelled" && <span className="badge">stopped</span>}
                {m.status === "error" && <span className="badge badge-error">error</span>}
                {m.role === "assistant" && m.status !== "streaming" && (m.outputTokens !== null || m.costUsd !== null) && (
                  <span className="msg-usage" title="Input / output tokens reported by the provider">
                    {formatTokens(m.inputTokens)} in · {formatTokens(m.outputTokens)} out · {formatUsd(m.costUsd)}
                  </span>
                )}
                <span className="msg-actions">
                  {props.actions?.onBranch && m.status !== "streaming" && (
                    <button className="link-btn" onClick={() => props.actions!.onBranch!(m.id)} title="Branch from here">
                      ⑂
                    </button>
                  )}
                  {props.actions?.onRemember && m.content && m.status !== "streaming" && (
                    <button className="link-btn" onClick={() => props.actions!.onRemember!(m.content)} title="Remember this">
                      ✚ memory
                    </button>
                  )}
                </span>
              </div>
              {m.attachments.length > 0 && (
                <div className="chips">
                  {m.attachments.map((a) => (
                    <span key={a.id} className="chip" title={`${a.mime}, ${kb(a.sizeBytes)}`}>
                      {a.kind === "image" ? "🖼" : "📄"} {a.name}
                    </span>
                  ))}
                </div>
              )}
              <div className="msg-body">
                {renderInline(m.content)}
                {m.status === "streaming" && <span className="caret" />}
              </div>
              {m.error && <div className="msg-error">{m.error}</div>}
            </div>
          ),
        )}
        <ActionCards
          actions={actions}
          onDecided={(a) => {
            loadActions();
            // Hand the result back to the AI so it can continue.
            if (a.state === "done" || a.state === "failed" || a.state === "denied") {
              const text = a.state === "denied" ? `The user denied this action: ${actionSummary(a)}.` : `Action result (${actionSummary(a)}):\n${a.result ?? ""}`;
              setInput(text);
              window.setTimeout(() => document.querySelector<HTMLButtonElement>(".pane.focused .composer .btn-primary, .composer .btn-primary")?.click(), 50);
            }
          }}
        />
        {!busy && last?.role === "assistant" && (
          <button className="btn btn-ghost btn-sm regen" onClick={() => void regenerate()}>
            ↻ Regenerate
          </button>
        )}
      </div>

      {notice && (
        <div className="alert" role="status" onClick={() => setNotice(null)}>
          {notice}
        </div>
      )}
      {error && (
        <div className="alert alert-error" role="alert" onClick={() => setError(null)}>
          {error}
        </div>
      )}

      {pending.length > 0 && (
        <div className="chips composer-chips">
          {pending.map((a) => (
            <span key={a.id} className="chip">
              {a.kind === "image" ? "🖼" : "📄"} {a.name} <span className="muted">{kb(a.sizeBytes)}</span>
              <button className="link-btn" onClick={() => void unattach(a)} aria-label={`Remove ${a.name}`}>
                ✕
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="composer">
        <button className="btn btn-ghost" onClick={() => void attach()} disabled={busy} title="Attach files" aria-label="Attach files">
          📎
        </button>
        <TemplatePicker current={input} onInsert={(text) => setInput(input ? input + "\n" + text : text)} />
        {(providerId === "ollama" || providerId === "lmstudio") && <LocalTuningButton />}
        <textarea
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            markActive();
          }}
          onKeyDown={onKey}
          placeholder="Message Omnex…  (Enter to send, Shift+Enter for a new line)"
          rows={2}
          aria-label="Message"
        />
        {streamId ? (
          <button className="btn btn-danger" onClick={() => void stop()}>
            ■ Stop
          </button>
        ) : (
          <button className="btn btn-primary" onClick={() => void send()} disabled={busy || (!input.trim() && pending.length === 0)}>
            <span className="send-label">{sending ? "…" : "Send"}</span>
          </button>
        )}
      </div>
      {lastPf && (
        <div className="context-meter" title="Context Window Monitor: estimated tokens of the last request vs. the model's window">
          <span className={"meter" + (ctxPct! >= 90 ? " meter-bad" : ctxPct! >= 70 ? " meter-warn" : "")}>
            <span style={{ width: `${ctxPct}%` }} />
          </span>
          <span className="muted small">
            {lastPf.kind === "cloud" ? "☁ cloud" : lastPf.kind === "local" ? "⌂ local" : "⚙ test"} · context ~
            {formatTokens(lastPf.estInputTokens)} / {formatTokens(lastPf.context.contextTokens)} ({ctxPct}%) · sent{" "}
            {lastPf.context.messagesSent} msg
            {lastPf.context.messagesDropped > 0 && `, ${lastPf.context.messagesDropped} dropped`}
            {lastPf.context.summaryUsed && " + summary"}
            {(lastPf.context.memories ?? 0) > 0 && ` · ${lastPf.context.memories} memories`}
            {(lastPf.context.docChunks ?? 0) > 0 && ` · ${lastPf.context.docChunks} doc passages`}
            {lastPf.kind === "cloud" && ` · est. ${lastPf.priceKnown ? formatUsd(lastPf.estCostUsd) : "price unknown"}`}
          </span>
        </div>
      )}

      {consent && (
        <PrivacyDialog
          preflight={consent.pf}
          onCancel={() => setConsent(null)}
          onRedact={() => {
            const r = consent.regenerate;
            setConsent(null);
            void (r ? regenerate("allow") : send("redact"));
          }}
          onAllow={() => {
            const r = consent.regenerate;
            setConsent(null);
            void (r ? regenerate("allow") : send("allow"));
          }}
        />
      )}
    </section>
  );
}
