// 5.9 (N63): Ctrl K. One box to jump to any page, open any chat, or run a command.
import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api, errorText, NAVIGATE, requestOpenConversation, type Conversation } from "../lib/api";
import { palettePages } from "../lib/hubs";
import { pillPalette } from "../lib/pillHubs";
import { isPillTheme } from "../lib/themes";
import { useSettings } from "../lib/settings";
import { toast } from "../lib/shellEvents";
import { OPEN_PALETTE, VOICE_LISTEN } from "../lib/voice/events";
import { kindLabel, type EverythingHit, type EverythingResult } from "../lib/everything";
import { openEverythingHit, searchEverythingFor } from "./EverythingSearch";
import { OPEN_TOUR } from "./Tour";
import { OPEN_FEEDBACK } from "./FeedbackDialog";

interface Item { id: string; label: string; hint: string; run: () => void }

const go = (page: string) => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: page }));
/** 5.12: a command's result (or error) as a toast. */
const report = (p: Promise<unknown>, done: string) => void p.then(() => toast(done)).catch((e) => toast("That didn't work", errorText(e)));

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
  const { settings, set } = useSettings();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [sel, setSel] = useState(0);
  const [found, setFound] = useState<EverythingHit[]>([]);
  const [skills, setSkills] = useState<{ name: string; description: string }[]>([]);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    // Voice control's "search for ..." opens the palette with the words filled in.
    const search = (e: Event) => {
      preset.current = String((e as CustomEvent<{ query?: string }>).detail?.query ?? "");
      setOpen(true);
    };
    window.addEventListener("keydown", key);
    window.addEventListener(OPEN_PALETTE, search);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener(OPEN_PALETTE, search);
    };
  }, []);
  const preset = useRef("");
  useEffect(() => {
    if (!open) return;
    setQ(preset.current);
    preset.current = "";
    setSel(0);
    api.conversations().then((c) => setConvs(c.filter((x) => !x.temporary))).catch(() => {});
    invoke<{ name: string; description: string }[]>("local_skills_list").then(setSkills).catch(() => {}); // local AI skills
    window.setTimeout(() => box.current?.focus(), 20);
  }, [open]);

  // N195: a few results from "Search everything" (chats, notes, files, documents, learned pages, Library).
  useEffect(() => {
    const t = q.trim();
    if (!open || t.length < 3) { setFound([]); return; }
    let live = true;
    const h = window.setTimeout(() => {
      invoke<EverythingResult>("search_everything", { query: t, kinds: null, limit: 6 }).then((r) => { if (live) setFound(r.hits); }).catch(() => { if (live) setFound([]); });
    }, 200);
    return () => { live = false; window.clearTimeout(h); };
  }, [q, open]);

  const items: Item[] = useMemo(() => {
    // 5.12: every page in this mode (one row each), including What's New, Roadmap, Multi-AI, Images and Developer tools.
    // N199: with seven places on, every page in either mode, named "Place: Page".
    // Pill Tabs: every page in either mode, named "Hub: Page" after the 9 hubs.
    const pills = isPillTheme(settings.theme);
    const pages: Item[] = (pills ? pillPalette(settings.devMode) : palettePages(settings.advancedMode, settings.devMode, settings.navPlaces)).map((p) => ({ id: `p:${p.id}`, label: p.label, hint: "Page", run: () => go(p.id) }));
    const commands: Item[] = [
      { id: "c:new", label: "New chat", hint: "Command", run: () => { go("chat"); window.setTimeout(() => requestOpenConversation(null), 120); } },
      { id: "c:voice", label: "Voice control: listen now", hint: "Command", run: () => window.dispatchEvent(new Event(VOICE_LISTEN)) },
      { id: "c:quick", label: "Quick entry (Ctrl+Alt+Space)", hint: "Command", run: () => void invoke("quick_open") },
      { id: "c:offline", label: "Turn offline mode on or off", hint: "Command", run: () => window.dispatchEvent(new CustomEvent("omnex:toggle-offline")) }, // 5.12 (CORE-03): App.tsx flips it; no round trip
      { id: "c:pause", label: "Pause all automation and agents", hint: "Command", run: () => report(invoke("automation_set", { enabled: false, dryRun: null }), "Automation paused") },
      { id: "c:stop", label: "Emergency stop", hint: "Command", run: () => report(invoke("automation_emergency_stop"), "Emergency stop: everything stopped") },
      { id: "c:mini", label: "Mini mode", hint: "Command", run: () => window.dispatchEvent(new CustomEvent("omnex:mini-mode")) },
      { id: "c:wallboard", label: "Open the wallboard (second screen)", hint: "Command", run: () => void invoke("wallboard_open") },
      { id: "c:report", label: "This week's report", hint: "Command", run: () => go("report") },
      { id: "c:sendfiles", label: "Send files to my phone", hint: "Command", run: () => void invoke("send_files_to_phone") },
      { id: "c:chatgpt", label: "ChatGPT (your plan, pictures)", hint: "Page", run: () => go("chatgpt") },
      // N199: every action from Ctrl+K: the menu layout, the mode, the tour and feedback.
      ...(pills ? [] : [{ id: "c:places", label: settings.navPlaces ? "Menu: back to the classic menu" : "Menu: seven places (new)", hint: "Command", run: () => void set("navPlaces", !settings.navPlaces) }]),
      { id: "c:advanced", label: settings.advancedMode ? "Simple mode (Ctrl+Shift+A)" : "Advanced mode (Ctrl+Shift+A)", hint: "Command", run: () => window.dispatchEvent(new Event("omnex:toggle-advanced")) },
      { id: "c:tour", label: "Take the tour (F1)", hint: "Command", run: () => window.dispatchEvent(new Event(OPEN_TOUR)) },
      { id: "c:feedback", label: "Report a bug or send feedback", hint: "Command", run: () => window.dispatchEvent(new Event(OPEN_FEEDBACK)) },
    ];
    const chats: Item[] = convs.slice(0, 400).map((c) => ({ id: `chat:${c.id}`, label: c.title, hint: c.archived ? "Archived chat" : "Chat", run: () => { go("chat"); window.setTimeout(() => requestOpenConversation(c.id), 120); } }));
    const sk: Item[] = skills.map((s) => ({ id: `skill:${s.name}`, label: `${s.name}: ${s.description.slice(0, 70)}`, hint: "Skill", run: () => { sessionStorage.setItem("omnex.skills.view", "local"); go("skills"); window.dispatchEvent(new Event("omnex:skills-open")); } }));
    const all = [...commands, ...pages, ...chats, ...sk];
    if (!q.trim()) return [...commands.slice(0, 4), ...pages.slice(0, 6), ...chats.slice(0, 6)];
    const matched = all.map((i) => ({ i, s: score(`${i.label} ${i.hint}`, q) })).filter((x) => x.s >= 0).sort((a, b) => b.s - a.s).slice(0, 30).map((x) => x.i);
    const t = q.trim();
    if (t.length < 2) return matched;
    const hits: Item[] = found.map((h) => ({ id: `f:${h.id}`, label: h.title || "(untitled)", hint: `${kindLabel(h.kind)} · found inside`, run: () => openEverythingHit(h) }));
    return [...matched, ...hits, { id: "c:everything", label: `Search everything for "${t}"`, hint: "Command", run: () => searchEverythingFor(t) }];
  }, [q, convs, found, skills, settings.advancedMode, settings.devMode, settings.navPlaces, settings.theme, set]);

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
