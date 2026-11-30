// One chat surface. The Chat page shows one or two of these side by side;
// each pane has its own conversation, model and stream.

import { Recorder, transcribe } from "../lib/speech";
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
import { ConversationCost, CostPreview } from "./CostWidgets";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { HexMark } from "./HexMark";
import { GlassRing } from "./GlassRing";
import { setPaneInfo } from "../lib/chatShared";
import { useProviders } from "../lib/providers";
import { useGreeting } from "../lib/greeting";
import { PrivacyDialog } from "./PrivacyDialog";
import { multi, MULTI_KEYS, type Persona, type Target } from "../lib/multi";

export const DEFAULT_MODEL = "mock::mock-claude-style";

/** Split view "send to both panes" (44): the sending pane broadcasts its text. */
const PANE_BROADCAST = "omnex:pane-broadcast";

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

const STARTERS: { icon: string; title: string; hint: string; prompt: string; web?: boolean; attach?: boolean }[] = [
  { icon: "✎", title: "Write", hint: "Draft, rewrite or shorten", prompt: "Help me write " },
  { icon: "⌨", title: "Code", hint: "Fix, explain or review", prompt: "Help me with this code:\n" },
  { icon: "🔎", title: "Research", hint: "Cited answers from the web", prompt: "Research ", web: true },
  { icon: "📄", title: "Analyze a file", hint: "PDF, sheet, image or code", prompt: "Summarize the attached file and list the key points.", attach: true },
];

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
  /** Split view: also send this pane's messages to the other pane (44). */
  sendBoth?: boolean;
  onToggleSendBoth?: () => void;
  /** 5.7: project of this chat (header and composer chip). */
  projectName?: string;
  /** 5.7: page-level buttons shown in this pane's header (Ask another AI, New window, Panel). */
  headerExtra?: ReactNode;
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
  // 5.6: research the web for this message and cite the sources.
  const [webOn, setWebOn] = useState(false);
  // 5.6 push-to-talk: hold the mic button, speak, release.
  const recorder = useRef<Recorder | null>(null);
  const [talking, setTalking] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const talkStart = async () => {
    try {
      recorder.current = new Recorder();
      await recorder.current.start();
      setTalking(true);
    } catch {
      setNotice("Omnex couldn't use the microphone. Allow microphone access for Omnex in Windows Settings → Privacy → Microphone.");
    }
  };
  const talkStop = async () => {
    if (!recorder.current || !talking) return;
    setTalking(false);
    setTranscribing(true);
    try {
      const wav = await recorder.current.stop();
      const text = wav ? await transcribe(wav) : "";
      if (text) setInput((s) => (s.trim() ? `${s.trimEnd()} ${text}` : text));
    } catch (e) {
      setNotice(errorText(e));
    }
    recorder.current = null;
    setTranscribing(false);
  };
  // 5.6: Overview's Daily digest puts its prompt in the (left/only) chat box.
  useEffect(() => {
    if (props.label === "Right") return;
    const h = (e: Event) => setInput((e as CustomEvent<string>).detail);
    window.addEventListener("omnex:prefill-composer", h);
    return () => window.removeEventListener("omnex:prefill-composer", h);
  }, [props.label]);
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
  // 4.9 Multi-AI: Auto router, fallback, personas, scoring, prompt improver.
  const [auto, setAuto] = useState(false);
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [personaId, setPersonaId] = useState("");
  const [votes, setVotes] = useState<Record<string, number>>({});
  const [improved, setImproved] = useState<{ text: string; note: string | null; model: string } | null>(null);
  const [improving, setImproving] = useState(false);
  const [fallbackCheck, setFallbackCheck] = useState<string | null>(null);
  const fallbackTried = useRef<string[]>([]);
  const paneId = useRef(Math.random().toString(36).slice(2));
  useEffect(() => {
    multi.personas().then(setPersonas).catch(() => {});
  }, []);
  useEffect(() => {
    setPersonaId("");
    if (conversationId) multi.personaAssigned("conversation", conversationId).then((p) => setPersonaId(p ?? "")).catch(() => {});
  }, [conversationId]);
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
      // Automatic Fallback (52): checked after the stream ends.
      if (e.data.status === "error" && e.data.error) setFallbackCheck(e.data.error);
    }
  }, []);

  // Thumbs up/down for answers (59): each answer's score row has the message id.
  const answerIds = messages.filter((m) => m.role === "assistant" && m.status !== "streaming").map((m) => m.id).join(",");
  useEffect(() => {
    if (!answerIds) return setVotes({});
    multi.votes(answerIds.split(",")).then(setVotes).catch(() => {});
  }, [answerIds]);
  async function vote(id: string, v: number) {
    const next = votes[id] === v ? 0 : v;
    try {
      await multi.vote(id, next);
      setVotes((x) => ({ ...x, [id]: next }));
    } catch {
      setNotice("This answer has no score record (it is older than release 4.9).");
    }
  }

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
  const { statuses } = useProviders();
  const greeting = useGreeting();
  const [pickup, setPickup] = useState<{ source: string; id: string; title: string; sub: string; at: number }[]>([]);
  useEffect(() => {
    if (messages.length > 0 || props.label === "Right") return;
    let live = true;
    const label: Record<string, string> = { "claude-code": "Claude Code", codex: "Codex", claude: "Claude", chatgpt: "ChatGPT" };
    const omnex = [...props.conversations].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3).map((c) => ({ source: "omnex", id: c.id, title: c.title, sub: "Omnex", at: c.updatedAt }));
    setPickup(omnex.slice(0, 3));
    invoke<{ items: { source: string; id: string; title: string; folder: string | null; updatedAt: number }[] }>("handoff_list")
      .then((r) => {
        if (!live) return;
        const ext = (r.items ?? []).filter((i) => i.source === "claude-code" || i.source === "codex").slice(0, 2).map((i) => ({ source: i.source, id: i.id, title: i.title, sub: label[i.source] ?? i.source, at: i.updatedAt }));
        setPickup([...ext, ...omnex].sort((a, b) => b.at - a.at).slice(0, 3));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length === 0, props.conversations.length]);
  const pickUp = (p: { source: string; id: string }) => {
    if (p.source === "omnex") return props.onSelect(p.id);
    invoke<{ text: string }>("handoff_context", { source: p.source, id: p.id })
      .then((r) => setInput(r.text))
      .catch((e) => setError(errorText(e)));
  };
  const agoShort = (ms: number) => {
    const m = Math.max(1, Math.round((Date.now() - ms) / 60000));
    return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : m < 2880 ? "yesterday" : `${Math.round(m / 1440)} d ago`;
  };
  const [limits, setLimits] = useState<Record<string, number>>({});
  useEffect(() => {
    center.usageMeter().then((u) => setLimits(Object.fromEntries((Array.isArray(u) ? u : []).filter((x) => x.limit && x.limit.resetAt > Date.now()).map((x) => [x.providerId, x.limit!.resetAt])))).catch(() => {});
  }, [messages.length]);
  useEffect(() => {
    if (!props.focused && props.label !== "") return;
    const files = messages.flatMap((m) => m.attachments.map((a) => ({ name: a.name, bytes: a.sizeBytes, kind: a.kind })));
    setPaneInfo({
      conversationId: conversationId ?? null, title: conv?.title ?? "New chat", model: model ?? "", providerId: providerId ?? "", webOn, actionsOn,
      ctx: lastPf ? { est: lastPf.estInputTokens, window: lastPf.context.contextTokens, sent: lastPf.context.messagesSent, dropped: lastPf.context.messagesDropped, memories: lastPf.context.memories ?? 0, docChunks: lastPf.context.docChunks ?? 0, summary: !!lastPf.context.summaryUsed, kind: lastPf.kind } : null,
      files: files.slice(-20),
      outputTokens: messages.reduce((t, m) => t + (m.outputTokens ?? 0), 0),
      costUsd: messages.reduce((t, m) => t + (m.costUsd ?? 0), 0),
    });
  }, [props.focused, props.label, conversationId, conv?.title, model, providerId, webOn, actionsOn, lastPf, messages]);
  const busy = sending || streamId !== null;

  async function send(privacy: Privacy = "check", opts?: { text?: string; fromBroadcast?: boolean }) {
    const broadcastText = opts?.text;
    const text = (broadcastText ?? input).trim();
    const atts = broadcastText !== undefined ? [] : pending;
    if ((!text && atts.length === 0) || busy || busyRef.current) return;
    setError(null);
    setNotice(null);
    busyRef.current = true;
    setSending(true);
    fallbackTried.current = [];
    let pId = providerId;
    let mdl = model;
    const notes: string[] = [];
    try {
      const s = await api.settingsAll().catch(() => ({}) as Record<string, string>);
      // Smart AI Router (51): deterministic rules pick the model.
      if (auto) {
        const c = await multi.routerPick(text, conversationId);
        if (c.needsConfirm && !window.confirm(`Local-First: no local model fits. Send to the cloud model ${c.model}?`)) {
          throw new Error("Not sent: Local-First kept this message on this PC.");
        }
        pId = c.providerId;
        mdl = c.model;
        setModelKey(`${pId}::${mdl}`);
        notes.push(`Auto picked ${c.model}: ${c.reason}.`);
      }
      const ids = atts.map((a) => a.id);
      const pf = await api.chatPreflight(conversationId, pId, mdl, text, ids, privacy === "redact" ? "redact" : "check");
      setLastPf(pf);
      if (pf.blocked) throw new Error(pf.blocked);
      if (pf.needsConsent && privacy === "check") {
        setConsent({ pf, regenerate: false });
        busyRef.current = false;
        setSending(false);
        return;
      }
      // Local-First Mode (53): cloud sends need an explicit OK (a router rule counts as one).
      if (s[MULTI_KEYS.localFirst] === "1" && pf.kind === "cloud" && !(auto && notes[0]?.includes("Rule ")) && privacy === "check") {
        if (!window.confirm(`Local-First mode is on. Send this message to the cloud model ${mdl}?`)) {
          throw new Error("Not sent: Local-First kept this message on this PC.");
        }
      }
      if (pf.warnings.length) notes.push(...pf.warnings);
      if (notes.length) setNotice(notes.join(" "));
      let id = conversationId;
      if (!id) {
        const c = props.newConversation ? await props.newConversation(pId, mdl) : await api.conversationCreate(pId, mdl);
        id = c.id;
        props.onSelect(id);
        void notifyConversationsChanged();
      }
      if (webOn) setNotice("Searching the web and reading the top pages…");
      const res = await api.chatSend(id, pId, mdl, text, ids, privacy, onEvent, webOn);
      if (webOn) setNotice(null);
      if (broadcastText === undefined) {
        setInput("");
        setPending([]);
      }
      applyResult(res);
      void notifyConversationsChanged();
      if (props.sendBoth && !opts?.fromBroadcast) {
        window.dispatchEvent(new CustomEvent(PANE_BROADCAST, { detail: { from: paneId.current, text } }));
      }
    } catch (e) {
      setError(errorText(e).replace(/^PRIVACY_CONSENT_REQUIRED: /, ""));
      busyRef.current = false;
      setSending(false);
    }
  }

  // Send to both panes (44): the other pane sends the same text with its own model.
  const sendRef = useRef(send);
  sendRef.current = send;
  const sendBoth = props.sendBoth;
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent<{ from: string; text: string }>).detail;
      if (!sendBoth || d.from === paneId.current) return;
      if (busyRef.current) {
        setNotice("This pane was busy, so the message sent to both panes was skipped here.");
        return;
      }
      void sendRef.current("check", { text: d.text, fromBroadcast: true });
    };
    window.addEventListener(PANE_BROADCAST, h);
    return () => window.removeEventListener(PANE_BROADCAST, h);
  }, [sendBoth]);

  // Automatic Fallback (52): retry once on the next model in the user's list.
  const regenRef = useRef<(p?: Privacy, t?: Target) => Promise<void>>(async () => {});
  useEffect(() => {
    const err = fallbackCheck;
    if (!err) return;
    setFallbackCheck(null);
    if (fallbackTried.current.length >= 1) return;
    multi
      .fallbackNext(providerId, model, conversationId, err, fallbackTried.current)
      .then((t) => {
        if (!t) return;
        fallbackTried.current.push(`${providerId}::${model}`);
        setNotice(`${t.note}.`);
        setModelKey(`${t.providerId}::${t.model}`);
        void regenRef.current("check", { providerId: t.providerId, model: t.model });
      })
      .catch(() => {});
  }, [fallbackCheck]); // eslint-disable-line react-hooks/exhaustive-deps

  async function improvePrompt() {
    if (!input.trim() || improving) return;
    setImproving(true);
    setError(null);
    try {
      const r = await multi.improve(input);
      setImproved({ text: r.text, note: r.note, model: r.model });
    } catch (e) {
      setError(errorText(e));
    }
    setImproving(false);
  }

  async function changePersona(id: string) {
    if (!conversationId) return;
    setPersonaId(id);
    try {
      await multi.personaAssign("conversation", conversationId, id || null);
      setNotice(id ? "Persona set for this chat. It applies from the next message." : "Persona removed from this chat.");
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function regenerate(privacy: Privacy = "check", target?: Target) {
    if (!conversationId || (busy && !target) || busyRef.current) return;
    const pId = target?.providerId ?? providerId;
    const mdl = target?.model ?? model;
    setError(null);
    busyRef.current = true;
    setSending(true);
    try {
      const res = await api.chatRegenerate(conversationId, pId, mdl, privacy, onEvent);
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

  regenRef.current = regenerate;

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
    <section className={"pane" + (props.focused ? " focused" : "") + (messages.length === 0 ? " is-empty" : "")} onMouseDown={props.onFocus} aria-label={props.label}>
      <header className="pane-header">
        <div className="pane-title" title={conv?.title}>
          <span className="pane-label">{props.label}</span>
          {conv?.parentId && <span className="badge" title="Branched conversation">⑂ branch</span>}{" "}
          {conv ? conv.title : "New chat"}
        </div>
        <span className="pane-chips">
          {!conv && <span className="chip static">{auto ? "⚡ Auto picks the best AI with usage left" : "Pick an AI below, or turn on ⚡ Auto"}</span>}
          {conv && props.projectName && <span className="chip static">▤ {props.projectName}</span>}
          {conv && <span className="chip static">✦ {model}</span>}
        </span>
        {conv && personas.length > 0 && (
          <select
            className="select"
            value={personaId}
            onChange={(e) => void changePersona(e.target.value)}
            disabled={busy}
            aria-label="Persona"
            title="Persona: a saved system prompt for this chat (overrides the project's persona)"
          >
            <option value="">Persona: project default</option>
            {personas.map((p) => (
              <option key={p.id} value={p.id}>
                Persona: {p.name}
              </option>
            ))}
          </select>
        )}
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
        <ConversationCost conversationId={conv?.id ?? null} busy={busy} />
        <button className="btn btn-ghost" onClick={() => props.onSelect(null)} disabled={busy} title="New chat">
          + New
        </button>
        {props.headerExtra}
        {props.onClose && (
          <button className="btn btn-ghost" onClick={props.onClose} disabled={busy} aria-label="Close pane" title="Close pane">
            ✕
          </button>
        )}
      </header>

      {showSummary && conversationId && (
        <SummaryPanel conversationId={conversationId} providerId={providerId} model={model} onClose={() => setShowSummary(false)} />
      )}
      {messages.length === 0 && <div className="pe-spacer" aria-hidden />}
      <div className="messages" ref={scroller} aria-live="polite">
        {messages.length === 0 && (
          <div className="empty chat-start">
            <GlassRing size={92} glow className="chat-start-logo" />
            <div className="empty-title chat-hello">{greeting}</div>
            <div className="chat-sub">What should we work on today?</div>
            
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
              {m.status !== "streaming" && (
                <div className="msg-foot">
                  {m.content && (
                    <button className="link-btn" onClick={() => void navigator.clipboard.writeText(m.content).then(() => setNotice("Copied.")).catch(() => {})} title="Copy">
                      ⧉ Copy
                    </button>
                  )}
                  {m.role === "assistant" && last?.id === m.id && !busy && (
                    <button className="link-btn" onClick={() => void regenerate()} title="Ask again">
                      ↻ Retry
                    </button>
                  )}
                  {m.role === "assistant" && (
                    <>
                      <button
                        className={"link-btn" + (votes[m.id] === 1 ? " vote-on" : "")}
                        onClick={() => void vote(m.id, 1)}
                        title="Good answer (feeds the model leaderboard)"
                        aria-label="Thumbs up"
                        aria-pressed={votes[m.id] === 1}
                      >
                        👍
                      </button>
                      <button
                        className={"link-btn" + (votes[m.id] === -1 ? " vote-on" : "")}
                        onClick={() => void vote(m.id, -1)}
                        title="Bad answer (feeds the model leaderboard)"
                        aria-label="Thumbs down"
                        aria-pressed={votes[m.id] === -1}
                      >
                        👎
                      </button>
                    </>
                  )}
                  {props.actions?.onBranch && (
                    <button className="link-btn" onClick={() => props.actions!.onBranch!(m.id)} title="Branch from here">
                      ⑂
                    </button>
                  )}
                  {props.actions?.onRemember && m.content && (
                    <button className="link-btn" onClick={() => props.actions!.onRemember!(m.content)} title="Remember this">
                      ✚ memory
                    </button>
                  )}
                  <span className="grow" />
                  {m.role === "assistant" && (m.outputTokens !== null || m.costUsd !== null) && (
                  <span className="msg-usage" title="Input / output tokens reported by the provider">
                    {formatTokens(m.inputTokens)} in · {formatTokens(m.outputTokens)} out · {formatUsd(m.costUsd)}
                  </span>
                )}
                </div>
              )}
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
      {improved && (
        <div className="alert improve-box" role="status">
          <div className="small muted">
            Improved by {improved.model} (local){improved.note ? ` · ${improved.note}` : ""}
          </div>
          <div className="improve-text">{improved.text}</div>
          <div className="row">
            <button
              className="btn btn-sm btn-primary"
              onClick={() => {
                setInput(improved.text);
                setImproved(null);
              }}
            >
              Use it
            </button>
            <button className="btn btn-sm" onClick={() => setImproved(null)}>
              Keep mine
            </button>
          </div>
        </div>
      )}
      <CostPreview providerId={providerId} model={model} chars={input.length} />
      <div className="composer cp-box">
        <textarea
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            markActive();
          }}
          onKeyDown={onKey}
          placeholder="Ask anything…  (Enter to send, Shift+Enter for a new line)"
          rows={messages.length === 0 ? 3 : 2}
          aria-label="Message"
        />
        <div className="cp-bar">
          <button className="btn btn-ghost cp-plus" onClick={() => void attach()} disabled={busy} title="Attach files" aria-label="Attach files">
          ＋
        </button>
          <TemplatePicker current={input} onInsert={(text) => setInput(input ? input + "\n" + text : text)} />
          <button
          className={"btn btn-ghost" + (webOn ? " btn-active" : "")}
          onClick={() => setWebOn((w) => !w)}
          disabled={busy}
          aria-pressed={webOn}
          title={webOn ? "Web research on: Omnex searches the web, reads the top pages and the AI cites them [1]. The search words leave this PC." : "Research the web for this message (free search, cited sources)"}
          aria-label="Web research"
        >
          🌐{webOn ? " Web" : ""}
        </button>
          <button
          className="btn btn-ghost"
          onClick={() => void improvePrompt()}
          disabled={busy || improving || !input.trim()}
          title="Improve this prompt with a local model (Ollama / LM Studio). Nothing leaves this PC."
          aria-label="Improve prompt"
        >
          {improving ? "…" : "✎"}
        </button>
          {(providerId === "ollama" || providerId === "lmstudio") && <LocalTuningButton />}
          {props.onToggleSendBoth && (
            <button
              className={"btn btn-ghost" + (props.sendBoth ? " btn-active" : "")}
              onClick={props.onToggleSendBoth}
              title="Send to both panes: messages sent here also go to the other pane, using its model"
              aria-pressed={!!props.sendBoth}
            >
              ⇉ Both
            </button>
          )}
          {props.projectName && <span className="chip static cp-project" title="New chats are saved in this project">▤ {props.projectName}</span>}
          <span className="grow" />
          <ModelPicker value={modelKey} onChange={(v) => void changeModel(v)} disabled={busy || auto} />
          <button
            className={"btn btn-ghost cp-auto" + (auto ? " btn-active" : "")}
            onClick={() => setAuto((a) => !a)}
            disabled={busy}
            title="Auto: Omnex picks the model for each message by your router rules (Settings → Multi-AI), context size, Local-First and price. No AI is used to decide."
          >
            ⚡ {auto ? "Auto on" : "Auto"}
          </button>
          <button
          className={"btn btn-ghost" + (talking ? " btn-active" : "")}
          onMouseDown={() => void talkStart()}
          onMouseUp={() => void talkStop()}
          onMouseLeave={() => talking && void talkStop()}
          disabled={busy || transcribing}
          title="Hold to talk: speak, then let go. Your words appear in the message box (local speech-to-text first; set it up in Settings → General)."
          aria-label="Push to talk"
        >
          {transcribing ? "…" : talking ? "● Rec" : "🎙"}
        </button>
          {streamId ? (
          <button className="btn btn-danger" onClick={() => void stop()}>
            ■
          </button>
        ) : (
          <button className="btn btn-primary" onClick={() => void send()} disabled={busy || (!input.trim() && pending.length === 0)}>
            <span className="send-label" aria-label="Send">{sending ? "…" : "↑"}</span>
          </button>
        )}
        </div>
      </div>
      {messages.length === 0 && (
        <div className="chat-after">
          <div className="chat-starters">
            {STARTERS.map((st) => (
              <button
                key={st.title}
                className="chat-starter"
                onClick={() => {
                  if (st.web) setWebOn(true);
                  if (st.attach) void attach();
                  setInput(st.prompt);
                  window.setTimeout(() => document.querySelector<HTMLTextAreaElement>(".pane.focused .cp-box textarea, .cp-box textarea")?.focus(), 30);
                }}
              >
                <span className="row"><span className="chat-starter-icon" aria-hidden>{st.icon}</span><strong>{st.title}</strong></span>
                <span className="muted small">{st.hint}</span>
              </button>
            ))}
          </div>
          <div className="row chat-ais">
            <span className="chat-ais-label grow">YOUR AIS</span>
            {statuses.filter((p) => p.available || limits[p.id]).slice(0, 6).map((p) => {
              const back = limits[p.id];
              return (
                <button key={p.id} className="chip chat-ai-chip" disabled={busy} title={back ? `Out of usage, back in ${Math.max(1, Math.round((back - Date.now()) / 60000))} min` : `Use ${p.label}`} onClick={() => setAuto(false)}>
                  <span className="chat-ai-dot" aria-hidden>{p.label.slice(0, 1)}</span> {p.label.replace(/ \(your subscription\)/i, "")} <span className={back ? "tone-warn" : p.kind === "local" ? "tone-teal" : "tone-ok"}>{back ? "limit" : p.kind === "local" ? "local" : "ready"}</span>
                </button>
              );
            })}
          </div>
          {pickup.length > 0 && (
            <div className="chat-pickup">
              <div className="row"><span className="chat-ais-label grow">PICK UP WHERE YOU LEFT OFF</span><button className="link-btn small" onClick={() => window.dispatchEvent(new Event("omnex:open-handoff"))}>See all →</button></div>
              <div className="chat-pickup-grid">
                {pickup.map((p) => (
                  <button key={`${p.source}:${p.id}`} className="chat-pickup-item" onClick={() => pickUp(p)} title={p.source === "omnex" ? "Open this chat" : "Start a new chat with this session's context"}>
                    <span className={"chat-pickup-icon src-" + p.source} aria-hidden>{p.source === "claude-code" ? "⌨" : p.source === "codex" ? "⌘" : "✦"}</span>
                    <span className="grow chat-pickup-text"><strong>{p.title}</strong><span className="muted small">{p.sub} · {agoShort(p.at)}</span></span>
                    <span className="chat-pickup-go" aria-hidden>↺</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      {messages.length === 0 && <div className="pe-spacer" aria-hidden />}
      {lastPf && messages.length > 0 && (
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
