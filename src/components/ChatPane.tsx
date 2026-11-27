// One chat surface. The Chat page shows one or two of these side by side;
// each pane has its own conversation, model and stream.

import { Fragment, useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  api,
  errorText,
  notifyConversationsChanged,
  onConversationsChanged,
  type ChatEvent,
  type Conversation,
  type Message,
  type ProviderInfo,
  type SendResult,
} from "../lib/api";

const DEFAULT_MODEL = "mock::mock-claude-style";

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

export function ChatPane(props: {
  conversationId: string | null;
  conversations: Conversation[];
  providers: ProviderInfo[];
  defaultModel?: string;
  focused: boolean;
  label: string;
  onFocus: () => void;
  onSelect: (id: string | null) => void;
  onClose?: () => void;
}) {
  const { conversationId } = props;
  const conv = props.conversations.find((c) => c.id === conversationId) ?? null;

  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [streamId, setStreamId] = useState<string | null>(null);
  const [modelKey, setModelKey] = useState(props.defaultModel ?? DEFAULT_MODEL);
  const streamMsgId = useRef<string | null>(null);
  const streamIdRef = useRef<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Load history when the conversation changes.
  useEffect(() => {
    setError(null);
    if (!conversationId) {
      setMessages([]);
      return;
    }
    if (streamIdRef.current) return; // the pane is mid-stream into this conversation
    let alive = true;
    api
      .messages(conversationId)
      .then((m) => alive && setMessages(m))
      .catch((e) => alive && setError(errorText(e)));
    return () => {
      alive = false;
    };
  }, [conversationId]);

  // Follow the conversation's saved model.
  useEffect(() => {
    if (conv) setModelKey(`${conv.providerId}::${conv.model}`);
  }, [conv?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // A conversation deleted here or in another window closes in this pane.
  useEffect(() => {
    const un = onConversationsChanged(({ deletedIds }) => {
      if (conversationId && deletedIds?.includes(conversationId)) {
        if (streamIdRef.current) void api.chatCancel(streamIdRef.current);
        streamIdRef.current = null;
        streamMsgId.current = null;
        setStreamId(null);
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
      setMessages((ms) =>
        ms.some((m) => m.id === e.data.messageId)
          ? ms
          : [
              ...ms,
              {
                id: e.data.messageId,
                conversationId: "",
                role: "assistant",
                content: "",
                status: "streaming",
                error: null,
                providerId: null,
                model: null,
                createdAt: Date.now(),
              },
            ],
      );
    } else if (e.event === "delta") {
      const id = streamMsgId.current;
      setMessages((ms) => ms.map((m) => (m.id === id ? { ...m, content: m.content + e.data.text } : m)));
    } else {
      const id = streamMsgId.current;
      setMessages((ms) => ms.map((m) => (m.id === id ? { ...m, status: e.data.status, error: e.data.error } : m)));
      streamMsgId.current = null;
      streamIdRef.current = null;
      setStreamId(null);
      void notifyConversationsChanged();
    }
  }, []);

  // Merge the command result with whatever the stream already added.
  const applyResult = (res: SendResult) => {
    setMessages((ms) => {
      let out = ms.filter((m) => m.id !== res.userMessage?.id);
      if (!out.some((m) => m.id === res.assistantMessage.id)) out = [...out, res.assistantMessage];
      else
        out = out.map((m) =>
          m.id === res.assistantMessage.id
            ? { ...res.assistantMessage, content: m.content, status: m.status, error: m.error }
            : m,
        );
      if (res.userMessage) {
        const idx = out.findIndex((m) => m.id === res.assistantMessage.id);
        out.splice(idx, 0, res.userMessage);
      }
      return out;
    });
  };

  const [providerId, model] = modelKey.split("::");
  const busy = streamId !== null;

  async function send() {
    const text = input.trim();
    if (!text || busy) return;
    setError(null);
    try {
      let id = conversationId;
      if (!id) {
        const c = await api.conversationCreate(providerId, model);
        id = c.id;
        props.onSelect(id);
        void notifyConversationsChanged();
      }
      setInput("");
      const res = await api.chatSend(id, providerId, model, text, onEvent);
      applyResult(res);
      void notifyConversationsChanged();
    } catch (e) {
      setError(errorText(e));
      setInput(text);
    }
  }

  async function regenerate() {
    if (!conversationId || busy) return;
    setError(null);
    const last = messages[messages.length - 1];
    if (last?.role === "assistant") setMessages((ms) => ms.slice(0, -1));
    try {
      applyResult(await api.chatRegenerate(conversationId, providerId, model, onEvent));
    } catch (e) {
      setError(errorText(e));
      api.messages(conversationId).then(setMessages).catch(() => {});
    }
  }

  async function stop() {
    if (streamIdRef.current) await api.chatCancel(streamIdRef.current);
  }

  async function changeModel(key: string) {
    setModelKey(key);
    if (conversationId) {
      const [p, m] = key.split("::");
      try {
        await api.conversationSetModel(conversationId, p, m);
        void notifyConversationsChanged();
      } catch (e) {
        setError(errorText(e));
      }
    }
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  }

  const last = messages[messages.length - 1];

  return (
    <section
      className={"pane" + (props.focused ? " focused" : "")}
      onMouseDown={props.onFocus}
      aria-label={props.label}
    >
      <header className="pane-header">
        <div className="pane-title" title={conv?.title}>
          <span className="pane-label">{props.label}</span>
          {conv ? conv.title : "New conversation"}
        </div>
        <select
          className="select"
          value={modelKey}
          onChange={(e) => void changeModel(e.target.value)}
          disabled={busy}
          aria-label="Model"
        >
          {props.providers.map((p) => (
            <optgroup key={p.id} label={p.available ? p.label : `${p.label} — coming in 4.1`}>
              {p.available
                ? p.models.map((m) => (
                    <option key={m.id} value={`${p.id}::${m.id}`}>
                      {m.label}
                    </option>
                  ))
                : [
                    <option key={p.id} disabled value="">
                      {p.label} (not connected)
                    </option>,
                  ]}
            </optgroup>
          ))}
        </select>
        <button className="btn btn-ghost" onClick={() => props.onSelect(null)} disabled={busy} title="New chat">
          + New
        </button>
        {props.onClose && (
          <button className="btn btn-ghost" onClick={props.onClose} disabled={busy} title="Close pane" aria-label="Close pane">
            ✕
          </button>
        )}
      </header>

      <div className="messages" ref={scroller} aria-live="polite">
        {messages.length === 0 && (
          <div className="empty">
            <div className="empty-title">Start a conversation</div>
            <div className="muted">
              Release 4.0 uses the offline mock AI. Type <code>/error</code> to test failure handling.
            </div>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`msg msg-${m.role}`}>
            <div className="msg-meta">
              {m.role === "user" ? "You" : m.model ?? "Assistant"}
              {m.status === "streaming" && <span className="badge badge-live">streaming</span>}
              {m.status === "cancelled" && <span className="badge">stopped</span>}
              {m.status === "error" && <span className="badge badge-error">error</span>}
            </div>
            <div className="msg-body">
              {renderInline(m.content)}
              {m.status === "streaming" && <span className="caret" />}
            </div>
            {m.error && <div className="msg-error">{m.error}</div>}
          </div>
        ))}
        {!busy && last?.role === "assistant" && (
          <button className="btn btn-ghost btn-sm regen" onClick={() => void regenerate()}>
            ↻ Regenerate
          </button>
        )}
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      <div className="composer">
        <textarea
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKey}
          placeholder="Message Omnex…  (Enter to send, Shift+Enter for a new line)"
          rows={2}
          aria-label="Message"
        />
        {busy ? (
          <button className="btn btn-danger" onClick={() => void stop()}>
            ■ Stop
          </button>
        ) : (
          <button className="btn btn-primary" onClick={() => void send()} disabled={!input.trim()}>
            Send
          </button>
        )}
      </div>
    </section>
  );
}
