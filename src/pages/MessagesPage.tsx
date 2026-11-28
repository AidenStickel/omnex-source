import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { errorText } from "../lib/api";
import {
  consentFindings,
  slack,
  type SlackConversation,
  type SlackMessage,
  type SlackStatus,
  type SlackUser,
} from "../lib/messaging";
import "../messaging.css";

const POLL_MS = 10_000;

const SCOPES = [
  "channels:read",
  "groups:read",
  "im:read",
  "mpim:read",
  "users:read",
  "channels:history",
  "groups:history",
  "im:history",
  "mpim:history",
  "chat:write",
  "im:write",
];

function convLabel(c: SlackConversation) {
  if (c.kind === "channel") return `# ${c.name}`;
  if (c.kind === "private") return `🔒 ${c.name}`;
  return c.name;
}

function formatTs(ts: string) {
  const d = new Date(Number(ts) * 1000);
  if (Number.isNaN(d.getTime())) return "";
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

export function MessagesPage() {
  const [status, setStatus] = useState<SlackStatus | null>(null);
  const [error, setError] = useState("");

  const refreshStatus = useCallback(() => {
    slack
      .status()
      .then(setStatus)
      .catch((e) => setError(errorText(e)));
  }, []);

  useEffect(refreshStatus, [refreshStatus]);

  return (
    <div className="page messages-page">
      <div className="row">
        <h1 className="messages-title">Messages</h1>
        {status?.connected && (
          <>
            <span className="muted small">
              Slack{status.team ? ` · ${status.team}` : ""}
              {status.user ? ` · ${status.user}` : ""}
              {status.tokenType ? ` (${status.tokenType} token${status.hint ? ` ${status.hint}` : ""})` : ""}
            </span>
            <button
              className="btn btn-sm"
              onClick={() =>
                slack
                  .disconnect()
                  .then(refreshStatus)
                  .catch((e) => setError(errorText(e)))
              }
            >
              Disconnect
            </button>
          </>
        )}
      </div>
      {error && (
        <div className="alert alert-error" role="alert" onClick={() => setError("")}>
          {error}
        </div>
      )}
      {status?.connected && status.error && (
        <div className="alert alert-error" role="alert">
          {status.error}
        </div>
      )}
      {status === null ? (
        <p className="muted">Loading…</p>
      ) : status.connected ? (
        <SlackWorkspace onError={setError} />
      ) : (
        <SetupCard onConnected={setStatus} />
      )}
    </div>
  );
}

function SetupCard(props: { onConnected: (s: SlackStatus) => void }) {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const connect = async () => {
    setBusy(true);
    setError("");
    try {
      const s = await slack.connect(token);
      setToken("");
      props.onConnected(s);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card messages-setup">
      <h3>Connect Slack</h3>
      <p className="muted">Send and read Slack direct messages and channels from Omnex. You need a Slack app token for your workspace.</p>
      <ol className="messages-steps">
        <li>
          Open <code className="messages-code">https://api.slack.com/apps</code> in your browser and choose <strong>Create New App</strong> →{" "}
          <strong>From scratch</strong>. Pick your workspace.
        </li>
        <li>
          Go to <strong>OAuth &amp; Permissions</strong>. Under <strong>Scopes</strong>, add these scopes:
          <ul className="messages-scopes">
            {SCOPES.map((s) => (
              <li key={s}>
                <code className="messages-code">{s}</code>
              </li>
            ))}
          </ul>
          <span className="small muted">
            Add them under <strong>Bot Token Scopes</strong> for a bot token, or under <strong>User Token Scopes</strong> for a user token.
          </span>
        </li>
        <li>
          Click <strong>Install to Workspace</strong> and allow access.
        </li>
        <li>
          Copy the <strong>Bot User OAuth Token</strong> (starts with <code className="messages-code">xoxb-</code>) or the{" "}
          <strong>User OAuth Token</strong> (starts with <code className="messages-code">xoxp-</code>) and paste it below.
        </li>
      </ol>
      <p className="small muted">
        A user token posts as you and can see your own DMs. A bot token posts as the bot, and the bot only sees channels it was invited to and DMs sent to it.
        Omnex stores the token in Windows Credential Manager.
      </p>
      <div className="row">
        <input
          className="input messages-token"
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder="xoxb-… or xoxp-…"
          aria-label="Slack token"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && token.trim() && !busy && void connect()}
        />
        <button className="btn btn-primary" disabled={!token.trim() || busy} onClick={() => void connect()}>
          {busy ? "Connecting…" : "Connect"}
        </button>
      </div>
      {error && <p className="error-text small">{error}</p>}
    </div>
  );
}

function SlackWorkspace(props: { onError: (m: string) => void }) {
  const { onError } = props;
  const [conversations, setConversations] = useState<SlackConversation[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [picker, setPicker] = useState(false);

  const loadConversations = useCallback(async () => {
    setLoadingConvs(true);
    try {
      const list = await slack.conversations();
      setConversations(list);
      return list;
    } catch (e) {
      onError(errorText(e));
      return [];
    } finally {
      setLoadingConvs(false);
    }
  }, [onError]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  const q = filter.trim().toLowerCase();
  const shown = q ? conversations.filter((c) => c.name.toLowerCase().includes(q)) : conversations;
  const dms = shown.filter((c) => c.kind === "im" || c.kind === "mpim");
  const channels = shown.filter((c) => c.kind === "channel" || c.kind === "private");
  const current = conversations.find((c) => c.id === selected) ?? null;

  const startDm = async (u: SlackUser) => {
    try {
      const id = await slack.openDm(u.id);
      setPicker(false);
      const list = await loadConversations();
      if (!list.some((c) => c.id === id)) {
        setConversations([{ id, name: u.name, kind: "im", userId: u.id, isMember: true }, ...list]);
      }
      setSelected(id);
    } catch (e) {
      onError(errorText(e));
    }
  };

  const group = (title: string, items: SlackConversation[]) =>
    items.length > 0 && (
      <>
        <li className="messages-group small muted">{title}</li>
        {items.map((c) => (
          <li key={c.id} className={"conv-item" + (c.id === selected ? " open" : "")}>
            <button className="conv-open" onClick={() => setSelected(c.id)} title={c.name}>
              <span className="conv-title">{convLabel(c)}</span>
              {!c.isMember && <span className="conv-sub">Not a member</span>}
            </button>
          </li>
        ))}
      </>
    );

  return (
    <div className="chat-layout messages-layout">
      <aside className="conv-list" aria-label="Slack conversations">
        <div className="conv-list-head">
          <div className="row messages-row-tight">
            <button className="btn btn-primary btn-sm" onClick={() => setPicker((p) => !p)} aria-expanded={picker}>
              {picker ? "Close" : "New DM"}
            </button>
            <button className="btn btn-sm" onClick={() => void loadConversations()} disabled={loadingConvs} title="Reload conversations">
              ⟳
            </button>
          </div>
          {picker ? (
            <UserPicker onPick={startDm} onError={onError} />
          ) : (
            <input
              className="input"
              placeholder="Search channels and DMs"
              aria-label="Search channels and DMs"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          )}
        </div>
        {!picker && (
          <ul className="conv-items">
            {loadingConvs && conversations.length === 0 && <li className="muted conv-empty">Loading…</li>}
            {!loadingConvs && shown.length === 0 && <li className="muted conv-empty">No conversations.</li>}
            {group("Direct messages", dms)}
            {group("Channels", channels)}
          </ul>
        )}
      </aside>
      <section className="chat-main">
        {current ? (
          <Thread key={current.id} conversation={current} onError={onError} />
        ) : (
          <div className="empty">
            <div className="empty-title">Pick a conversation</div>
            <p className="muted">Choose a channel or DM on the left, or start a new DM.</p>
          </div>
        )}
      </section>
    </div>
  );
}

function UserPicker(props: { onPick: (u: SlackUser) => void; onError: (m: string) => void }) {
  const { onError } = props;
  const [users, setUsers] = useState<SlackUser[] | null>(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    slack
      .users()
      .then(setUsers)
      .catch((e) => {
        setUsers([]);
        onError(errorText(e));
      });
  }, [onError]);

  const needle = q.trim().toLowerCase();
  const shown = useMemo(
    () => (users ?? []).filter((u) => !needle || u.name.toLowerCase().includes(needle) || (u.realName ?? "").toLowerCase().includes(needle)),
    [users, needle],
  );

  return (
    <div className="messages-picker">
      <input className="input" autoFocus placeholder="Find a person" aria-label="Find a person" value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="conv-items messages-picker-list">
        {users === null && <li className="muted conv-empty">Loading people…</li>}
        {users !== null && shown.length === 0 && <li className="muted conv-empty">No one matches.</li>}
        {shown.slice(0, 200).map((u) => (
          <li key={u.id} className="conv-item">
            <button className="conv-open" onClick={() => props.onPick(u)}>
              <span className="conv-title">{u.name}</span>
              {u.realName && u.realName !== u.name && <span className="conv-sub">{u.realName}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Thread(props: { conversation: SlackConversation; onError: (m: string) => void }) {
  const { conversation: c } = props;
  const [messages, setMessages] = useState<SlackMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [consent, setConsent] = useState<string[] | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const lastTs = useRef("");

  const load = useCallback(async () => {
    try {
      const m = await slack.history(c.id, 50);
      setMessages(m);
      setLoadError("");
    } catch (e) {
      setLoadError(errorText(e));
    } finally {
      setLoaded(true);
    }
  }, [c.id]);

  // Poll every 10 s while this conversation is open and the window is visible.
  useEffect(() => {
    void load();
    const t = window.setInterval(() => {
      if (!document.hidden) void load();
    }, POLL_MS);
    return () => window.clearInterval(t);
  }, [load]);

  useEffect(() => {
    const newest = messages.length ? messages[messages.length - 1].ts : "";
    if (newest !== lastTs.current) {
      lastTs.current = newest;
      scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
    }
  }, [messages]);

  const send = async (allowSensitive: boolean) => {
    const text = draft;
    if (!text.trim()) return;
    setSending(true);
    try {
      await slack.send(c.id, text, allowSensitive);
      setDraft("");
      setConsent(null);
      await load();
    } catch (e) {
      const msg = errorText(e);
      const findings = consentFindings(msg);
      if (findings) setConsent(findings);
      else props.onError(msg);
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <div className="toolbar">
        <span className="toolbar-title">{convLabel(c)}</span>
        <span className="muted small">Refreshes every 10 s</span>
      </div>
      <div className="messages" ref={scroller} aria-live="polite">
        {loadError && <div className="msg-error">{loadError}</div>}
        {loaded && !loadError && messages.length === 0 && (
          <div className="empty">
            <p className="muted">No messages yet.</p>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.ts} className={"msg" + (m.mine ? " msg-user" : "")}>
            <div className="msg-meta">
              {m.mine ? "You" : m.userName} · {formatTs(m.ts)}
            </div>
            <div className="msg-body">{m.text || <span className="muted">(no text)</span>}</div>
          </div>
        ))}
      </div>
      <div className="composer">
        <textarea
          className="input"
          placeholder={`Message ${convLabel(c)}`}
          aria-label="Message"
          value={draft}
          disabled={sending}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send(false);
            }
          }}
        />
        <button className="btn btn-primary" disabled={sending || !draft.trim()} onClick={() => void send(false)}>
          {sending ? "Sending…" : "Send"}
        </button>
      </div>
      {consent && (
        <ConfirmDialog
          title="Sensitive data found"
          body={`This message appears to contain: ${consent.join(", ")}. It will leave this computer and be stored by Slack.`}
          confirmLabel="Send anyway"
          danger
          onCancel={() => setConsent(null)}
          onConfirm={() => void send(true)}
        />
      )}
    </>
  );
}
