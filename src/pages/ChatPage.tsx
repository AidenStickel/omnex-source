import { aiLook } from "../lib/aiColors";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  NAVIGATE,
} from "../lib/api";
import { useSettings } from "../lib/settings";
import { isPillTheme } from "../lib/themes";
import type { Layout } from "../lib/layout";
import { BentoTiles } from "../components/BentoTiles";
import { setActiveConversation, setSharedModel, useChatShared } from "../lib/chatShared";
import { center, type ProviderUsage } from "../lib/api";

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

/** Today / Yesterday / Previous 7 days / Earlier, like the Claude and ChatGPT apps. */
/** Day groups of the chat list; Clean Slate (`two`) has just Today and Earlier, like its example. */
function groupOf(ms: number, two = false): string {
  const d0 = new Date().setHours(0, 0, 0, 0);
  if (ms >= d0) return "Today";
  if (two) return "Earlier";
  if (ms >= d0 - 86_400_000) return "Yesterday";
  if (ms >= d0 - 7 * 86_400_000) return "Previous 7 days";
  if (ms >= d0 - 30 * 86_400_000) return "Previous 30 days";
  return "Earlier";
}
const goPage = (p: string) => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: p }));
const PIN_KEY = "omnex.pinnedChats";
const PANEL_KEY = "omnex.chatPanel";
function readPins(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(PIN_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}
/** 5.6.10 new look: each chat shows a colored avatar for its AI (slim-rail design). */
function shortAgo(ms: number) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  if (m < 1440) return `${Math.round(m / 60)}h`;
  if (m < 2880) return "Yesterday";
  return new Date(ms).toLocaleDateString(undefined, m < 7 * 1440 ? { weekday: "short" } : { month: "short", day: "numeric" });
}
function untilText(ms: number) {
  const d = ms - Date.now();
  const h = Math.floor(Math.ceil(d / 60_000) / 60), m = Math.max(1, Math.ceil(d / 60_000) % 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

import { ChatToolbar, WorkPanel } from "../components/ChatWorkbench";
import { panelFor, rememberPanel, type PanelId } from "../lib/workbench";
import { ContinueDialog, OPEN_HANDOFF } from "../components/ContinueDialog";
import { PREFILL_COMPOSER } from "../components/MissionControl";
import { OrganizeDialog } from "./HistoryPage";
import { invoke } from "@tauri-apps/api/core";
import { SidePanel } from "../components/code/SidePanel";
import { Ico } from "../components/code/Ico";
import { SyncBadge, SyncNowButton, syncSource } from "../components/LiveSync";
import { TOGGLE_SIDE_PANEL } from "../lib/shellEvents";
import "../code.css";
import "../code2.css";
import "../pills-homechat.css";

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
  const [confirm, setConfirm] = useState<{ kind: "one"; conv: Conversation } | { kind: "all" } | { kind: "many"; ids: string[] } | null>(null);
  // 5.7 (N52): select several chats (click, Shift-click for a range, Select all) and delete them together.
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const lastPick = useRef<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [pins, setPins] = useState<string[]>(readPins);
  const togglePin = (id: string) =>
    setPins((p) => {
      const next = p.includes(id) ? p.filter((x) => x !== id) : [id, ...p].slice(0, 12);
      try {
        localStorage.setItem(PIN_KEY, JSON.stringify(next));
      } catch {
        /* storage unavailable */
      }
      return next;
    });
  // 5.7 toolbar: one right-hand panel at a time (Terminal, Changes, Browser, Files or Chat details), remembered per chat.
  const pillsOn = isPillTheme(settings.theme);
  const [panel, setPanel] = useState<PanelId | null>(() => panelFor(null, pillsOn ? null : "details"));
  const [termMounted, setTermMounted] = useState(false);
  const [railHidden, setRailHidden] = useState(() => {
    try {
      return localStorage.getItem(PANEL_KEY + ".rail") === "hidden";
    } catch {
      return false;
    }
  });
  const toggleRail = () =>
    setRailHidden((h) => {
      try {
        localStorage.setItem(PANEL_KEY + ".rail", h ? "shown" : "hidden");
      } catch {
        /* storage unavailable */
      }
      return !h;
    });
  const [meter, setMeter] = useState<ProviderUsage[]>([]);
  useEffect(() => {
    const load = () => void center.usageMeter().then((u) => setMeter(Array.isArray(u) ? u : [])).catch(() => {});
    load();
    const t = window.setInterval(load, 60_000);
    return () => window.clearInterval(t);
  }, []);
  const searchRef = useRef<HTMLInputElement>(null);
  const [handoff, setHandoff] = useState(false);
  // 5.9 (N92): folder filter and the Folder & tags dialog.
  const [folderView, setFolderView] = useState("");
  const [organizing, setOrganizing] = useState<Conversation | null>(null);
  const folders = useMemo(() => Array.from(new Set(conversations.map((c) => c.folder ?? "").filter(Boolean))).sort(), [conversations]);
  useEffect(() => {
    const open = () => setHandoff(true);
    window.addEventListener(OPEN_HANDOFF, open);
    return () => window.removeEventListener(OPEN_HANDOFF, open);
  }, []);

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
  useEffect(() => setPanel(panelFor(focusedConversation, pillsOn ? null : "details")), [focusedConversation, pillsOn]);
  const togglePanel = (p: PanelId) => {
    const next = panel === p ? null : p;
    if (next === "terminal") setTermMounted(true);
    setPanel(next);
    rememberPanel(focusedConversation, next);
  };
  const togglePanelRef = useRef(togglePanel);
  togglePanelRef.current = togglePanel;
  const toggleRailRef = useRef(toggleRail);
  toggleRailRef.current = toggleRail;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const host = document.querySelector(".chat-host");
      if (!host || (host as HTMLElement).offsetParent === null || !e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const p: PanelId | null = !e.shiftKey && (k === "`" || e.code === "Backquote") ? "terminal" : e.shiftKey && k === "g" ? "changes" : e.shiftKey && k === "o" ? "browser" : e.shiftKey && k === "e" ? "files" : null;
      if (p) { e.preventDefault(); togglePanelRef.current(p); }
      else if (e.shiftKey && k === "l") { e.preventDefault(); toggleRailRef.current(); }
    };
    window.addEventListener("keydown", key);
    // 5.12: Ctrl+B (from App) hides or shows the side panel.
    const side = () => toggleRailRef.current();
    window.addEventListener(TOGGLE_SIDE_PANEL, side);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener(TOGGLE_SIDE_PANEL, side);
    };
  }, []);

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
    () =>
      [...(active === ALL ? conversations : conversations.filter((c) => c.projectId === active))]
        // 5.9 (N92/N63): archived chats live in History; a folder filter narrows the list.
        .filter((c) => !c.archived && (folderView === "" || (c.folder ?? "") === folderView))
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [conversations, active, folderView],
  );

  const setPaneConversation = (idx: number, id: string | null) =>
    setPanes((ps) => ps.map((p, i) => (i === idx ? { ...p, conversationId: id } : p)));

  const newConversation = (providerId: string, model: string) =>
    workspaces.conversationCreateIn(providerId, model, active === ALL ? "default" : active);

  function toggleSplit() {
    if (panes.length === 1) {
      setPanes((ps) => [...ps, { key: Date.now(), conversationId: null, defaultModel: DEFAULT_MODEL }]);
      setFocused(1);
    } else {
      setPanes((ps) => [ps[focused] ?? ps[0]]);
      setFocused(0);
    }
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // 5.12: only while AI Chat itself is showing (not on other pages, Multi-AI or Images).
      const host = document.querySelector(".chat-body") ?? document.querySelector(".chat-host");
      if (!host || (host as HTMLElement).offsetParent === null) return;
      if (e.ctrlKey && e.key === "\\") {
        e.preventDefault();
        toggleSplit();
      }
      if (e.ctrlKey && !e.shiftKey && !e.altKey) {
        if (e.key.toLowerCase() === "n") {
          e.preventDefault();
          setPaneConversation(focused, null);
        }
        // 5.9: Ctrl K opens the command palette everywhere (it searches chats too).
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

  /** Click toggles one chat; Shift-click selects the range from the last one picked. */
  function pick(id: string, range: boolean) {
    setSel((cur) => {
      const next = new Set(cur);
      const ids = visible.map((c) => c.id);
      const a = lastPick.current ? ids.indexOf(lastPick.current) : -1;
      const b = ids.indexOf(id);
      if (range && a >= 0 && b >= 0) { for (const x of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(x); }
      else if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
    lastPick.current = id;
  }

  async function doDelete() {
    if (!confirm) return;
    try {
      if (confirm.kind === "one") {
        await api.conversationDelete(confirm.conv.id);
        await notifyConversationsChanged({ deletedIds: [confirm.conv.id] });
        setNotice(`Deleted "${confirm.conv.title}".`);
      } else if (confirm.kind === "many") {
        for (const id of confirm.ids) await api.conversationDelete(id);
        await notifyConversationsChanged({ deletedIds: confirm.ids });
        setNotice(`Deleted ${confirm.ids.length} conversation${confirm.ids.length === 1 ? "" : "s"}.`);
        setSel(new Set());
        setSelecting(false);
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

  const toolbarOn = !secondaryWindow && (layout === "sidebar" || layout === "rail");
  const showSide = toolbarOn && panel !== null;
  const ownPanel = toolbarOn;
  const focusedProject = conversations.find((c) => c.id === focusedConversation)?.projectId ?? (active === ALL ? "default" : active);
  const limitedNow = meter.filter((u) => u.limit && u.limit.resetAt > Date.now()).sort((a, b) => a.limit!.resetAt - b.limit!.resetAt);
  const busiest = [...meter].sort((a, b) => b.requestsToday - a.requestsToday)[0];
  const pinned = pins.map((id) => conversations.find((c) => c.id === id)).filter((c): c is Conversation => !!c);
  const projectName = (id: string | undefined) => projects.find((p) => p.id === id)?.name;
  const headerExtra = (
    <>
      <button className="btn btn-ghost" onClick={toggleSplit} title="Ask another AI side by side (Ctrl+\\)">⇉ {panes.length > 1 ? "Single view" : "Ask another AI"}</button>
      {toolbarOn ? (
        <ChatToolbar
          railHidden={railHidden}
          onToggleRail={toggleRail}
          panel={panel}
          onPanel={togglePanel}
          more={[
            { label: "Compare AIs (2–5 with a judge)", onClick: () => goPage("multi") },
            { label: "Open another Omnex window", onClick: () => void openWindow() },
            { label: "Continue where you left off", onClick: () => setHandoff(true) },
            ...(panel ? [{ label: "Close the side panel", onClick: () => togglePanel(panel) }] : []),
          ]}
        />
      ) : (
        <>
          {!secondaryWindow && <button className="btn btn-ghost" onClick={() => goPage("multi")} title="Compare 2–5 AIs with a judge">Compare AIs</button>}
          <button className="btn btn-ghost" onClick={() => void openWindow()} title="Open another Omnex window" aria-label="New window">⧉</button>
        </>
      )}
    </>
  );
  // 5.10 (N156): the chat list, shown in the shared side panel (Claude look: Pinned, then Recents).
  // 5.6.10: search sits at the very top of the chat list (owner).
  const searchBox = (
          <label className="cl-item cl-search-item cl-search-top">
            <span aria-hidden>⌕</span>
            <input ref={searchRef} className="cl-search" placeholder="Search chats" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Search chats and messages" />
            {filter ? <button className="link-btn" onClick={() => setFilter("")} aria-label="Clear search">✕</button> : <kbd>Ctrl K</kbd>}
          </label>
  );
  const listBody = (
    <>
          {hits === null && pinned.length > 0 && (
            <>
              <div className="cl-group cl-pinned-h">Pinned</div>
              <ul className="conv-items">
                {pinned.map((c) => (
                  <li key={c.id} className={"conv-item cl-pin" + (panes.some((p) => p.conversationId === c.id) ? " open" : "")}>
                    <button className="conv-open" onClick={() => setPaneConversation(focused, c.id)}><span className="conv-title">📌 {c.title}</span></button>
                    <button className="icon-btn" onClick={() => togglePin(c.id)} aria-label={`Unpin ${c.title}`} title="Unpin">✕</button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {hits === null && (
            <>
              <div className="cl-group cl-projects-h">Projects</div>
              <ul className="conv-items">
                {[...projects.map((p) => ({ id: p.id, name: p.name, count: p.conversationCount })), { id: ALL, name: "All projects", count: conversations.length }].map((p) => (
                  <li key={p.id} className={"conv-item cl-project" + (active === p.id ? " open" : "")}>
                    <button className="conv-open" onClick={() => void set("activeProject", p.id)} title={p.id === ALL ? "Show chats from every project" : "Show this project's chats; new chats are saved here"}>
                      <span className="conv-title"><span className="muted" aria-hidden>{active === p.id ? "▾" : "▸"}</span> {p.name}</span>
                    </button>
                    <span className="cl-count">{p.count}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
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
            <>
            {folders.length > 0 && (
              <div className="cl-folders" role="radiogroup" aria-label="Folder">
                <button role="radio" aria-checked={folderView === ""} className={folderView === "" ? "on" : ""} onClick={() => setFolderView("")}>All</button>
                {folders.map((f) => (
                  <button key={f} role="radio" aria-checked={folderView === f} className={folderView === f ? "on" : ""} onClick={() => setFolderView(f)}>📁 {f}</button>
                ))}
              </div>
            )}
            {visible.length > 0 && (
              <div className="cl-select-bar">
                {selecting ? (
                  <>
                    <button className="btn btn-ghost btn-sm" onClick={() => setSel(sel.size === visible.length ? new Set() : new Set(visible.map((c) => c.id)))}>{sel.size === visible.length ? "Select none" : "Select all"}</button>
                    <span className="grow" />
                    <button className="btn btn-sm danger-text" disabled={!sel.size} onClick={() => setConfirm({ kind: "many", ids: [...sel] })}>Delete{sel.size ? ` ${sel.size}` : ""}</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => { setSelecting(false); setSel(new Set()); }}>Cancel</button>
                  </>
                ) : (
                  <>
                    <button className="btn btn-ghost btn-sm" onClick={() => setSelecting(true)} title="Select several chats to delete them together">☑ Select</button>
                    <SyncNowButton compact onDone={reload} />
                  </>
                )}
              </div>
            )}
            <div className="cl-group cl-recents-h">Recents</div>
          <ul className={"conv-items" + (selecting ? " selecting" : "")}>
              {visible.length === 0 && <li className="muted conv-empty">No conversations yet.</li>}
              {visible.map((c, idx) => {
                const openIn = panes.findIndex((p) => p.conversationId === c.id);
                const group = groupOf(c.updatedAt, pillsOn);
                const head = idx === 0 || groupOf(visible[idx - 1].updatedAt, pillsOn) !== group;
                return (
                  <Fragment key={c.id}>
                  {head && <li className="cl-group" aria-hidden>{group}</li>}
                  <li className={"conv-item" + (openIn >= 0 ? " open" : "") + (sel.has(c.id) ? " picked" : "")}>
                    {selecting && <input type="checkbox" className="conv-check" checked={sel.has(c.id)} onChange={() => {}} onClick={(e) => pick(c.id, e.shiftKey)} aria-label={`Select ${c.title}`} />}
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
                        onClick={(e) => (selecting ? pick(c.id, e.shiftKey) : setPaneConversation(focused, c.id))}
                        onDoubleClick={() => setRenaming({ id: c.id, title: c.title })}
                        title="Open (double-click to rename)"
                      >
                        <span className="conv-av" style={{ background: aiLook(c.providerId)[1] }} aria-hidden>{aiLook(c.providerId)[0]}</span>
                        <span className="conv-text">
                          <span className="conv-title">{c.title}</span>
                          <span className="conv-sub">
                            {syncSource(c) ? <SyncBadge conv={c} /> : c.model}
                            {c.folder ? ` · 📁 ${c.folder}` : ""}
                            {(c.tags ?? []).slice(0, 2).map((t) => ` #${t}`).join("")}
                            {panes.length > 1 && openIn >= 0 && ` · ${openIn === 0 ? "Left" : "Right"}`}
                          </span>
                        </span>
                        <span className="conv-when" title={`${c.messageCount} messages · ${ago(c.updatedAt)}`}>{shortAgo(c.updatedAt)}</span>
                      </button>
                    )}
                    <button className="icon-btn" onClick={() => togglePin(c.id)} aria-label={`${pins.includes(c.id) ? "Unpin" : "Pin"} ${c.title}`} title={pins.includes(c.id) ? "Unpin" : "Pin to the top"}>
                      📌
                    </button>
                    <button className="icon-btn" onClick={() => setOrganizing(c)} aria-label={`Folder and tags for ${c.title}`} title="Folder and tags">📁</button>
                    <button className="icon-btn" onClick={() => void invoke("conversation_organize", { id: c.id, folder: null, tags: null, archived: true }).then(() => reload())} aria-label={`Archive ${c.title}`} title="Archive (find it in History)">🗄</button>
                    <button
                      className="icon-btn danger"
                      onClick={() => setConfirm({ kind: "one", conv: c })}
                      aria-label={`Delete ${c.title}`}
                      title="Delete conversation"
                    >
                      🗑
                    </button>
                  </li>
                  </Fragment>
                );
              })}
            </ul>
            </>
          )}
          {conversations.length > 0 && settings.advancedMode && (
            <button className="btn btn-ghost btn-sm danger-text cl-delete-all" onClick={() => setConfirm({ kind: "all" })}>
              Delete all conversations
            </button>
          )}
    </>
  );
  const usageButton = (
    <>
          {!secondaryWindow && (
            <button className="cl-usage" onClick={() => goPage("usage")} title="Limits & resets">
              <span className={"cl-dot " + (limitedNow.length ? "tone-warn" : "tone-ok")} aria-hidden>●</span>
              <span className="grow ell">{limitedNow[0] ? `${limitedNow[0].label.replace(/ \(your subscription\)/i, "")} out of usage` : busiest?.requestsToday ? `${busiest.label.replace(/ \(your subscription\)/i, "")} · ${busiest.requestsToday} today` : "Every AI available"}</span>
              <span className="muted small">{limitedNow[0] ? untilText(limitedNow[0].limit!.resetAt) : "→"}</span>
            </button>
          )}
    </>
  );
  return (
    <div className={"chat-layout" + (ownPanel ? " own-panel" : "") + (layout === "topbar" ? " bento-grid" : "") + (showSide ? " with-side side-" + panel : "") + (toolbarOn && railHidden ? " rail-hidden" : "")}>
      {layout === "topbar" && (
        <BentoTiles
          modelKey={bentoModel}
          onModelKey={setBentoModel}
          conversations={visible}
          activeId={panes[focused]?.conversationId ?? null}
          onOpen={(id) => setPaneConversation(focused, id)}
        />
      )}
      {ownPanel ? (
        <SidePanel
          page="chat"
          className="chat-panel"
          actions={
            <>
              <button className="cx-row-a" onClick={() => setPaneConversation(focused, null)}><Ico n="plus" /><span>New chat</span><kbd>Ctrl N</kbd></button>
              <button className="cx-row-a" onClick={() => setHandoff(true)} title="Continue a chat from Claude Code, Codex, Claude or ChatGPT"><Ico n="refresh" /><span>Continue where you left off</span></button>
              <button className="cx-row-a" onClick={() => goPage("multi")}><Ico n="split" /><span>Compare AIs</span></button>
              <button className="cx-row-a" onClick={() => goPage("images")}><Ico n="spark" /><span>Images</span></button>
            </>
          }
          footer={<div className="cx-chatfoot">{usageButton}</div>}
        >
          <div className="cx-chatsearch">{searchBox}</div>
          <div className="cx-chatlist">{listBody}</div>
          <button className="cx-crow cx-viewall" onClick={() => goPage("history")}><span>View all</span><Ico n="chevR" s={13} /></button>
        </SidePanel>
      ) : (
      <aside className="conv-list" aria-label="Conversations">
        {searchBox}
        <nav className="cl-menu" aria-label="Chat menu">
          <button className="cl-item cl-new" onClick={() => setPaneConversation(focused, null)}>
            <span aria-hidden>✎</span><span className="grow">New chat</span><kbd>Ctrl N</kbd>
          </button>
          {!secondaryWindow && (
            <button className="cl-item cl-continue" onClick={() => setHandoff(true)} title="Continue a chat from Claude Code, Codex, Claude or ChatGPT">
              <span aria-hidden>↺</span><span className="grow">Continue where you left off</span>
            </button>
          )}
          {!secondaryWindow && (
            <>
              <button className="cl-item" onClick={() => goPage("multi")}><span aria-hidden>⇉</span><span className="grow">Multi-AI compare</span></button>
              <button className="cl-item" onClick={() => goPage("images")}><span aria-hidden>🖼</span><span className="grow">Images</span></button>
              <button className="cl-item" onClick={() => goPage("documents")}><span aria-hidden>◫</span><span className="grow">Outputs & files</span></button>
            </>
          )}
        </nav>
        <div className="cl-scroll">
          {listBody}
        </div>
        {usageButton}
      </aside>
      )}

      <div className="chat-main">
        <div className="toolbar" hidden={panes.length === 1}>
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
              focused={panes.length > 1 ? focused === i : true}
              onFocus={() => setFocused(i)}
              onSelect={(id) => setPaneConversation(i, id)}
              newConversation={newConversation}
              modelKey={liftedModel && i === 0 ? liftedModel[0] : undefined}
              onModelKeyChange={liftedModel && i === 0 ? liftedModel[1] : undefined}
              sendBoth={panes.length > 1 && sendBoth}
              onToggleSendBoth={panes.length > 1 ? () => setSendBoth((s) => !s) : undefined}
              projectName={projectName(conversations.find((c) => c.id === p.conversationId)?.projectId ?? (active === ALL ? "default" : active))}
              headerExtra={panes.length === 1 || i === panes.length - 1 ? headerExtra : undefined}
              compactHeader={pillsOn}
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

      {organizing && <OrganizeDialog conv={organizing} onClose={() => setOrganizing(null)} onSaved={() => void reload()} />}
      {handoff && (
        <ContinueDialog
          onClose={() => setHandoff(false)}
          onContinue={(text, title) => {
            setHandoff(false);
            setPaneConversation(focused, null);
            window.setTimeout(() => window.dispatchEvent(new CustomEvent(PREFILL_COMPOSER, { detail: text })), 120);
            setNotice(`Context from "${title}" is in the message box. Check it, pick an AI and send.`);
          }}
        />
      )}
      {toolbarOn && (panel || termMounted) && (
        <div className="cw-slot" style={{ display: showSide ? "contents" : "none" }}>
          <WorkPanel panel={panel ?? "terminal"} onClose={() => panel && togglePanel(panel)} conversationId={focusedConversation} projectId={focusedProject} projectName={projectName(focusedProject)} mountedTerminal={termMounted} />
        </div>
      )}

      {confirm && (
        <ConfirmDialog
          title={confirm.kind === "one" ? "Delete conversation?" : confirm.kind === "many" ? `Delete ${confirm.ids.length} conversations?` : "Delete all conversations?"}
          body={
            confirm.kind === "many"
              ? `${confirm.ids.map((id) => conversations.find((c) => c.id === id)?.title ?? "Untitled").slice(0, 5).map((t) => `"${t}"`).join(", ")}${confirm.ids.length > 5 ? ` and ${confirm.ids.length - 5} more` : ""} will be permanently deleted with their messages. This cannot be undone.`
              : confirm.kind === "one"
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
