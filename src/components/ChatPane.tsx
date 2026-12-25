// One chat surface. The Chat page shows one or two of these side by side;
// each pane has its own conversation, model and stream.

import { TaskCard } from "../pages/BrowserPage";
import { chromeCall, onBrowserChanged, type BrowserTask } from "../lib/chrome";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { VoiceMode } from "./VoiceMode";
import { VOICE_CHAT, type VoiceChatOp } from "../lib/voice/events";
import { isUpdateVoiceCommands, VOICE_UPDATE_COMMANDS } from "../lib/voice/learned";
import { ArtifactPanel, CanvasPanel, ChatMarkdown, LIGHTBOX, MemorySuggest, StylePicker, ThinkingPicker, VersionNav, findArtifacts, openLightbox, splitFollowups } from "./ChatExtras";
import type { MessageVersion } from "../lib/api";
import { askYes } from "../lib/ask";
import { ReadAloud } from "../pages/VoiceStudioPage";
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
import { firstLocalModel } from "../lib/providers";
import { RunPanel } from "./RunPanel";
import { LibraryPassages } from "./LibraryPassages";
import { keepPassages, loadPassages, savePassages, type LibraryPassage } from "../lib/library";
import { openChatGpt } from "../pages/ChatGptPage";
import { ShareDialog } from "./Share";
import { exportChat, parseSlash, SLASH, SlashMenu, TextToolsMenu, textTool, TranslateButton } from "./ChatTools";
import { scannedPdfPictures } from "../lib/pdfPages";
import { runBlock, setRunnerOn } from "../lib/codeRunner";
import { AccountChip } from "./AccountChip";
import { TemplatePicker } from "./TemplatePicker";
import { LocalTuningButton } from "./LocalTuningButton";
import { ConversationCost, CostPreview } from "./CostWidgets";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { HexMark } from "./HexMark";
import { GlassRing } from "./GlassRing";
import { setPaneInfo } from "../lib/chatShared";
import { useGreeting } from "../lib/greeting";
import { PrivacyDialog } from "./PrivacyDialog";
import { ConfirmDialog } from "./ConfirmDialog";
import { multi, MULTI_KEYS, type Persona, type Target } from "../lib/multi";
import { setActiveProject } from "./Rotation";
import { OriginTag, SyncedChatBar, syncSource } from "./LiveSync";
import { aiName } from "../lib/aiColors";
import { SaveAsTest } from "./SaveAsTest";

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

