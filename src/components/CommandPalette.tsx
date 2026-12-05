// 5.9 (N63): Ctrl K. One box to jump to any page, open any chat, or run a command.
import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api, NAVIGATE, requestOpenConversation, type Conversation } from "../lib/api";
import { HUBS } from "../lib/hubs";

interface Item { id: string; label: string; hint: string; run: () => void }

const go = (page: string) => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: page }));

/** Simple fuzzy score: every typed word must appear; earlier and shorter matches rank higher. */
export function score(text: string, q: string): number {
  const t = text.toLowerCase();
  let s = 0;
  for (const w of q.toLowerCase().split(/\s+/).filter(Boolean)) {
    const i = t.indexOf(w);
    if (i < 0) return -1;
    s += 100 - Math.min(i, 90);
  }
  return s - t.length / 50;
}

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [sel, setSel] = useState(0);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    if (!open) return;
    setQ("");
    setSel(0);
    api.conversations().then((c) => setConvs(c.filter((x) => !x.temporary))).catch(() => {});
    window.setTimeout(() => box.current?.focus(), 20);
  }, [open]);

  const items: Item[] = useMemo(() => {
    const pages: Item[] = HUBS.flatMap((h) => (h.tabs ?? [{ id: h.id, label: h.label }]).map((t) => ({ id: `p:${t.id}`, label: t.label === h.label ? h.label : `${h.label}: ${t.label}`, hint: "Page", run: () => go(t.id) })));
    pages.push({ id: "p:settings", label: "Settings", hint: "Page", run: () => go("settings") });
    const commands: Item[] = [
      { id: "c:new", label: "New chat", hint: "Command", run: () => { go("chat"); window.setTimeout(() => requestOpenConversation(null), 120); } },
      { id: "c:quick", label: "Quick entry (Ctrl+Alt+Space)", hint: "Command", run: () => void invoke("quick_open") },
      { id: "c:offline", label: "Turn offline mode on or off", hint: "Command", run: () => window.dispatchEvent(new CustomEvent("omnex:toggle-offline")) }, // 5.12 (CORE-03): App.tsx flips it; no round trip
      { id: "c:pause", label: "Pause all automation and agents", hint: "Command", run: () => void invoke("automation_set", { enabled: false, dryRun: null }) },
      { id: "c:stop", label: "Emergency stop", hint: "Command", run: () => void invoke("automation_emergency_stop") },
      { id: "c:mini", label: "Mini mode", hint: "Command", run: () => window.dispatchEvent(new CustomEvent("omnex:mini-mode")) },
      { id: "c:wallboard", label: "Open the wallboard (second screen)", hint: "Command", run: () => void invoke("wallboard_open") },
      { id: "c:report", label: "This week's report", hint: "Command", run: () => go("report") },
      { id: "c:sendfiles", label: "Send files to my phone", hint: "Command", run: () => void invoke("send_files_to_phone") },
      { id: "c:chatgpt", label: "ChatGPT (your plan, pictures)", hint: "Page", run: () => go("chatgpt") },
    ];
    const chats: Item[] = convs.slice(0, 400).map((c) => ({ id: `chat:${c.id}`, label: c.title, hint: c.archived ? "Archived chat" : "Chat", run: () => { go("chat"); window.setTimeout(() => requestOpenConversation(c.id), 120); } }));
    const all = [...commands, ...pages, ...chats];
    if (!q.trim()) return [...commands.slice(0, 4), ...pages.slice(0, 6), ...chats.slice(0, 6)];
    return all.map((i) => ({ i, s: score(`${i.label} ${i.hint}`, q) })).filter((x) => x.s >= 0).sort((a, b) => b.s - a.s).slice(0, 30).map((x) => x.i);
  }, [q, convs]);

  if (!open) return null;
  const pick = (i: Item | undefined) => { if (!i) return; setOpen(false); i.run(); };
  return (
    <div className="modal-backdrop palette-backdrop" role="presentation" onMouseDown={() => setOpen(false)}>
      <div className="palette" role="dialog" aria-label="Command palette" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={box}
          className="palette-input"
          placeholder="Search pages, chats and commands…"
          value={q}
          onChange={(e) => { setQ(e.target.value); setSel(0); }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
            else if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(items.length - 1, s + 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
            else if (e.key === "Enter") { e.preventDefault(); pick(items[sel]); }
          }}
          aria-label="Search"
        />
        <ul className="palette-list" role="listbox">
          {items.map((i, n) => (
            <li key={i.id} role="option" aria-selected={n === sel} className={n === sel ? "on" : ""} onMouseEnter={() => setSel(n)} onMouseDown={() => pick(i)}>
              <span className="grow">{i.label}</span>
              <span className="muted small">{i.hint}</span>
            </li>
          ))}
          {items.length === 0 && <li className="muted small">Nothing matches.</li>}
        </ul>
      </div>
    </div>
  );
}
