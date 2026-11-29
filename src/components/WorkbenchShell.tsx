// Workbench (layout design #22): an IDE-style shell. A menu bar with the model
// picker in the middle, an explorer (conversations + projects) on the left,
// chat tabs above the content, navigation as bottom-panel tabs above the
// automation output and usage bar, and a status bar along the very bottom.
// Every part renders as its own grid area of `.app.layout-ide`.

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { NotifyButtons } from "./NotifyButtons";
import {
  api,
  center,
  countdown,
  onConversationsChanged,
  onProjectsChanged,
  requestOpenConversation,
  workspaces,
  type Conversation,
  type Project,
} from "../lib/api";
import { closeTab, pruneTabs, setSharedModel, useChatShared } from "../lib/chatShared";
import { relTime } from "../lib/layout";
import { useProviders } from "../lib/providers";
import { useSettings } from "../lib/settings";
import { useShellStatus } from "../lib/shellStatus";
import { HexMark } from "./HexMark";
import { ModelPicker } from "./ModelPicker";
import { allNav, type NavProps, type Page } from "./Sidebar";

const PANEL_KEY = "omnex.workbench.panel";

function readPanelOpen(): boolean {
  try {
    return localStorage.getItem(PANEL_KEY) !== "0";
  } catch {
    return true;
  }
}

interface MenuItem {
  label: string;
  hint?: string;
  run?: () => void;
  disabled?: boolean;
}

