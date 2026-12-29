// Local AI skills settings (kept in Omnex's settings, so the Rust side reads them too) and the weekly picks.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api } from "../../lib/api";
import { KNOWN, SK, weeklyDue } from "../../lib/localSkillsLogic";
import { SKILLS_OPEN_KEY } from "./ChatSkills";

type Opt = { key: string; label: string; def: string; options: [string, string][]; hint: string };

const OPTS: Opt[] = [
  { key: SK.on, label: "Local models use skills", def: "1", options: [["1", "On"], ["0", "Off"]], hint: "AI Chat, the companion, the Code page's Home sessions and Automation." },
  { key: SK.trigger, label: "When a skill is used", def: "auto", options: [["auto", "Automatic, with Stop (shows “Using skill: X”)"], ["ask", "Only when I ask (/skill-name)"], ["full", "Fully automatic"]], hint: "/skill-name always uses that skill." },
  { key: SK.scripts, label: "Scripts", def: "ask", options: [["ask", "Ask first, in a safe work folder"], ["trusted", "Trusted skills run freely"]], hint: "Untrusted skills always ask. Commands that point outside the work folder always ask." },
  { key: SK.progress, label: "Progress while a skill works", def: "card", options: [["card", "Steps card + CRT Bot's %"], ["chat", "In the chat only"], ["jobs", "Jobs list only"]], hint: "" },
  { key: SK.memory, label: "Skill memory", def: "skill", options: [["skill", "Each skill keeps its own notes"], ["omnex", "Use Omnex's main memory"]], hint: "A skill's own notes can be viewed and cleared on its card." },
  { key: SK.share, label: "Sharing your own skills", def: "private", options: [["private", "Keep private"], ["export", "Export only (folder or zip)"], ["github", "Publish to my GitHub (asks every time)"]], hint: "" },
  { key: SK.offers, label: "Smart offers", def: "1", options: [["1", "Suggest skills gently (a few a day)"], ["0", "Off"]], hint: "The companion and AI Chat may suggest a skill that fits." },
  { key: SK.code, label: "Code page Home sessions", def: "1", options: [["1", "Get the skills"], ["0", "Don't"]], hint: "Copied into the Home AI's own Claude Code folder when a Home session starts." },
  { key: SK.cloud, label: "Too heavy for the local model", def: "0", options: [["0", "Stay local"], ["1", "Offer “hand to Claude Code” (cloud)"]], hint: "" },
];

export function LocalSkillsSettings(props: { onShare: (v: string) => void }) {
  const [s, setS] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(false);
  useEffect(() => {
    void api.settingsAll().then(setS).catch(() => {});
  }, []);
  const set = (k: string, v: string) => {
    setS((x) => ({ ...x, [k]: v }));
    void api.settingsSet(k, v);
    if (k === SK.share) props.onShare(v);
  };
  return (
    <section className="card">
      <div className="row"><strong className="grow">Settings</strong><button className="btn btn-sm btn-ghost" onClick={() => setOpen((o) => !o)} aria-expanded={open}>{open ? "Hide" : "Show"}</button></div>
      {open && (
        <div className="lsk-settings">
          {OPTS.map((o) => (
            <label key={o.key}>
              {o.label}
              <select className="input" value={s[o.key] || o.def} onChange={(e) => set(o.key, e.target.value)}>
                {o.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              {o.hint && <span className="muted small">{o.hint}</span>}
            </label>
          ))}
        </div>
      )}
      <WeeklyPicks />
    </section>
  );
}

type Pick = { name: string; description: string; githubUrl: string };
const PICKS_KEY = "omnex.localSkills.picks";
const TOPICS = ["summarize", "writing", "productivity", "documents", "research", "notes", "email", "planning"];

/** A few store skills a week (one skillsmp.com search a week; Omnex's known list when offline). */
function WeeklyPicks() {
  const [picks, setPicks] = useState<Pick[]>([]);
  useEffect(() => {
    const saved = JSON.parse(localStorage.getItem(PICKS_KEY) ?? "null") as { at: number; list: Pick[] } | null;
    if (saved && !weeklyDue(saved.at, Date.now())) return setPicks(saved.list);
    const topic = TOPICS[Math.floor(Date.now() / (7 * 864e5)) % TOPICS.length];
    void invoke<{ skills: Pick[] }>("skills_search", { query: topic, category: "", sort: "stars", page: 1 })
      .then((r) => r.skills.slice(0, 4))
      .catch(() => KNOWN.slice(0, 4).map((k) => ({ name: k.name, description: `From Anthropic's skills: ${k.words.join(", ")}`, githubUrl: k.url })))
      .then((list) => { setPicks(list); localStorage.setItem(PICKS_KEY, JSON.stringify({ at: Date.now(), list })); });
  }, []);
  if (!picks.length) return null;
  return (
    <div className="lsk-editor">
      <span className="muted small">This week's picks from the store</span>
      <div className="row chip-row">
        {picks.map((p) => <button key={p.githubUrl} className="chip" title={p.description} onClick={() => { sessionStorage.setItem(SKILLS_OPEN_KEY, p.githubUrl); window.dispatchEvent(new CustomEvent("omnex:skills-open")); }}>{p.name}</button>)}
      </div>
    </div>
  );
}