/** 5.9: errors that mean "no connection" (not a refusal or a bad request). */
export function isOfflineError(msg: string): boolean {
  return /offline mode is on|error sending request|connection (refused|reset|closed)|could not connect|network is unreachable|dns error|failed to lookup|timed out|no internet|temporary provider error/i.test(msg);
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
function Reasoning({ text, live }: { text: string; live: boolean }) {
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
function AttachThumb({ id, big, alt }: { id: string; big?: boolean; alt?: string }) {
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
function Lightbox() {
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
  // 5.11: a chat synced from claude.ai / ChatGPT (or Claude Code / Codex): each message shows where it was written.
  const synced = !!syncSource(conv);
  useEffect(() => {
    // 5.12 (CHAT-40): a new chat starts with Code & files off (it no longer inherits the last chat's).
    if (!conversationId) return void (busyRef.current || setRunnerOnState(false));
    api.settingsAll().then((s) => setRunnerOnState(s[`runner.on.${conversationId}`] === "1")).catch(() => {});
  }, [conversationId]);
  const toggleRunner = () => {
    const next = !runnerOn;
    setRunnerOnState(next);
    if (conversationId) void setRunnerOn(conversationId, next).catch(() => {});
  };
  // 5.9 (N90): project rules for account rotation follow the open chat.
  useEffect(() => setActiveProject(conv?.projectId ?? null), [conv?.projectId]);

  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<AttachmentInfo[]>([]);
  // 5.9: a scanned PDF (no text) gets pictures of its first pages, so the AI can still read it.
  const pdfChecked = useRef(new Set<string>());
  useEffect(() => {
    for (const a of pending) {
      if (a.mime !== "application/pdf" || pdfChecked.current.has(a.id)) continue;
      pdfChecked.current.add(a.id);
      void scannedPdfPictures(a)
        .then((pics) => { if (pics.length) { setPending((p) => [...p, ...pics]); setNotice(`${a.name} is a scanned PDF, so pictures of its first ${pics.length} page(s) were added.`); } })
        .catch(() => {});
    }
  }, [pending]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // 5.11 (N166): "Do it in the browser" hands the message to a browser task; its live card shows above the composer.
  const [browserTask, setBrowserTask] = useState<BrowserTask | null>(null);
  useEffect(() => {
    if (!browserTask) return;
    const un = onBrowserChanged((what, data) => { if (what === "task" && (data as BrowserTask)?.id === browserTask.id) setBrowserTask(data as BrowserTask); });
    return () => { void un.then((f) => f()); };
  }, [browserTask?.id]);
  const runInBrowser = () => {
    const goal = input.trim();
    if (!goal) return;
    void chromeCall<BrowserTask>({ type: "taskStart", goal, source: "chat" }).then((t) => { setBrowserTask(t); setInput(""); }).catch((e) => setNotice(errorText(e)));
  };
  const [streamId, setStreamId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // 5.6: research the web for this message and cite the sources.
  const [webOn, setWebOn] = useState(false);
  // 5.8 (N59): deep research (several searches, a cited report).
  const [deepOn, setDeepOn] = useState(false);
  // 5.14 (N187): search the offline library on this PC first and give the AI the top 3 passages. Stays on.
  const [libraryOn, setLibraryOn] = useState(() => localStorage.getItem("omnex.chat.library") === "1");
  const [libPassages, setLibPassages] = useState<Record<string, LibraryPassage[]>>(loadPassages);
  // 5.8 (N61): the next message makes an image instead of a text answer.
  const [imageOn, setImageOn] = useState(false);
  // 5.9: Code & files (the sealed code runner) for this chat; saved per chat.
  const [runnerOn, setRunnerOnState] = useState(false);
  const [memOpen, setMemOpen] = useState(false);
  // 5.8: answer versions, editing your messages, Artifacts, Canvas, temporary chats, thinking level.
  const [versions, setVersions] = useState<MessageVersion[]>([]);
  const [verView, setVerView] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [artifactKey, setArtifactKey] = useState<string | null>(null);
  const [canvas, setCanvas] = useState<{ text: string; lang: string } | null>(null);
  const [tempNext, setTempNext] = useState(false);
  const [thinking, setThinking] = useState("");
  const [voiceOn, setVoiceOn] = useState(false);
  // 5.8 (N64): drop files on the focused chat, or paste a screenshot into the message box.
  const [dropping, setDropping] = useState(false);
  const focusedRef = useRef(props.focused);
  focusedRef.current = props.focused;
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    let un: (() => void) | null = null;
    getCurrentWebview()
      .onDragDropEvent((e) => {
        // 5.12 (UI-05): AI Chat stays mounted on every page; a file dropped on Notes or Documents must not
        // also land in the hidden chat's composer.
        const el = sectionRef.current;
        if (!focusedRef.current || !el || el.offsetParent === null || el.closest("[hidden]")) return;
        const p = e.payload;
        if (p.type === "over" || p.type === "enter") setDropping(true);
        else if (p.type === "leave") setDropping(false);
        else if (p.type === "drop") {
          setDropping(false);
          if (p.paths.length) invoke<AttachmentInfo[]>("attachments_from_paths", { paths: p.paths }).then((a) => setPending((x) => [...x, ...a])).catch((err) => setError(errorText(err)));
        }
      })
      .then((f) => { un = f; })
      .catch(() => {});
    return () => un?.();
  }, []);
  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const file = [...e.clipboardData.files].find((x) => x.type.startsWith("image/"));
    if (!file) return;
    e.preventDefault();
    const r = new FileReader();
    r.onload = () => {
      const b64 = String(r.result).split(",")[1] ?? "";
      const ext = file.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
      invoke<AttachmentInfo>("attachment_from_bytes", { name: file.name && file.name !== "image.png" ? file.name : `screenshot-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.${ext}`, base64: b64 })
        .then((a) => setPending((x) => [...x, a]))
        .catch((err) => setError(errorText(err)));
    };
    r.readAsDataURL(file);
  };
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
    // 5.9 (N93): the detail may also carry the AI to continue on ({ text, modelKey }).
    const h = (e: Event) => {
      const d = (e as CustomEvent<string | { text: string; modelKey?: string }>).detail;
      if (typeof d === "string") return setInput(d);
      setInput(d.text);
      if (d.modelKey) setModelKey(d.modelKey);
    };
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
  const [consent, setConsent] = useState<{ pf: Preflight; regenerate: boolean; target?: Target } | null>(null);
  // 5.12 (CHAT-01): an edit that would also remove later messages waits for this confirmation.
  const [editConfirm, setEditConfirm] = useState<{ id: string; text: string; removed: number } | null>(null);
  const [lastPf, setLastPf] = useState<Preflight | null>(null);
  const [showSummary, setShowSummary] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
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
  // 5.12 (CHAT-03): the live view belongs to one conversation. Opening another chat mid-answer detaches it
  // (the answer keeps streaming into its own chat in the background); events of a detached send are ignored.
  const genRef = useRef(0);
  const ownSelect = useRef<string | null>(null);
  const selectOwn = (id: string) => {
    ownSelect.current = id;
    props.onSelect(id);
  };
  // 5.12 (CHAT-21): research (web or deep) runs before the stream starts; this id stops it.
  const researchIdRef = useRef<string | null>(null);
  const [researching, setResearching] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  const pendingReload = useRef(false);
  const reload = useCallback(() => {
    if (!conversationId || busyRef.current) return;
    api.messages(conversationId).then(setMessages).catch((e) => setError(errorText(e)));
    api.messageVersions(conversationId).then(setVersions).catch(() => {});
  }, [conversationId]);

  // Load history when the conversation changes.
  useEffect(() => {
    const own = conversationId !== null && conversationId === ownSelect.current;
    ownSelect.current = null;
    // A conversation this pane just created mid-send keeps its notices and meter.
    if (busyRef.current && own) return;
    if (busyRef.current) {
      // 5.12 (CHAT-03): another chat was opened mid-answer; stop showing this one's stream here.
      genRef.current += 1;
      streamMsgId.current = null;
      streamIdRef.current = null;
      researchIdRef.current = null;
      busyRef.current = false;
      pendingReload.current = false;
      setStreamId(null);
      setSending(false);
      setResearching(false);
    }
    const dropped = own ? 0 : queued.length + offlineQ.length;
    if (!own) {
      // Queued and waiting messages were typed for the chat you left; they never go to this one.
      setQueued([]);
      setOfflineQ([]);
      // 5.12 (CHAT-09): research and image modes don't carry over to another chat.
      setWebOn(false);
      setDeepOn(false);
      setImageOn(false);
    }
    setError(null);
    setNotice(null);
    setLastPf(null);
    setVerView({});
    setEditing(null);
    setArtifactKey(null);
    if (dropped > 0) setNotice(`${dropped} queued message${dropped === 1 ? " was" : "s were"} cleared: they were typed for the chat you left.`);
    if (!conversationId) {
      setMessages([]);
      setVersions([]);
      return;
    }
    reload();
  }, [conversationId, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  // 5.8: versions change when an answer finishes (Retry keeps the old one).
  useEffect(() => {
    if (!streamId && !sending && conversationId) api.messageVersions(conversationId).then(setVersions).catch(() => {});
  }, [streamId, sending, conversationId, messages.length]);
  // 5.8: the chat's thinking level; temporary chats are removed once you move on.
  useEffect(() => setThinking(conv?.thinking ?? ""), [conv?.id, conv?.thinking]);
  useEffect(() => {
    if (props.conversations.some((c) => c.temporary && c.id !== conversationId)) {
      void api.temporaryPurge(conversationId ?? null).then((n) => { if (n > 0) void notifyConversationsChanged(); }).catch(() => {});
    }
    if (conversationId) setTempNext(false);
  }, [conversationId]); // eslint-disable-line react-hooks/exhaustive-deps
  const artifacts = findArtifacts(messages);

  // Follow the conversation's saved model.
  useEffect(() => {
    if (conv) setModelKey(`${conv.providerId}::${conv.model}`);
  }, [conv?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Changes from other windows, automation or live sync (5.11). While an answer streams here, the
  // reload waits until it finishes, so the streaming text isn't replaced mid-answer.
  useEffect(() => {
    const un = onConversationUpdated((id) => {
      if (id !== conversationId) return;
      if (busyRef.current) pendingReload.current = true;
      else reload();
    });
    return () => {
      void un.then((f) => f());
    };
  }, [conversationId, reload]);
  useEffect(() => {
    if (!streamId && !sending && pendingReload.current) {
      pendingReload.current = false;
      reload();
    }
  }, [streamId, sending, reload]);

  // A conversation deleted here or in another window closes in this pane.
  useEffect(() => {
    const un = onConversationsChanged(({ deletedIds }) => {
      if (conversationId && deletedIds?.includes(conversationId)) {
        if (streamIdRef.current) void api.chatCancel(streamIdRef.current);
        if (researchIdRef.current) void api.chatCancel(researchIdRef.current);
        genRef.current += 1;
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
    } else if (e.event === "reasoning") {
      // 5.8.4: visible reasoning, shown folded above the answer.
      const id = streamMsgId.current;
      setMessages((ms) => ms.map((m) => (m.id === id ? { ...m, reasoning: (m.reasoning ?? "") + e.data.text } : m)));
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
  // 5.9: the offline queue (messages waiting for a connection), retried every 30 s and when you go online.
  const [offlineQ, setOfflineQ] = useState<string[]>([]);
  useEffect(() => {
    if (!offlineQ.length) return;
    const retry = () => {
      if (busyRef.current || !navigator.onLine) return;
      const [next, ...rest] = offlineQ;
      setOfflineQ(rest);
      void sendRef.current("check", { text: next });
    };
    const t = window.setInterval(retry, 30_000);
    window.addEventListener("online", retry);
    return () => { window.clearInterval(t); window.removeEventListener("online", retry); };
  }, [offlineQ]);
  // 5.8.4 (N130): messages typed while the AI answers; each sends when the previous answer finishes.
  const [queued, setQueued] = useState<string[]>([]);
  useEffect(() => {
    if (busy || queued.length === 0 || error) return;
    const t = window.setTimeout(() => {
      if (busyRef.current) return;
      const [next, ...rest] = queued;
      setQueued(rest);
      void sendRef.current("check", { text: next });
    }, 400);
    return () => window.clearTimeout(t);
  }, [busy, queued, error]);

  /** 5.9: slash commands typed in the message box. Returns true when the input was a command. */
  async function runSlash(raw: string): Promise<boolean> {
    const p = parseSlash(raw);
    if (!p || !SLASH.some((s) => s.cmd === p.cmd)) return false;
    const rest = p.rest;
    const rewrite = (op: string, text: string, lang?: string) => {
      if (!text) { setNotice(`Type the text after ${p.cmd}.`); return; }
      setNotice("Working on it…");
      void textTool(op, text, providerId, model, lang, conversationId).then((t) => { setInput(t); setNotice(null); }).catch((e) => setNotice(errorText(e)));
    };
    switch (p.cmd) {
      case "/web": setWebOn(true); setDeepOn(false); setInput(rest); break;
      case "/deep": setDeepOn(true); setInput(rest); break;
      case "/image": setImageOn(true); setInput(rest); break;
      case "/code": if (!runnerOn) toggleRunner(); setInput(rest); break;
      case "/new": setInput(""); props.onSelect(null); break;
      case "/share": setInput(""); if (conv) setSharing(true); else setNotice("Send a message first; then the chat can be shared."); break;
      case "/summary": setInput(""); if (conv) setShowSummary(true); break;
      case "/export": {
        setInput("");
        const kind = rest.toLowerCase().startsWith("p") ? "pdf" : "md";
        void exportChat(conv?.title ?? "Chat", messages, kind).then((path) => path && setNotice(`Saved to ${path}`)).catch((e) => setNotice(errorText(e)));
        break;
      }
      case "/translate": {
        const i = rest.indexOf(":");
        if (i < 1) { setNotice("Use /translate Language: text"); break; }
        rewrite("translate", rest.slice(i + 1).trim(), rest.slice(0, i).trim());
        break;
      }
      default: rewrite(p.cmd.slice(1), rest);
    }
    return true;
  }

  async function send(privacy: Privacy = "check", opts?: { text?: string; fromBroadcast?: boolean; local?: { providerId: string; model: string }; attachments?: AttachmentInfo[]; image?: boolean }) {
    const broadcastText = opts?.text;
    const text = (broadcastText ?? input).trim();
    if (broadcastText === undefined && !opts?.attachments && text.startsWith("/") && (await runSlash(text))) return;
    // "update voice commands" typed in a chat opens the voice command review instead of asking the AI.
    if (broadcastText === undefined && !opts?.attachments && isUpdateVoiceCommands(text)) {
      setInput("");
      window.dispatchEvent(new CustomEvent(VOICE_UPDATE_COMMANDS));
      return;
    }
    const atts = opts?.attachments ?? (broadcastText !== undefined ? [] : pending);
    if ((!text && atts.length === 0) || busy || busyRef.current) return;
    setError(null);
    setNotice(null);
    busyRef.current = true;
    setSending(true);
    const gen = ++genRef.current;
    const live = () => gen === genRef.current;
    fallbackTried.current = [];
    let pId = opts?.local?.providerId ?? providerId;
    let mdl = opts?.local?.model ?? model;
    const notes: string[] = [];
    if (opts?.local) {
      setModelKey(`${pId}::${mdl}`);
      notes.push(`Sent to ${mdl} on this PC: the privacy firewall flagged this message.`);
    }
    try {
      // 5.9: "make an image of …" makes the picture with Omnex's image engines, whatever AI the chat uses
      // (chat AIs reached through Claude Code / Codex can't paint). Settings → Appearance can turn this off.
      const imageTurn = imageOn || !!opts?.image;
      const autoImage = !imageTurn && text && !atts.length && autoRoutesImage(text) && (await api.settingsAll().catch(() => ({}) as Record<string, string>))["chat.autoImage"] !== "0";
      if ((imageTurn || autoImage) && text) {
        let cid = conversationId;
        if (!cid) {
          const c = props.newConversation ? await props.newConversation(pId, mdl) : await api.conversationCreate(pId, mdl);
          cid = c.id;
          selectOwn(cid);
        }
        setNotice(autoImage ? "Making the picture with Omnex's image engine…" : "Making the image…");
        await invoke("chat_image", { conversationId: cid, prompt: text });
        // 5.12 (CHAT-09): Image is for one message; the next one is a normal answer again.
        setImageOn(false);
        if (!live()) return;
        setNotice(null);
        if (broadcastText === undefined) setInput("");
        setMessages(await api.messages(cid));
        void notifyConversationsChanged();
        busyRef.current = false;
        setSending(false);
        return;
      }
      const s = await api.settingsAll().catch(() => ({}) as Record<string, string>);
      // Smart AI Router (51): deterministic rules pick the model.
      if (auto && !opts?.local) {
        const c = await multi.routerPick(text, conversationId);
        if (c.needsConfirm && !(await askYes(`Local-First: no local model fits. Send to the cloud model ${c.model}?`))) {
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
        // 5.9 (N91): "flagged messages go to a local model only" sends it to a local model without asking.
        if (s["privacy.localOnly"] === "1") {
          const local = await firstLocalModel();
          if (local) {
            busyRef.current = false;
            setSending(false);
            return send("check", { ...opts, local });
          }
          notes.push("No local model is running, so Omnex is asking first.");
        }
        setConsent({ pf, regenerate: false });
        busyRef.current = false;
        setSending(false);
        return;
      }
      // Local-First Mode (53): cloud sends need an explicit OK (a router rule counts as one).
      if (s[MULTI_KEYS.localFirst] === "1" && pf.kind === "cloud" && !(auto && notes[0]?.includes("Rule ")) && privacy === "check") {
        if (!(await askYes(`Local-First mode is on. Send this message to the cloud model ${mdl}?`))) {
          throw new Error("Not sent: Local-First kept this message on this PC.");
        }
      }
      if (pf.warnings.length) notes.push(...pf.warnings);
      if (notes.length) setNotice(notes.join(" "));
      let id = conversationId;
      if (!id) {
        const c = tempNext ? await api.conversationCreate(pId, mdl, true) : props.newConversation ? await props.newConversation(pId, mdl) : await api.conversationCreate(pId, mdl);
        id = c.id;
        if (thinking) await api.conversationOptions(id, { thinking }).catch(() => {});
        if (runnerOn) await setRunnerOn(id, true).catch(() => {});
        selectOwn(id);
        void notifyConversationsChanged();
      }
      if (deepOn) setNotice("Deep research: planning searches, then reading the sources (this takes a minute)…");
      else if (webOn) setNotice("Searching the web and reading the top pages…");
      const research = webOn || deepOn;
      if (research) researched.current.add(id);
      const rid = research ? Math.random().toString(36).slice(2) + Date.now().toString(36) : null;
      researchIdRef.current = rid;
      setResearching(research);
      let res: SendResult;
      try {
        res = await api.chatSend(id, pId, mdl, text, ids, privacy, (e) => { if (live()) onEvent(e); }, research, deepOn, rid, libraryOn);
      } finally {
        if (researchIdRef.current === rid) researchIdRef.current = null;
        if (live()) setResearching(false);
      }
      // 5.12 (CHAT-09): deep research is for one message (it is slow and searches a lot).
      if (deepOn) setDeepOn(false);
      if (!live()) return;
      if (research) setNotice(null);
      const found = res.library ?? [];
      if (found.length) {
        setLibPassages((x) => {
          const next = keepPassages(x, res.assistantMessage.id, found);
          savePassages(next);
          return next;
        });
      } else if (libraryOn) setNotice("Nothing in your library matched, so the AI answered on its own.");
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
      const msg = errorText(e);
      if (!live()) return;
      busyRef.current = false;
      setSending(false);
      if (msg.startsWith("STOPPED")) {
        setNotice("Stopped. Nothing was sent to the AI.");
        return;
      }
      // 5.9: offline queue. A message that couldn't go out for lack of a connection waits and sends itself.
      if (isOfflineError(msg) && text && !atts.length && !opts?.fromBroadcast) {
        setOfflineQ((q) => (q.includes(text) ? q : [...q, text]));
        if (broadcastText === undefined) setInput("");
        setNotice("No connection right now: your message waits and sends by itself when Omnex is back online.");
        return;
      }
      setError(msg.replace(/^PRIVACY_CONSENT_REQUIRED: /, ""));
    }
  }

  // Send to both panes (44): the other pane sends the same text with its own model.
  const sendRef = useRef(send);
  sendRef.current = send;
  // 5.9: quick entry over any app sends its question (and screenshots) through the left/only pane.
  useEffect(() => {
    if (props.label === "Right") return;
    const h = (e: Event) => {
      const d = (e as CustomEvent<{ text: string; attachments: AttachmentInfo[] }>).detail;
      void sendRef.current("check", { text: d.text || "What's in this screenshot?", attachments: d.attachments });
    };
    window.addEventListener("omnex:quick-send", h);
    return () => window.removeEventListener("omnex:quick-send", h);
  }, [props.label]);
  // Voice control (lib/voice/registry.ts): send, stop, switch the model and read the last answer, left/only pane.
  const voiceRef = useRef({ stop, regenerate, messages, busy: () => busyRef.current, conv: { id: conversationId ?? null, title: conv?.title ?? "" } });
  voiceRef.current = { stop, regenerate, messages, busy: () => busyRef.current, conv: { id: conversationId ?? null, title: conv?.title ?? "" } };
  useEffect(() => {
    if (props.label === "Right") return;
    const last = () => [...voiceRef.current.messages].reverse().find((m) => m.role === "assistant" && m.status === "complete");
    const h = (e: Event) => {
      const d = (e as CustomEvent<VoiceChatOp>).detail;
      if (d.op === "send") void sendRef.current("check", d.text ? { text: d.text } : undefined);
      else if (d.op === "stop") void voiceRef.current.stop();
      else if (d.op === "regenerate") void voiceRef.current.regenerate();
      else if (d.op === "conv") d.reply(voiceRef.current.conv);
      else if (d.op === "model") setModelKey(d.key);
      else if (d.op === "last") { const a = last(); d.reply(a ? splitFollowups(a.content).body : ""); }
      else if (d.op === "status") { const a = last(); d.reply({ busy: voiceRef.current.busy(), lastId: a?.id ?? null, lastText: a ? splitFollowups(a.content).body : "" }); }
    };
    window.addEventListener(VOICE_CHAT, h);
    return () => window.removeEventListener(VOICE_CHAT, h);
  }, [props.label, setModelKey]);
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

  async function regenerate(privacy: Privacy = "check", target?: Target, afterEdit = false) {
    if (!conversationId || (busy && !target) || busyRef.current) return;
    const pId = target?.providerId ?? providerId;
    const mdl = target?.model ?? model;
    setError(null);
    busyRef.current = true;
    setSending(true);
    const gen = ++genRef.current;
    try {
      const res = await api.chatRegenerate(conversationId, pId, mdl, privacy, (e) => { if (gen === genRef.current) onEvent(e); });
      if (gen !== genRef.current) return;
      if (!afterEdit) {
        setMessages((ms) => {
          const lastAssistant = [...ms].reverse().find((m) => m.role === "assistant");
          return ms.filter((m) => m.id !== lastAssistant?.id);
        });
      }
      applyResult(res);
    } catch (e) {
      const msg = errorText(e);
      if (gen !== genRef.current) return;
      busyRef.current = false;
      setSending(false);
      if (msg.startsWith("PRIVACY_CONSENT_REQUIRED")) {
        // 5.12 (CHAT-20): the old answer is still there (the backend asks before removing it); the dialog
        // describes the model the retry goes to (a fallback target included).
        const pf = await api.chatPreflight(conversationId, pId, mdl, "", []).catch(() => null);
        if (pf) {
          setConsent({ pf, regenerate: true, target });
          return;
        }
      }
      setError(msg);
      reload();
    }
  }

  regenRef.current = regenerate;

  // 5.8 (N56): edit one of your messages, keep the old answer as a version, and ask again.
  async function saveEdit(confirmed?: { id: string; text: string; removed: number }) {
    const ed = confirmed ?? editing;
    if (!ed || !conversationId || busy) return;
    try {
      await api.messageEdit(conversationId, ed.id, ed.text, confirmed?.removed ?? null);
      setEditing(null);
      setEditConfirm(null);
      setMessages(await api.messages(conversationId));
      void regenerate("check", undefined, true);
    } catch (e) {
      const msg = errorText(e);
      const m = /EDIT_REMOVES_LATER: (\d+)/.exec(msg);
      if (m) return setEditConfirm({ id: ed.id, text: ed.text, removed: Number(m[1]) });
      setError(msg);
    }
  }
  async function useVersion(v: MessageVersion, messageId: string) {
    if (!conversationId) return;
    try {
      await api.versionRestore(conversationId, v.id);
      setVerView((x) => { const n = { ...x }; delete n[messageId]; return n; });
      reload();
    } catch (e) {
      setError(errorText(e));
    }
  }
  // 5.12 (CHAT-27): code from an answer that read web pages or newly attached files waits for a click
  // (Run) instead of running by itself, since that content could steer what the code does.
  const researched = useRef(new Set<string>());
  const untrustedInput = (answerId: string) => {
    if (conversationId && researched.current.has(conversationId)) return true;
    const asked = messages.find((x) => x.id === anchorOf[answerId]);
    return !!asked && asked.attachments.length > 0;
  };
  const anchorOf: Record<string, string> = {};
  {
    let lastUser = "";
    for (const m of messages) {
      if (m.role === "user") lastUser = m.id;
      else if (m.role === "assistant") anchorOf[m.id] = lastUser;
    }
  }
  async function setThinkingLevel(v: string) {
    setThinking(v);
    if (conversationId) await api.conversationOptions(conversationId, { thinking: v }).then(() => notifyConversationsChanged()).catch((e) => setError(errorText(e)));
  }

  async function stop() {
    if (streamIdRef.current) await api.chatCancel(streamIdRef.current);
    else if (researchIdRef.current) await api.chatCancel(researchIdRef.current);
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
      // 5.8.4 (N130): while the AI is answering, Enter queues the message instead.
      if (busy && input.trim()) queueMessage();
      else void send();
    }
  }
  function queueMessage() {
    const t = input.trim();
    if (!t) return;
    setQueued((q) => [...q, t]);
    setInput("");
  }

  const last = [...messages].reverse().find((m) => m.role !== "system");
  const ctxPct = lastPf ? Math.min(100, Math.round((lastPf.estInputTokens / Math.max(1, lastPf.context.contextTokens)) * 100)) : null;

  return (
    <section ref={sectionRef} className={"pane" + (props.focused ? " focused" : "") + (messages.length === 0 ? " is-empty" : "")} onMouseDown={props.onFocus} aria-label={props.label}>
      {props.label !== "Right" && <Lightbox />}
      <header className="pane-header">
        <div className="pane-title" title={conv?.title}>
          <span className="pane-label">{props.label}</span>
          {conv?.parentId && <span className="badge" title="Branched conversation">⑂ branch</span>}{" "}
          {conv ? conv.title : "New chat"}
        </div>
        <span className="pane-chips">
          {conv?.temporary && <span className="chip static temp-chip" title="Temporary chat: not kept after you leave it, never synced, no memory">◌ Temporary</span>}
          {!conv && (
            <button className={"btn btn-ghost btn-sm temp-btn" + (tempNext ? " btn-active" : "")} aria-pressed={tempNext} onClick={() => setTempNext((v) => !v)} title="Temporary chat: never saved after you leave it, synced or remembered">
              ◌ {tempNext ? "Temporary on" : "Temporary"}
            </button>
          )}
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
        {conv && !conv.temporary && messages.length > 1 && (
          <button className="btn btn-ghost" onClick={() => setMemOpen(true)} disabled={busy} title="The AI suggests what to remember from this chat; you choose what to keep">
            ✚ Remember
          </button>
        )}
        {conv && !conv.temporary && (
          <button
            className={"btn btn-ghost" + (conv.aboutOff ? "" : " btn-active")}
            onClick={() => void api.conversationOptions(conv.id, { aboutOff: !conv.aboutOff }).then(() => notifyConversationsChanged()).catch((e) => setError(errorText(e)))}
            title={conv.aboutOff ? "About you is off for this chat" : "About you is sent to the AI in this chat (Settings → About you)"}
          >
            👤 {conv.aboutOff ? "About you off" : "About you"}
          </button>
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
        {conv && !conv.temporary && messages.length > 0 && (
          <button className="btn btn-ghost" onClick={() => setSharing(true)} disabled={busy} title="Make a read-only link to this chat">
            ↗ Share
          </button>
        )}
        {conv && !conv.temporary && messages.length > 0 && (
          <button className="btn btn-ghost" onClick={() => void invoke("handoff_to_phone", { conversationId: conv.id }).then(() => setNotice("Sent: tap the notice on your phone to continue this chat there.")).catch((e) => setError(errorText(e)))} title="Continue this chat on your phone">
            📱 On phone
          </button>
        )}
        {conv && messages.length > 0 && (
          <span className="tt-wrap">
            <button className={"btn btn-ghost" + (exportOpen ? " btn-active" : "")} onClick={() => setExportOpen((v) => !v)} title="Save this chat as Markdown or PDF">⤓ Export</button>
            {exportOpen && (
              <span className="tt-menu down" role="menu">
                {(["md", "pdf"] as const).map((k) => (
                  <button key={k} role="menuitem" onClick={() => { setExportOpen(false); void exportChat(conv.title, messages, k).then((p) => p && setNotice(`Saved to ${p}`)).catch((e) => setError(errorText(e))); }}>
                    {k === "md" ? "Markdown (.md)" : "PDF (.pdf)"}
                  </button>
                ))}
              </span>
            )}
          </span>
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
      {conv && synced && <SyncedChatBar conv={conv} continuesOn={aiName(providerId)} />}
      {messages.length === 0 && <div className="pe-spacer" aria-hidden />}
      <div className="messages" ref={scroller} aria-live="polite">
        {messages.length === 0 && (
          <div className="empty chat-start">
            <GlassRing size={92} glow animated className="chat-start-logo" />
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
                <OriginTag origin={m.origin} synced={synced} />
                {m.status === "streaming" && <span className="badge badge-live">streaming</span>}
                {m.status === "cancelled" && <span className="badge">stopped</span>}
                {m.status === "error" && <span className="badge badge-error">error</span>}
              </div>
              {m.attachments.length > 0 && (
                <div className="chips">
                  {m.attachments.map((a) => a.kind === "image" ? (
                    <AttachThumb key={a.id} id={a.id} big alt={a.name} />
                  ) : (
                    <span key={a.id} className="chip" title={`${a.mime}, ${kb(a.sizeBytes)}`}>
                      📄 {a.name}
                    </span>
                  ))}
                </div>
              )}
              {(() => {
                const vs = m.role === "assistant" ? versions.filter((v) => v.anchorId === anchorOf[m.id]) : [];
                const vi = verView[m.id] ?? vs.length;
                const split = splitFollowups(vi < vs.length ? vs[vi].content : m.content);
                const shown = m.role === "assistant" ? split.body : m.content;
                if (editing?.id === m.id) {
                  return (
                    <div className="msg-edit">
                      <textarea className="input" value={editing.text} rows={Math.min(10, editing.text.split("\n").length + 1)} onChange={(e) => setEditing({ id: m.id, text: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void saveEdit(); } if (e.key === "Escape") setEditing(null); }} autoFocus aria-label="Edit message" />
                      <div className="row"><span className="small muted grow">{last && messages.indexOf(m) < messages.length - 2 ? "Everything after this message is removed (Omnex asks first); its answer is kept as an earlier version. To keep the rest, use ⑂ Branch instead." : "The answer after it is kept as an earlier version."}</span><button className="btn btn-sm" onClick={() => setEditing(null)}>Cancel</button><button className="btn btn-primary btn-sm" disabled={!editing.text.trim() || busy} onClick={() => void saveEdit()}>Save and ask again</button></div>
                    </div>
                  );
                }
                return (
                  <div className="msg-body">
                    {m.role === "assistant" && m.reasoning && <Reasoning text={m.reasoning} live={m.status === "streaming" && !m.content} />}
                    {m.role === "assistant" ? <ChatMarkdown text={shown} messageId={m.id} onPreview={setArtifactKey} onCanvas={(text, lang) => setCanvas({ text, lang })} /> : renderInline(m.content)}
                    {m.status === "streaming" && <span className="caret" />}
                    {m.role === "assistant" && libPassages[m.id] && <LibraryPassages passages={libPassages[m.id]} />}
                    {m.role === "assistant" && m.status !== "streaming" && (() => {
                      const code = runBlock(shown);
                      if (!code) return null;
                      return (
                        <RunPanel
                          messageId={m.id}
                          code={code}
                          fileIds={messages.flatMap((x) => x.attachments.map((a) => a.id))}
                          autoRun={runnerOn && Date.now() - m.createdAt < 5 * 60_000 && !untrustedInput(m.id)}
                          onAsk={(t) => setInput(t)}
                          onAttach={(a) => setPending((p) => [...p, a])}
                        />
                      );
                    })()}
                    {m.role === "assistant" && last?.id === m.id && !busy && split.followups.length > 0 && (
                      <div className="followups" aria-label="Suggested follow-ups">
                        {split.followups.map((q) => <button key={q} className="chip followup" onClick={() => void send("check", { text: q })} title="Ask this next">{q}</button>)}
                      </div>
                    )}
                    {vs.length > 0 && m.status !== "streaming" && (
                      <VersionNav count={vs.length + 1} index={vi} onIndex={(i) => setVerView((x) => ({ ...x, [m.id]: i }))} onUse={vi < vs.length ? () => void useVersion(vs[vi], m.id) : undefined} />
                    )}
                  </div>
                );
              })()}
              {m.error && <div className="msg-error">{m.error}</div>}
              {m.status !== "streaming" && (
                <div className="msg-foot">
                  {m.content && (
                    <button className="link-btn" onClick={() => void navigator.clipboard.writeText(m.role === "assistant" ? splitFollowups(m.content).body : m.content).then(() => setNotice("Copied.")).catch(() => {})} title="Copy">
                      ⧉ Copy
                    </button>
                  )}
                  {m.role === "user" && !busy && conversationId && (
                    <button className="link-btn" onClick={() => setEditing({ id: m.id, text: m.content })} title="Edit this message and ask again">✎ Edit</button>
                  )}
                  {/* N178: add this question to the graded benchmark. */}
                  {m.role === "user" && m.content && <SaveAsTest prompt={m.content} answer={messages[messages.indexOf(m) + 1]?.content} source={conversationId ? `chat:${conversationId}` : "chat"} />}
                  {m.role === "assistant" && m.content && (
                    <button className="link-btn" onClick={() => setCanvas({ text: m.content, lang: "markdown" })} title="Open this answer in Canvas and edit it with the AI">▤ Canvas</button>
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
                  {m.role === "assistant" && m.content && <ReadAloud text={m.content} />}
                  {m.role === "assistant" && m.content && <TranslateButton text={m.content} providerId={m.providerId ?? providerId} model={m.model ?? model} conversationId={conversationId} />}
                  {props.actions?.onRemember && m.content && (
                    <button className="link-btn" onClick={() => props.actions!.onRemember!(m.content)} title="Remember this">
                      ✚ memory
                    </button>
                  )}
                  <span className="grow" />
                  {m.role === "assistant" && (m.outputTokens !== null || m.costUsd !== null) && (
                  <span className="msg-usage" title="Input / output tokens reported by the provider">
                    {formatTokens(m.inputTokens)} in · {formatTokens(m.outputTokens)} out · {formatUsd(m.costUsd)}
                    <ApiValue provider={m.providerId ?? providerId} model={m.model ?? model} input={m.inputTokens} output={m.outputTokens} />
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
              // 5.12 (CHAT-22): this pane sends it (no Send button lookup, which found the other pane's).
              if (busyRef.current) setQueued((q) => [...q, text]);
              else void sendRef.current("check", { text });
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
            <span key={a.id} className="chip attach-chip">
              {a.kind === "image" ? <AttachThumb id={a.id} /> : "📄"} {a.name} <span className="muted">{kb(a.sizeBytes)}</span>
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
      {!imageOn && wantsImage(input) && (
        <div className="image-hint" role="status">
          <span className="grow small">{autoRoutesImage(input) ? "🖼 Omnex will make this picture with its image engine when you send." : "🖼 Looks like a picture request. Send asks the chat AI."}</span>
          {!autoRoutesImage(input) && <button className="btn btn-sm" disabled={busy} onClick={() => void send("check", { image: true })} title="Make it with Omnex's image engine instead">Make it as a picture</button>}
          <button className="btn btn-sm" onClick={() => { openChatGpt({ prompt: input.trim(), conversationId }); setInput(""); }} title="Make it in ChatGPT on your own plan, then save it here">Make it in ChatGPT (your plan)</button>
        </div>
      )}
      <CostPreview providerId={providerId} model={model} chars={input.length} />
      {offlineQ.length > 0 && (
        <div className="chips composer-chips queued-chips" aria-label="Waiting for a connection">
          {offlineQ.map((q, i) => (
            <span key={i + q} className="chip queued-chip" title={q}>
              <span className="muted small">⏳ offline</span> {q.length > 60 ? q.slice(0, 60) + "…" : q}
              <button className="link-btn" onClick={() => setOfflineQ((x) => x.filter((_, j) => j !== i))} aria-label="Remove waiting message">✕</button>
            </span>
          ))}
        </div>
      )}
      {queued.length > 0 && (
        <div className="chips composer-chips queued-chips" aria-label="Queued messages">
          {queued.map((q, i) => (
            <span key={i + q} className="chip queued-chip" title={q}>
              <span className="muted small">{i === 0 ? "Next" : `#${i + 1}`}</span> {q.length > 60 ? q.slice(0, 60) + "…" : q}
              <button className="link-btn" onClick={() => setQueued((x) => x.filter((_, j) => j !== i))} aria-label="Remove queued message">✕</button>
            </span>
          ))}
          {error && <button className="link-btn small" onClick={() => setError(null)}>Resume queue</button>}
        </div>
      )}
      {dropping && <div className="drop-hint" aria-hidden>Drop files or folders to attach them</div>}
      {browserTask && (
        <div className="chat-browser-task">
          <TaskCard t={browserTask} onMsg={(m) => setNotice(m)} />
          {!["running", "waiting", "queued"].includes(browserTask.status) && <button className="link-btn small" onClick={() => setBrowserTask(null)}>Hide</button>}
        </div>
      )}
      <div className="composer cp-box">
        <SlashMenu input={input} onPick={(cmd) => setInput(`${cmd} `)} />
        <textarea
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            markActive();
          }}
          onKeyDown={onKey}
          onPaste={onPaste}
          placeholder="Ask anything…  (Enter to send, Shift+Enter for a new line)"
          rows={messages.length === 0 ? 3 : 2}
          aria-label="Message"
        />
        <div className="cp-bar">
          <button className="btn btn-ghost cp-plus" onClick={() => void attach()} disabled={busy} title="Attach files" aria-label="Attach files">
          ＋
        </button>
          <TemplatePicker current={input} onInsert={(text) => setInput(input ? input + "\n" + text : text)} />
          <TextToolsMenu text={input} providerId={providerId} model={model} conversationId={conversationId} onResult={setInput} disabled={busy} />
          <button
          className={"btn btn-ghost" + (webOn || deepOn ? " btn-active" : "")}
          onClick={() => { if (deepOn) { setDeepOn(false); setWebOn(false); } else if (webOn) { setWebOn(false); setDeepOn(true); } else setWebOn(true); }}
          disabled={busy}
          aria-pressed={webOn || deepOn}
          title={deepOn ? "Deep research on: the AI plans several searches, Omnex reads up to 12 sources and you get a cited report. Click to turn off." : webOn ? "Web research on (click again for Deep research): Omnex searches the web, reads the top pages and the AI cites them [1]. The search words leave this PC." : "Research the web for this message (free search, cited sources)"}
          aria-label="Web research"
        >
          🌐{deepOn ? " Deep research" : webOn ? " Web" : ""}
        </button>
          <button
            className={"btn btn-ghost" + (libraryOn ? " btn-active" : "")}
            onClick={() => { const on = !libraryOn; setLibraryOn(on); localStorage.setItem("omnex.chat.library", on ? "1" : "0"); }}
            disabled={busy}
            aria-pressed={libraryOn}
            title={libraryOn ? "Library on: Omnex searches the archives on this PC first and gives the AI the top 3 passages, with the article and date. Works offline. Click to turn off." : "Answer from your offline library (Wikipedia, code docs and more from Installs, Library). Nothing leaves this PC for the search."}
            aria-label="Library"
          >
            📚{libraryOn ? " Library" : ""}
          </button>
          <button
            className={"btn btn-ghost" + (runnerOn ? " btn-active" : "")}
            onClick={toggleRunner}
            disabled={busy}
            aria-pressed={runnerOn}
            title={runnerOn ? "Code & files on: the AI can run code on this chat's files in a sealed sandbox (no internet), draw charts and make Word, Excel, PowerPoint and PDF files. Click to turn off." : "Let the AI run code, analyze your files, draw charts and make Word, Excel, PowerPoint and PDF files"}
            aria-label="Code and files"
          >
            ⚙{runnerOn ? " Code & files" : ""}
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
          {["ollama", "lmstudio", "llamacpp", "jan", "gpt4all", "local-openai"].includes(providerId) && <LocalTuningButton />}
          <button className={"btn btn-ghost" + (imageOn ? " btn-active" : "")} onClick={() => setImageOn((v) => !v)} disabled={busy} aria-pressed={imageOn} title={imageOn ? "Image on: your next message makes a picture (local engine first). Click to turn off." : "Make an image from your next message"} aria-label="Image">
            🖼{imageOn ? " Image" : ""}
          </button>
          <button className="btn btn-ghost" onClick={runInBrowser} disabled={busy || !input.trim()} title="Do it in the browser: Claude or ChatGPT does this in your own Chrome or Edge through the Omnex extension, and asks before risky steps" aria-label="Do it in the browser">
            🧭
          </button>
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
          <StylePicker providerId={providerId} model={model} disabled={busy} />
          <ThinkingPicker value={thinking} onChange={(v) => void setThinkingLevel(v)} disabled={busy} />
          <ModelPicker value={modelKey} onChange={(v) => void changeModel(v)} disabled={busy || auto} quick onQuick={(q) => { if (q === "thinking") void setThinkingLevel("high"); else if (q === "fast") void setThinkingLevel("off"); }} />
          {!auto && (providerId === "claude-cli" || providerId === "codex-cli") && <AccountChip provider={providerId} disabled={busy} />}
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
          <button className={"btn btn-ghost" + (voiceOn ? " btn-active" : "")} onClick={() => setVoiceOn((v) => !v)} title="Voice mode: talk hands-free; answers are read aloud" aria-label="Voice mode">
            ◉
          </button>
          {busy && input.trim() && (
            <button className="btn btn-ghost" onClick={queueMessage} title="Queue this message: it sends when the current answer finishes (Enter)">
              ⏎ Queue
            </button>
          )}
          {streamId || researching ? (
          <button className="btn btn-danger" onClick={() => void stop()} title={researching && !streamId ? "Stop the research" : "Stop the answer"}>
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
          {/* 5.6.10: starter cards and the Your AIs row were removed to give the new chat more room (owner). */}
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

      {voiceOn && (
        <VoiceMode
          busy={busy}
          answer={(() => { const a = [...messages].reverse().find((m) => m.role === "assistant" && m.status === "complete"); return a ? { id: a.id, text: splitFollowups(a.content).body } : null; })()}
          onSend={(text) => void send("check", { text })}
          onClose={() => setVoiceOn(false)}
        />
      )}
      {memOpen && conversationId && <MemorySuggest conversationId={conversationId} providerId={providerId} model={model} onClose={() => setMemOpen(false)} />}
      {artifactKey && artifacts.length > 0 && (
        <ArtifactPanel artifacts={artifacts} openKey={artifactKey} conversationId={conversationId ?? ""} providerId={providerId} model={model} onClose={() => setArtifactKey(null)} onCanvas={(text, lang) => { setArtifactKey(null); setCanvas({ text, lang }); }} />
      )}
      {sharing && conv && <ShareDialog kind="chat" title={conv.title} messages={messages} onClose={() => setSharing(false)} />}
      {canvas && (
        <CanvasPanel initial={canvas.text} lang={canvas.lang} providerId={providerId} model={model} onClose={() => setCanvas(null)} onSendToChat={(text) => { setInput(text); setCanvas(null); }} />
      )}
      {editConfirm && (
        <ConfirmDialog
          title="Remove the later messages?"
          body={`Asking again from this message removes the ${editConfirm.removed} messages after it. The answer right after it is kept as an earlier version; the rest can't be brought back. To keep them, cancel and use ⑂ Branch from here instead.`}
          confirmLabel={`Remove ${editConfirm.removed} and ask again`}
          danger
          onConfirm={() => void saveEdit(editConfirm)}
          onCancel={() => setEditConfirm(null)}
        />
      )}
      {consent && (
        <PrivacyDialog
          preflight={consent.pf}
          onCancel={() => setConsent(null)}
          onRedact={consent.regenerate ? undefined : () => {
            // 5.12 (CHAT-02): Redact exists only for a new message; Retry offers Send anyway or Cancel.
            setConsent(null);
            void send("redact");
          }}
          onAllow={() => {
            const c = consent;
            setConsent(null);
            void (c.regenerate ? regenerate("allow", c.target) : send("allow"));
          }}
          onLocal={consent.regenerate ? undefined : () => {
            setConsent(null);
            void firstLocalModel().then((local) => (local ? send("check", { local }) : setError("No local model is running. Start Ollama or LM Studio in AI & Setup, then try again.")));
          }}
        />
      )}
    </section>
  );
}

// 5.7 (N73): subscription answers cost nothing extra, so show what they would cost at API list prices.
const PRICE_CACHE = new Map<string, Promise<[number, number] | null>>();
function ApiValue(props: { provider: string; model: string; input: number | null; output: number | null }) {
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