function MenuBar({ menus }: { menus: { label: string; items: MenuItem[] }[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (open === null) return;
    const down = (e: MouseEvent) => {
      if (!bar.current?.contains(e.target as Node)) setOpen(null);
    };
    document.addEventListener("mousedown", down);
    // Focus the first item when a menu opens.
    window.setTimeout(() => bar.current?.querySelector<HTMLButtonElement>(".wb-menu-pop button:not(:disabled)")?.focus(), 0);
    return () => document.removeEventListener("mousedown", down);
  }, [open]);

  function onKey(e: KeyboardEvent<HTMLDivElement>, idx: number) {
    const items = Array.from(bar.current?.querySelectorAll<HTMLButtonElement>(".wb-menu-pop button:not(:disabled)") ?? []);
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(null);
      buttons.current[idx]?.focus();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const d = e.key === "ArrowDown" ? 1 : -1;
      items[(i + d + items.length) % items.length]?.focus();
    } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const d = e.key === "ArrowRight" ? 1 : -1;
      setOpen((idx + d + menus.length) % menus.length);
    }
  }

  return (
    <div className="wb-menus" ref={bar}>
      {menus.map((m, idx) => (
        <div key={m.label} className="wb-menu" onKeyDown={(e) => open === idx && onKey(e, idx)}>
          <button
            ref={(el) => {
              buttons.current[idx] = el;
            }}
            className={"wb-menu-btn" + (open === idx ? " open" : "")}
            aria-haspopup="menu"
            aria-expanded={open === idx}
            onClick={() => setOpen((o) => (o === idx ? null : idx))}
            onMouseEnter={() => open !== null && setOpen(idx)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" && open !== idx) {
                e.preventDefault();
                setOpen(idx);
              }
            }}
          >
            {m.label}
          </button>
          {open === idx && (
            <div className="wb-menu-pop" role="menu" aria-label={m.label}>
              {m.items.map((it) => (
                <button
                  key={it.label}
                  role="menuitem"
                  disabled={it.disabled || !it.run}
                  onClick={() => {
                    setOpen(null);
                    it.run?.();
                  }}
                >
                  <span>{it.label}</span>
                  {it.hint && <kbd>{it.hint}</kbd>}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function hms(ms: number) {
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
}

export function WorkbenchShell(props: NavProps) {
  const { settings, set } = useSettings();
  const shared = useChatShared();
  const status = useShellStatus({ tasks: true });
  const { models } = useProviders();
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [panelOpen, setPanelOpen] = useState(readPanelOpen);
  const nav = allNav(props.devMode, props.advanced);
  const go = (p: Page) => props.onNavigate(p);

  useEffect(() => {
    const load = () =>
      api
        .conversations()
        .then((c) => {
          setConvs(c);
          pruneTabs(new Set(c.map((x) => x.id)));
        })
        .catch(() => {});
    const loadProjects = () => workspaces.projects().then(setProjects).catch(() => {});
    load();
    loadProjects();
    const un = onConversationsChanged(load).catch(() => null);
    const un2 = onProjectsChanged(loadProjects).catch(() => null);
    return () => {
      void un.then((f) => f?.());
      void un2.then((f) => f?.());
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(PANEL_KEY, panelOpen ? "1" : "0");
    } catch {
      /* storage unavailable */
    }
  }, [panelOpen]);

  const byId = useMemo(() => new Map(convs.map((c) => [c.id, c])), [convs]);
  const [pid, mid] = shared.modelKey.split("::");
  const modelLabel = models.get(pid)?.find((m) => m.id === mid)?.label ?? mid ?? "Model";

  const openConv = (id: string | null) => {
    go("chat");
    requestOpenConversation(id);
  };
  const focusPicker = () => document.querySelector<HTMLSelectElement>(".wb-menubar .model-picker")?.focus();
  const splitView = () => {
    go("chat");
    window.setTimeout(() => window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "\\", ctrlKey: true })), 60);
  };
  const edit = (cmd: string) => () => {
    // Standard editing commands on the focused field.
    document.execCommand(cmd);
  };

  const menus = [
    {
      label: "File",
      items: [
        { label: "New chat", run: () => openConv(null) },
        { label: "New window", run: () => void api.windowOpen().catch(() => {}) },
        { label: "Projects", run: () => go("projects") },
        { label: "Settings", run: () => go("settings") },
      ],
    },
    {
      label: "Edit",
      items: [
        { label: "Undo", hint: "Ctrl Z", run: edit("undo") },
        { label: "Redo", hint: "Ctrl Y", run: edit("redo") },
        { label: "Cut", hint: "Ctrl X", run: edit("cut") },
        { label: "Copy", hint: "Ctrl C", run: edit("copy") },
        { label: "Select all", hint: "Ctrl A", run: edit("selectAll") },
      ],
    },
    {
      label: "View",
      items: [
        { label: panelOpen ? "Hide bottom panel" : "Show bottom panel", run: () => setPanelOpen((o) => !o) },
        { label: "Split view", hint: "Ctrl \\", run: splitView },
        { label: "Full screen", hint: "F11", run: () => void center.fullscreen(null, false).catch(() => {}) },
        ...nav.slice(0, 9).map((n, i) => ({ label: n.label, hint: `Ctrl ${i + 1}`, run: () => go(n.id) })),
      ],
    },
    {
      label: "Chat",
      items: [
        { label: "New chat", run: () => openConv(null) },
        { label: "Switch model…", run: focusPicker },
        { label: "Automation queue", run: () => go("automation") },
        { label: props.offline ? "Go online" : "Go offline (block cloud)", run: props.onToggleOffline },
      ],
    },
    {
      label: "Help",
      items: [
        { label: "What's New", run: () => go("whatsnew") },
        { label: `Omnex v${props.version || "dev"}` },
      ],
    },
  ];

  const tasks = [...status.tasks].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 8);
  const b = status.budget;
  const pct = b && b.limitUsd ? Math.min(100, Math.round((b.spentUsd / Math.max(0.0001, b.limitUsd)) * 100)) : null;
  const pageLabel = nav.find((n) => n.id === props.page);

  return (
    <>
      <header className="wb-menubar">
        <div className="wb-brand" title={`Omnex v${props.version}`}>
          <HexMark size={16} />
          <span>OMNEX</span>
        </div>
        <MenuBar menus={menus} />
        <div className="wb-model" title="Model for the chat (also in the status bar)">
          <span className="wb-model-dot" aria-hidden />
          <ModelPicker
            value={shared.modelKey}
            onChange={(v) => {
              setSharedModel(v);
              if (props.page !== "chat") go("chat");
            }}
          />
        </div>
        <div className="wb-right">
          <NotifyButtons />
          <button className="wb-icon" onClick={() => go("settings")} aria-label="Settings" title="Settings">
            ⚙
          </button>
        </div>
      </header>

      <aside className="wb-explorer" aria-label="Explorer">
        <div className="wb-section">
          <span>Conversations</span>
          <button className="wb-icon" onClick={() => openConv(null)} aria-label="New chat" title="New chat">
            +
          </button>
        </div>
        <ul className="wb-list">
          {convs.slice(0, 30).map((c) => {
            const on = props.page === "chat" && shared.activeConversationId === c.id;
            return (
              <li key={c.id}>
                <button className={"wb-conv" + (on ? " active" : "")} aria-current={on ? "true" : undefined} onClick={() => openConv(c.id)} title={c.title}>
                  <b>{c.title}</b>
                  <small>
                    {c.model} · {relTime(c.updatedAt)}
                  </small>
                </button>
              </li>
            );
          })}
          {convs.length === 0 && <li className="wb-empty">No conversations yet.</li>}
        </ul>
        <div className="wb-section">
          <span>Projects</span>
        </div>
        <ul className="wb-list">
          {projects.map((p) => {
            const isOpen = !!expanded[p.id];
            const children = convs.filter((c) => c.projectId === p.id);
            return (
              <li key={p.id}>
                <button
                  className={"wb-project" + (settings.activeProject === p.id ? " current" : "")}
                  aria-expanded={isOpen}
                  onClick={() => {
                    setExpanded((x) => ({ ...x, [p.id]: !isOpen }));
                    void set("activeProject", p.id);
                  }}
                  title={`${p.name}: ${p.conversationCount} chats, ${p.memoryCount} memories`}
                >
                  <span aria-hidden>{isOpen ? "▾" : "▸"}</span> {p.name}
                </button>
                {isOpen && (
                  <ul className="wb-list wb-sub">
                    {children.map((c) => (
                      <li key={c.id}>
                        <button className="wb-conv" onClick={() => openConv(c.id)} title={c.title}>
                          <b>{c.title}</b>
                        </button>
                      </li>
                    ))}
                    {children.length === 0 && <li className="wb-empty">No chats.</li>}
                  </ul>
                )}
              </li>
            );
          })}
          {projects.length === 0 && <li className="wb-empty">No projects.</li>}
        </ul>
      </aside>

      <div className="wb-tabs" role="toolbar" aria-label="Open tabs">
        {props.page !== "chat" && pageLabel && (
          <span className="wb-tab active" aria-current="page">
            <span className="wb-tab-open">
              <span aria-hidden>{pageLabel.icon}</span> {pageLabel.label}
            </span>
          </span>
        )}
        {shared.openTabs.map((id) => {
          const c = byId.get(id);
          if (!c) return null;
          const on = props.page === "chat" && shared.activeConversationId === id;
          return (
            <span key={id} className={"wb-tab" + (on ? " active" : "")}>
              <button className="wb-tab-open" aria-current={on ? "page" : undefined} onClick={() => openConv(id)} title={c.title}>
                {on && <span aria-hidden>✦ </span>}
                {c.title}
              </button>
              <button className="wb-tab-close" aria-label={`Close tab ${c.title}`} title="Close tab" onClick={() => closeTab(id)}>
                ×
              </button>
            </span>
          );
        })}
        {props.page === "chat" && !shared.activeConversationId && (
          <span className="wb-tab active">
            <span className="wb-tab-open">✦ New conversation</span>
          </span>
        )}
        <button className="wb-tab-new" onClick={() => openConv(null)} aria-label="New chat tab" title="New chat">
          +
        </button>
      </div>

      <section className={"wb-panel" + (panelOpen ? "" : " collapsed")} aria-label="Panel">
        <div className="wb-ptabs">
          <nav className="wb-ptab-list" aria-label="Main">
            {nav.map((n, i) => (
              <button
                key={n.id}
                className={"wb-ptab" + (props.page === n.id ? " active" : "")}
                aria-current={props.page === n.id ? "page" : undefined}
                aria-label={n.label}
                title={i < 9 ? `${n.label} (Ctrl+${i + 1})` : n.label}
                onClick={() => go(n.id)}
              >
                {n.label}
                {n.id === "whatsnew" && props.hasUnreadNews && <span className="dot" aria-label="new" />}
              </button>
            ))}
          </nav>
          <button
            className="wb-icon"
            onClick={() => setPanelOpen((o) => !o)}
            aria-expanded={panelOpen}
            aria-label={panelOpen ? "Collapse panel" : "Expand panel"}
            title={panelOpen ? "Collapse panel" : "Expand panel"}
          >
            {panelOpen ? "▾" : "▴"}
          </button>
        </div>
        {panelOpen && (
          <div className="wb-pbody">
            <div className="wb-output">
              <div className="wb-k">Automation output</div>
              {tasks.length === 0 && <div className="wb-line muted">No automation tasks yet.</div>}
              {tasks.map((t) => (
                <button key={t.id} className="wb-line" onClick={() => go("automation")} title={t.statusNote ?? t.lastError ?? t.title}>
                  [{hms(t.updatedAt)}] {t.title} · {t.state.replace(/_/g, " ")}
                  {t.runAt > Date.now() ? ` · ${new Date(t.runAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}
                </button>
              ))}
            </div>
            <div className="wb-usage">
              <div className="wb-usage-head">
                <span>Monthly spend</span>
                <strong>{pct !== null ? `${pct}%` : b ? `$${b.spentUsd.toFixed(2)}` : "-"}</strong>
              </div>
              <div className="wb-bar" role="progressbar" aria-label="Monthly budget used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? 0}>
                <i style={{ width: `${pct ?? 0}%` }} />
              </div>
              <div className="wb-k2">
                {b ? (b.limitUsd ? `$${b.spentUsd.toFixed(2)} of $${b.limitUsd.toFixed(2)} budget` : `$${b.spentUsd.toFixed(2)} spent · no budget set`) : "Usage unavailable"}
              </div>
              <div className="wb-k2">{status.limitResetAt ? `${status.limitLabel} limit resets in ${countdown(status.limitResetAt)}` : "No usage limits active"}</div>
            </div>
          </div>
        )}
      </section>

      <footer className={"wb-status" + (props.offline ? " offline" : "")} aria-label="Status bar">
        <button onClick={() => go("settings")} title={status.sync.title}>
          <span aria-hidden>●</span> {status.sync.label}
        </button>
        <button
          role="switch"
          aria-checked={!props.offline}
          onClick={props.onToggleOffline}
          title={props.offline ? "Offline mode: cloud requests are blocked. Click to go online." : "Emergency offline switch: block all cloud requests"}
        >
          <span aria-hidden>{props.offline ? "⛔" : "◉"}</span> {props.offline ? "Offline" : "Online"}
        </button>
        <button onClick={() => (props.page === "chat" ? focusPicker() : go("chat"))} title="Model">
          <span aria-hidden>✦</span> {modelLabel}
        </button>
        <button onClick={() => go("automation")} title="Automation queue">
          <span aria-hidden>⟳</span> {status.queued} queued
        </button>
        {status.limitResetAt && (
          <button onClick={() => go("automation")} title={`${status.limitLabel} usage limit`}>
            limit {countdown(status.limitResetAt)}
          </button>
        )}
        <span className="wb-sp" />
        <button onClick={() => go("settings")} aria-label="Settings" title="Settings">
          ⚙
        </button>
      </footer>
    </>
  );
}
