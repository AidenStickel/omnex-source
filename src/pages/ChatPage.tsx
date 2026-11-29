import { useCallback, useEffect, useMemo, useState } from "react";
import { ChatPane, DEFAULT_MODEL } from "../components/ChatPane";
import { ConfirmDialog } from "../components/ConfirmDialog";
import {
  api,
  errorText,
  notifyConversationsChanged,
  onConversationsChanged,
  onProjectsChanged,
  workspaces,
  type Conversation,
  type Project,
  type SearchHit,
  OPEN_CONVERSATION,
} from "../lib/api";
import { useSettings } from "../lib/settings";
import type { Layout } from "../lib/layout";
import { BentoTiles } from "../components/BentoTiles";
import { setActiveConversation, setSharedModel, useChatShared } from "../lib/chatShared";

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

const ALL = "__all__";

import { ChatSidePanel } from "../components/ChatSidePanel";

export function ChatPage({ secondaryWindow, layout = "sidebar" }: { secondaryWindow: boolean; layout?: Layout }) {
  const { settings, set } = useSettings();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const active = settings.activeProject || "default";
  const activeProject = projects.find((p) => p.id === active) ?? null;
  const projectDefault = activeProject?.defaultModel || DEFAULT_MODEL;
  const [panes, setPanes] = useState<PaneState[]>([{ key: 1, conversationId: null, defaultModel: DEFAULT_MODEL }]);
  const [focused, setFocused] = useState(0);
  const [sendBoth, setSendBoth] = useState(false);
  const [filter, setFilter] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [confirm, setConfirm] = useState<{ kind: "one"; conv: Conversation } | { kind: "all" } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);

  const reload = useCallback(() => {
    api.conversations().then(setConversations).catch((e) => setNotice(errorText(e)));
  }, []);
  const reloadProjects = useCallback(() => {
    workspaces.projects().then(setProjects).catch(() => {});
  }, []);

  useEffect(() => {
    reload();
    reloadProjects();
    const un = onConversationsChanged(() => reload());
    const un2 = onProjectsChanged(() => reloadProjects());
    return () => {
      void un.then((f) => f());
      void un2.then((f) => f());
    };
  }, [reload, reloadProjects]);

  // Command panel / Bento tiles ask to open a conversation (null = new chat).
  useEffect(() => {
    const h = (e: Event) => {
      const id = (e as CustomEvent<string | null>).detail ?? null;
      setPanes((ps) => ps.map((p, i) => (i === focused ? { ...p, conversationId: id } : p)));
    };
    window.addEventListener(OPEN_CONVERSATION, h);
    return () => window.removeEventListener(OPEN_CONVERSATION, h);
  }, [focused]);
  const [bentoModel, setBentoModel] = useState<string>(DEFAULT_MODEL);
  // Workbench: the menu-bar model picker drives the first pane; tabs follow the focused pane.
  const shared = useChatShared();
  const liftedModel: [string, (k: string) => void] | null =
    layout === "topbar" ? [bentoModel, setBentoModel] : layout === "ide" ? [shared.modelKey, setSharedModel] : null;
  const focusedConversation = panes[focused]?.conversationId ?? null;
  useEffect(() => setActiveConversation(focusedConversation), [focusedConversation]);

  // A deleted project falls back to General.
  useEffect(() => {
    if (projects.length && active !== ALL && !projects.some((p) => p.id === active)) void set("activeProject", "default");
  }, [projects, active, set]);

  // Universal chat history (48): full-text search across every message.
  useEffect(() => {
    const q = filter.trim();
    if (q.length < 2) {
      setHits(null);
      return;
    }
    const t = window.setTimeout(() => {
      workspaces
        .search(q, active === ALL ? null : active)
        .then(setHits)
        .catch(() => setHits([]));
    }, 200);
    return () => window.clearTimeout(t);
  }, [filter, active]);

  const visible = useMemo(
    () => (active === ALL ? conversations : conversations.filter((c) => c.projectId === active)),
    [conversations, active],
  );

  const setPaneConversation = (idx: number, id: string | null) =>
    setPanes((ps) => ps.map((p, i) => (i === idx ? { ...p, conversationId: id } : p)));

  const newConversation = (providerId: string, model: string) =>
    workspaces.conversationCreateIn(providerId, model, active === ALL ? "default" : active);

  function toggleSplit() {
    if (panes.length === 1) {
      setPanes((ps) => [...ps, { key: Date.now(), conversationId: null, defaultModel: "mock::mock-chatgpt-style" }]);
      setFocused(1);
    } else {
      setPanes((ps) => [ps[focused] ?? ps[0]]);
      setFocused(0);
    }
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === "\\") {
        e.preventDefault();
        toggleSplit();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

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

  async function branch(paneIdx: number, conversationId: string | null, messageId: string) {
    if (!conversationId) return;
    try {
      const id = await workspaces.branch(conversationId, messageId);
      await notifyConversationsChanged();
      setPaneConversation(paneIdx, id);
      setNotice("Branched: the new conversation continues from that message. The original is unchanged.");
    } catch (e) {
      setNotice(errorText(e));
    }
  }

  async function remember(conversationId: string | null, text: string) {
    const conv = conversations.find((c) => c.id === conversationId);
    const projectId = conv?.projectId ?? (active === ALL ? "default" : active);
    const content = text.length > 1000 ? text.slice(0, 1000) + "…" : text;
    try {
      await workspaces.memorySave({ projectId, kind: "note", content, access: "all", source: conversationId ? `conversation:${conversationId}` : null });
      setNotice("Saved to project memory. Edit or restrict it in Projects → Memory.");
    } catch (e) {
      setNotice(errorText(e));
    }
  }

  const showSide = settings.advancedMode && !secondaryWindow && (layout === "sidebar" || layout === "rail");
  return (
    <div className={"chat-layout" + (layout === "topbar" ? " bento-grid" : "") + (showSide ? " with-side" : "")}>
      {layout === "topbar" && (
        <BentoTiles
          modelKey={bentoModel}
          onModelKey={setBentoModel}
          conversations={visible}
          activeId={panes[focused]?.conversationId ?? null}
          onOpen={(id) => setPaneConversation(focused, id)}
        />
      )}
      <aside className="conv-list" aria-label="Conversations">
        <div className="conv-list-title">
          <span>{layout === "topbar" ? "Conversations" : "Chats"}</span>
          <button className="link-btn" onClick={() => setPaneConversation(focused, null)}>
            + New
          </button>
        </div>
        <div className="conv-list-head">
          <select
            className="select"
            value={active}
            onChange={(e) => void set("activeProject", e.target.value)}
            aria-label="Project"
            title="Project: new chats are created here"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                ▤ {p.name} ({p.conversationCount})
              </option>
            ))}
            <option value={ALL}>All projects</option>
          </select>
          <button className="btn btn-primary btn-block" onClick={() => setPaneConversation(focused, null)}>
            + New chat
          </button>
          <input
            className="input"
            placeholder="Search all messages"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            aria-label="Search messages"
          />
        </div>
        {hits !== null ? (
          <ul className="conv-items">
            {hits.length === 0 && <li className="muted conv-empty">No messages match.</li>}
            {hits.map((h) => (
              <li key={h.messageId} className="conv-item">
                <button className="conv-open" onClick={() => setPaneConversation(focused, h.conversationId)}>
                  <span className="conv-title">{h.conversationTitle}</span>
                  <span className="conv-sub snippet">
                    {h.role === "user" ? "You: " : ""}
                    {h.snippet}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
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
        )}
        {conversations.length > 0 && (
          <button className="btn btn-ghost btn-sm danger-text" onClick={() => setConfirm({ kind: "all" })}>
            Delete all conversations
          </button>
        )}
      </aside>

      <div className="chat-main">
        <div className="toolbar">
          <div className="toolbar-title">
            {secondaryWindow ? "AI Chat (extra window)" : "AI Chat"}
            {activeProject && active !== "default" && <span className="muted small"> · {activeProject.name}</span>}
            {activeProject?.offlineOnly && <span className="badge badge-local">offline project</span>}
          </div>
          <button className={"btn" + (panes.length > 1 ? " btn-active" : "")} onClick={toggleSplit} title="Ctrl+\">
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
              defaultModel={i === 0 ? projectDefault : p.defaultModel}
              focused={panes.length > 1 && focused === i}
              onFocus={() => setFocused(i)}
              onSelect={(id) => setPaneConversation(i, id)}
              newConversation={newConversation}
              modelKey={liftedModel && i === 0 ? liftedModel[0] : undefined}
              onModelKeyChange={liftedModel && i === 0 ? liftedModel[1] : undefined}
              sendBoth={panes.length > 1 && sendBoth}
              onToggleSendBoth={panes.length > 1 ? () => setSendBoth((s) => !s) : undefined}
              actions={{
                onBranch: (mid) => void branch(i, p.conversationId, mid),
                onRemember: (text) => void remember(p.conversationId, text),
              }}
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

      {showSide && <ChatSidePanel />}

      {confirm && (
        <ConfirmDialog
          title={confirm.kind === "one" ? "Delete conversation?" : "Delete all conversations?"}
          body={
            confirm.kind === "one"
              ? `"${confirm.conv.title}" and its ${confirm.conv.messageCount} messages will be permanently deleted. This cannot be undone.`
              : `All ${conversations.length} conversations in every project, and their messages, will be permanently deleted. This cannot be undone.`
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
