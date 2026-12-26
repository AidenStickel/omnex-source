// AI Chat (local models): the composer's skills picker (which skills this chat may use, favorites first,
// search, "use now" = /skill-name), the live run cards for this chat, and the choices a run can need first
// (too heavy, missing programs) or a store skill that fits.
import { useEffect, useMemo, useState } from "react";
import "./localSkills.css";
import { api, NAVIGATE } from "../../lib/api";
import { INSTALLS_OPEN_KEY } from "../../lib/voice/events";
import { installItem, localModels, ls, SKILL_CHOICE, SKILL_RUN, type LocalSkill, type SkillChoiceDetail, type SkillRunDetail } from "../../lib/localSkills";
import { chatSkills, SK, sortAndFilter } from "../../lib/localSkillsLogic";
import { RunCard } from "./RunCard";

export const SKILLS_OPEN_KEY = "omnex.skills.open";
const go = (page: string) => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: page }));

export function SkillPicker(props: { conversationId: string | null; onUse: (name: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState<LocalSkill[]>([]);
  const [pick, setPick] = useState<string | undefined>(undefined);
  const [q, setQ] = useState("");
  const key = props.conversationId ? SK.chat(props.conversationId) : null;
  useEffect(() => {
    if (!open) return;
    void ls.list().then(setAll).catch(() => setAll([]));
    void api.settingsAll().then((s) => setPick(key ? s[key] : undefined)).catch(() => {});
  }, [open, key]);
  const usable = all.filter((s) => s.enabled && !s.blocked);
  const on = useMemo(() => new Set(chatSkills(usable, pick).map((s) => s.name)), [usable, pick]);
  const save = (next: string) => {
    setPick(next);
    if (key) void api.settingsSet(key, next);
  };
  const toggle = (name: string) => {
    const cur = [...on];
    const next = cur.includes(name) ? cur.filter((n) => n !== name) : [...cur, name];
    save(next.length === usable.length ? "" : next.length ? JSON.stringify(next) : "off");
  };
  return (
    <span className="lsk-picker">
      <button className={"btn btn-ghost" + (pick === "off" ? "" : " btn-active")} disabled={props.disabled} onClick={() => setOpen((o) => !o)} aria-expanded={open} title="Skills this chat's local model may use (type /skill-name to use one)">
        🧩 Skills
      </button>
      {open && (
        <div className="lsk-pop card" role="dialog" aria-label="Skills for this chat">
          <div className="row">
            <input className="input grow" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search skills" aria-label="Search skills" />
            <button className="btn btn-sm btn-ghost" onClick={() => setOpen(false)} aria-label="Close">✕</button>
          </div>
          {!key && <p className="muted small">Send a first message to choose skills for this chat. You can still use one now.</p>}
          {key && (
            <div className="row chip-row">
              <button className={"chip" + (pick !== "off" && !pick ? " on" : "")} onClick={() => save("")}>All on</button>
              <button className={"chip" + (pick === "off" ? " on" : "")} onClick={() => save("off")}>Off in this chat</button>
            </div>
          )}
          <div className="lsk-pop-list">
            {sortAndFilter(usable, q).map((s) => (
              <div className="row lsk-pop-item" key={s.name}>
                {key && <input type="checkbox" checked={on.has(s.name)} onChange={() => toggle(s.name)} aria-label={`Use ${s.name} in this chat`} />}
                <span className="grow" title={s.description}>{s.favorite ? "★ " : ""}<strong>{s.name}</strong> <span className="muted small">{s.description.slice(0, 80)}</span></span>
                {s.weight.heavy && <span className="chip static small" title={s.weight.reasons.join(", ")}>heavy</span>}
                <button className="btn btn-sm" onClick={() => { props.onUse(s.name); setOpen(false); }}>Use now</button>
              </div>
            ))}
            {!usable.length && <p className="muted small">No skills yet. Add the starter pack on the AI skills page (Local AI).</p>}
          </div>
          <div className="row">
            {key && <button className="link-btn small" onClick={() => { sessionStorage.setItem("omnex.skills.fromChat", props.conversationId ?? ""); sessionStorage.setItem("omnex.skills.view", "local"); go("skills"); }}>Save what we just did as a skill</button>}
            <span className="grow" />
            <button className="link-btn small" onClick={() => { sessionStorage.setItem("omnex.skills.view", "local"); go("skills"); }}>Manage skills →</button>
          </div>
        </div>
      )}
    </span>
  );
}

function Choice({ c, onDone }: { c: SkillChoiceDetail; onDone: () => void }) {
  const [models, setModels] = useState<{ providerId: string; model: string }[]>([]);
  const [busy, setBusy] = useState("");
  useEffect(() => {
    if (c.kind === "heavy") void localModels().then(setModels).catch(() => {});
  }, [c.kind]);
  if (c.kind === "suggest") {
    return (
      <div className="alert lsk-choice" role="status">
        There's a skill for this: <strong>{c.name}</strong>. Install it? You see its files first.
        <span className="row"><button className="btn btn-sm btn-primary" onClick={() => { sessionStorage.setItem(SKILLS_OPEN_KEY, c.url); go("skills"); onDone(); }}>See it</button><button className="btn btn-sm btn-ghost" onClick={onDone}>No thanks</button></span>
      </div>
    );
  }
  if (c.kind === "offer") {
    return (
      <div className="alert lsk-choice" role="status">
        Your <strong>{c.skill}</strong> skill could do this too.
        <span className="row"><button className="btn btn-sm btn-primary" onClick={() => { c.retry(); onDone(); }}>Use it</button><button className="btn btn-sm btn-ghost" onClick={onDone}>No thanks</button></span>
      </div>
    );
  }
  if (c.kind === "missing") {
    return (
      <div className="alert lsk-choice" role="status">
        <strong>{c.skill}</strong> needs {c.programs.join(", ")}, which {c.programs.length > 1 ? "aren't" : "isn't"} on this PC.
        <span className="row">
          {c.programs.map((p) => installItem(p) ? <button key={p} className="btn btn-sm btn-primary" onClick={() => { sessionStorage.setItem(INSTALLS_OPEN_KEY, installItem(p)!); go("installs"); }}>Install {p}</button> : <span key={p} className="muted small">Install {p} yourself.</span>)}
          <button className="btn btn-sm" onClick={() => { c.retry(true); onDone(); }}>Run anyway</button>
          <button className="btn btn-sm btn-ghost" onClick={onDone}>Cancel</button>
        </span>
      </div>
    );
  }
  return (
    <div className="alert lsk-choice" role="status">
      {c.reason} It may not work well.
      <span className="row">
        <button className="btn btn-sm" onClick={() => { c.retry(true); onDone(); }}>Try anyway</button>
        {models.length > 1 && (
          <select className="input" aria-label="Use a bigger local model" defaultValue="" onChange={(e) => { const m = models[Number(e.target.value)]; if (m) { c.retry(true, m); onDone(); } }}>
            <option value="" disabled>Use a bigger local model…</option>
            {models.map((m, i) => <option key={`${m.providerId}::${m.model}`} value={i}>{m.model}</option>)}
          </select>
        )}
        {c.handOff && <button className="btn btn-sm" disabled={!!busy} onClick={() => { setBusy("…"); void import("../../lib/companion/chat/run").then((m) => m.runCode({ text: `Use the ${c.skill} skill: ${c.handOff}`, project: null, tool: "claude" }, setBusy)).then(() => onDone()).catch((e) => setBusy(String(e))); }}>Hand to Claude Code (cloud)</button>}
        <button className="btn btn-sm btn-ghost" onClick={onDone}>Cancel</button>
      </span>
      {busy && <span className="muted small">{busy}</span>}
    </div>
  );
}

/** Mounted above AI Chat's composer: this chat's run cards and choices ("Jobs only" hides the cards). */
export default function ChatSkillCards(props: { conversationId: string | null }) {
  const [runs, setRuns] = useState<SkillRunDetail[]>([]);
  const [choices, setChoices] = useState<SkillChoiceDetail[]>([]);
  useEffect(() => {
    const mine = (cid: string | null) => !props.conversationId || cid === props.conversationId;
    const r = (e: Event) => {
      const d = (e as CustomEvent<SkillRunDetail>).detail;
      if (!mine(d.conversationId) || d.source === "voice") return;
      void api.settingsAll().catch(() => ({}) as Record<string, string>).then((s) => {
        if (s[SK.progress] !== "jobs") setRuns((x) => [...x.slice(-2), d]);
        if (s[SK.progress] !== "chat") void import("../../lib/localSkillsVoice").then((m) => m.companionProgress(d.runId, `Skill ${d.skill}`, false));
      });
    };
    const c = (e: Event) => { const d = (e as CustomEvent<SkillChoiceDetail>).detail; if (mine(d.conversationId)) setChoices((x) => [...x.filter((y) => y.kind !== d.kind), d]); };
    window.addEventListener(SKILL_RUN, r);
    window.addEventListener(SKILL_CHOICE, c);
    return () => { window.removeEventListener(SKILL_RUN, r); window.removeEventListener(SKILL_CHOICE, c); };
  }, [props.conversationId]);
  if (!runs.length && !choices.length) return null;
  return (
    <div className="lsk-chat-cards">
      {choices.map((c) => <Choice key={c.kind} c={c} onDone={() => setChoices((x) => x.filter((y) => y !== c))} />)}
      {runs.map((r) => <RunCard key={r.runId} runId={r.runId} skill={r.skill} canStop={r.canStop} onClose={() => setRuns((x) => x.filter((y) => y.runId !== r.runId))} />)}
    </div>
  );
}
