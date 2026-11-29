// Synthwave Command (#13): a persistent command panel replaces the sidebar.
// Ctrl+K search, a "Jump to" keycap grid, recent conversations and actions.

import { useEffect, useMemo, useRef, useState } from "react";
import { api, onConversationsChanged, requestOpenConversation, type Conversation } from "../lib/api";
import { relTime } from "../lib/layout";
import { HexMark } from "./HexMark";
import { NotifyButtons } from "./NotifyButtons";
import { allNav, type NavProps, type Page } from "./Sidebar";

interface Action {
  label: string;
  keys: string;
  run: () => void;
}

export function CommandPanel(props: NavProps) {
  const [query, setQuery] = useState("");
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const load = () => api.conversations().then(setConvs).catch(() => {});
    load();
    const un = onConversationsChanged(load);
    return () => {
      void un.then((f) => f());
    };
  }, []);

  // Ctrl+K focuses the command line; Ctrl+M jumps to the model picker.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey) return;
      if (e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      } else if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        switchModel();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const go = (p: Page) => props.onNavigate(p);
  const openConv = (id: string | null) => {
    go("chat");
    requestOpenConversation(id);
  };
  function switchModel() {
    go("chat");
    window.setTimeout(() => (document.querySelector(".pane.focused .model-picker, .pane .model-picker") as HTMLSelectElement | null)?.focus(), 60);
  }
  const actions: Action[] = [
    { label: "New chat", keys: "", run: () => openConv(null) },
    { label: "Switch model…", keys: "Ctrl M", run: switchModel },
    {
      label: "Open split view",
      keys: "Ctrl \\",
      run: () => {
        go("chat");
        window.setTimeout(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "\\", ctrlKey: true })), 60);
      },
    },
    { label: props.offline ? "Go online" : "Go offline (block cloud)", keys: "", run: props.onToggleOffline },
  ];
  const nav = allNav(props.devMode, props.advanced);

  // Command-line results: pages, conversations, actions.
  const results = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^>\s*/, "");
    if (!q) return [];
    const r: { label: string; hint: string; run: () => void }[] = [];
    nav.filter((n) => n.label.toLowerCase().includes(q)).forEach((n) => r.push({ label: n.label, hint: "page", run: () => go(n.id) }));
    actions.filter((a) => a.label.toLowerCase().includes(q)).forEach((a) => r.push({ label: a.label, hint: a.keys || "action", run: a.run }));
    convs
      .filter((c) => c.title.toLowerCase().includes(q))
      .slice(0, 8)
      .forEach((c) => r.push({ label: c.title, hint: relTime(c.updatedAt), run: () => openConv(c.id) }));
    return r;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, convs, props.devMode, props.offline]);

  useEffect(() => setSel(0), [query]);

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSel((s) => Math.min(s + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSel((s) => Math.max(s - 1, 0));
    } else if (e.key === "Enter" && results[sel]) {
      results[sel].run();
      setQuery("");
    } else if (e.key === "Escape") {
      setQuery("");
      input.current?.blur();
    }
  }

  return (
    <nav className="command-panel" aria-label="Command panel">
      <div className="cp-brand" title={`Omnex v${props.version}`}>
        <HexMark size={30} />
        <span>OMNEX</span>
        <NotifyButtons />
      </div>
      <label className="cp-search">
        <span className="cp-prompt" aria-hidden>
          ›
        </span>
        <input
          ref={input}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKey}
          placeholder="Type a command or search…"
          aria-label="Command"
        />
        <kbd>Ctrl K</kbd>
      </label>

      {query.trim() ? (
        <ul className="cp-results" role="listbox">
          {results.length === 0 && <li className="muted small">No matches.</li>}
          {results.map((r, i) => (
            <li key={r.label + i}>
              <button
                className={"cp-row" + (i === sel ? " active" : "")}
                role="option"
                aria-selected={i === sel}
                onMouseEnter={() => setSel(i)}
                onClick={() => {
                  r.run();
                  setQuery("");
                }}
              >
                <span>{r.label}</span>
                <small>{r.hint}</small>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <div className="cp-heading">Jump to</div>
          <div className="cp-keys">
            {nav.map((n, i) => (
              <button
                key={n.id}
                className={"cp-key" + (props.page === n.id ? " active" : "")}
                aria-current={props.page === n.id ? "page" : undefined}
                onClick={() => go(n.id)}
              >
                <span>
                  {n.label}
                  {n.id === "whatsnew" && props.hasUnreadNews && <span className="dot" aria-label="new" />}
                </span>
                {i < 9 && <kbd>{i + 1}</kbd>}
              </button>
            ))}
          </div>

          <div className="cp-heading">Recent conversations</div>
          <ul className="cp-recent">
            {convs.slice(0, 6).map((c) => (
              <li key={c.id}>
                <button className="cp-row" onClick={() => openConv(c.id)}>
                  <span className="conv-title">{c.title}</span>
                  <small>{relTime(c.updatedAt)}</small>
                </button>
              </li>
            ))}
            {convs.length === 0 && <li className="muted small">No conversations yet.</li>}
          </ul>

          <div className="cp-heading">Actions</div>
          <ul className="cp-recent">
            {actions.map((a) => (
              <li key={a.label}>
                <button className="cp-row" onClick={a.run}>
                  <span>{a.label}</span>
                  <small>{a.keys}</small>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </nav>
  );
}
