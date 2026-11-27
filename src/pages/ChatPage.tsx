import { useCallback, useEffect, useMemo, useState } from "react";
import { ChatPane } from "../components/ChatPane";
import { ConfirmDialog } from "../components/ConfirmDialog";
import {
  api,
  errorText,
  notifyConversationsChanged,
  onConversationsChanged,
  type Conversation,
  type ProviderInfo,
} from "../lib/api";

interface PaneState {
  key: number;
  conversationId: string | null;
  defaultModel: string;
}

function ago(ms: number) {
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(ms).toLocaleDateString();
}

export function ChatPage({ secondaryWindow }: { secondaryWindow: boolean }) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [panes, setPanes] = useState<PaneState[]>([
    { key: 1, conversationId: null, defaultModel: "mock::mock-claude-style" },
  ]);
  const [focused, setFocused] = useState(0);
  const [filter, setFilter] = useState("");
  const [confirm, setConfirm] = useState<{ kind: "one"; conv: Conversation } | { kind: "all" } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);

  const reload = useCallback(() => {
    api.conversations().then(setConversations).catch((e) => setNotice(errorText(e)));
  }, []);

  useEffect(() => {
    reload();
    api.providers().then(setProviders).catch(() => {});
    const un = onConversationsChanged(() => reload());
    return () => {
      void un.then((f) => f());
    };
  }, [reload]);

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? conversations.filter((c) => c.title.toLowerCase().includes(q)) : conversations;
  }, [conversations, filter]);

  const setPaneConversation = (idx: number, id: string | null) =>
    setPanes((ps) => ps.map((p, i) => (i === idx ? { ...p, conversationId: id } : p)));

  function toggleSplit() {
    if (panes.length === 1) {
      setPanes((ps) => [...ps, { key: Date.now(), conversationId: null, defaultModel: "mock::mock-chatgpt-style" }]);
      setFocused(1);
    } else {
      setPanes((ps) => [ps[focused] ?? ps[0]]);
      setFocused(0);
    }
  }

  async function openWindow() {
    try {
      await api.windowOpen();
    } catch (e) {
      setNotice(errorText(e));
    }
  }

  async function doDelete() {
    if (!confirm) return;
    try {
      if (confirm.kind === "one") {
        await api.conversationDelete(confirm.conv.id);
        await notifyConversationsChanged({ deletedIds: [confirm.conv.id] });
        setNotice(`Deleted "${confirm.conv.title}".`);
      } else {
        const ids = conversations.map((c) => c.id);
        const n = await api.conversationDeleteAll();
        await notifyConversationsChanged({ deletedIds: ids });
        setNotice(`Deleted ${n} conversation${n === 1 ? "" : "s"}.`);
      }
    } catch (e) {
      setNotice(errorText(e));
    }
    setConfirm(null);
  }

  async function saveRename() {
    if (!renaming) return;
    try {
      await api.conversationRename(renaming.id, renaming.title);
      await notifyConversationsChanged();
    } catch (e) {
      setNotice(errorText(e));
    }
    setRenaming(null);
  }

  return (
    <div className="chat-layout">
      <aside className="conv-list" aria-label="Conversations">
        <div className="conv-list-head">
          <button className="btn btn-primary btn-block" onClick={() => setPaneConversation(focused, null)}>
            + New chat
          </button>
          <input
            className="input"
            placeholder="Search conversations"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            aria-label="Search conversations"
          />
        </div>
        <ul className="conv-items">
          {visible.length === 0 && <li className="muted conv-empty">No conversations yet.</li>}
          {visible.map((c) => {
            const openIn = panes.findIndex((p) => p.conversationId === c.id);
            return (
              <li key={c.id} className={"conv-item" + (openIn >= 0 ? " open" : "")}>
                {renaming?.id === c.id ? (
                  <input
                    className="input"
                    autoFocus
                    value={renaming.title}
                    onChange={(e) => setRenaming({ id: c.id, title: e.target.value })}
                    onBlur={() => void saveRename()}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void saveRename();
                      if (e.key === "Escape") setRenaming(null);
                    }}
                    aria-label="Conversation title"
                  />
                ) : (
                  <button
                    className="conv-open"
                    onClick={() => setPaneConversation(focused, c.id)}
                    onDoubleClick={() => setRenaming({ id: c.id, title: c.title })}
                    title="Open (double-click to rename)"
                  >
                    <span className="conv-title">{c.title}</span>
                    <span className="conv-sub">
                      {c.model} · {c.messageCount} msg · {ago(c.updatedAt)}
                      {panes.length > 1 && openIn >= 0 && ` · ${openIn === 0 ? "Left" : "Right"}`}
                    </span>
                  </button>
                )}
                <button
                  className="icon-btn danger"
                  onClick={() => setConfirm({ kind: "one", conv: c })}
                  aria-label={`Delete ${c.title}`}
                  title="Delete conversation"
                >
                  🗑
                </button>
              </li>
            );
          })}
        </ul>
        {conversations.length > 0 && (
          <button className="btn btn-ghost btn-sm danger-text" onClick={() => setConfirm({ kind: "all" })}>
            Delete all conversations
          </button>
        )}
      </aside>

      <div className="chat-main">
        <div className="toolbar">
          <div className="toolbar-title">{secondaryWindow ? "AI Chat — extra window" : "AI Chat"}</div>
          <button className={"btn" + (panes.length > 1 ? " btn-active" : "")} onClick={toggleSplit} title="Ctrl+\\">
            {panes.length > 1 ? "◧ Single view" : "◫ Split view"}
          </button>
          <button className="btn" onClick={() => void openWindow()} title="Open another Omnex window">
            ⧉ New window
          </button>
        </div>
        {notice && (
          <div className="alert" role="status" onClick={() => setNotice(null)}>
            {notice} <span className="muted">(click to dismiss)</span>
          </div>
        )}
        <div className={"panes panes-" + panes.length}>
          {panes.map((p, i) => (
            <ChatPane
              key={p.key}
              label={panes.length > 1 ? (i === 0 ? "Left" : "Right") : ""}
              conversationId={p.conversationId}
              conversations={conversations}
              providers={providers}
              defaultModel={p.defaultModel}
              focused={panes.length > 1 && focused === i}
              onFocus={() => setFocused(i)}
              onSelect={(id) => setPaneConversation(i, id)}
              onClose={
                panes.length > 1
                  ? () => {
                      setPanes((ps) => ps.filter((_, j) => j !== i));
                      setFocused(0);
                    }
                  : undefined
              }
            />
          ))}
        </div>
      </div>

      {confirm && (
        <ConfirmDialog
          title={confirm.kind === "one" ? "Delete conversation?" : "Delete all conversations?"}
          body={
            confirm.kind === "one"
              ? `"${confirm.conv.title}" and its ${confirm.conv.messageCount} messages will be permanently deleted. This cannot be undone.`
              : `All ${conversations.length} conversations and their messages will be permanently deleted. This cannot be undone.`
          }
          confirmLabel="Delete"
          danger
          onConfirm={() => void doDelete()}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}
