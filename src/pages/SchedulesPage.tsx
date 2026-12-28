// 5.9: Automation → Schedules. Scheduled prompts (an AI answers at a set time, in a chat), scheduled
// exports (every chat saved as Markdown to a folder), and the prompt library as Claude Code / Codex commands.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText, NAVIGATE, requestOpenConversation } from "../lib/api";
import { ModelPicker } from "../components/ModelPicker";

interface When { every: "daily" | "weekdays" | "weekly"; at: string; weekday: number }
interface SPrompt { id: string; name: string; prompt: string; modelKey: string; when: When; enabled: boolean; lastRun: number; conversationId: string | null; device?: string; deviceName?: string }
interface SExport { id: string; folder: string; when: When; enabled: boolean; lastRun: number; device?: string; deviceName?: string }
/** 5.12 (USE-18): one change by id; the backend keeps the last run and the computer and returns the fresh list. */
type Change<T> = { upsert?: T; remove?: string; moveHere?: string };
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const uid = () => Math.random().toString(36).slice(2, 10);
const whenText = (w: When) => `${w.every === "weekly" ? `every ${DAYS[w.weekday]}` : w.every === "weekdays" ? "weekdays" : "every day"} at ${w.at}`;

function WhenPicker(props: { value: When; onChange: (w: When) => void }) {
  const w = props.value;
  return (
    <span className="row">
      <select className="select" value={w.every} onChange={(e) => props.onChange({ ...w, every: e.target.value as When["every"] })} aria-label="How often">
        <option value="daily">Every day</option><option value="weekdays">Weekdays</option><option value="weekly">Once a week</option>
      </select>
      {w.every === "weekly" && (
        <select className="select" value={w.weekday} onChange={(e) => props.onChange({ ...w, weekday: Number(e.target.value) })} aria-label="Day">
          {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
        </select>
      )}
      <input className="input narrow" type="time" value={w.at} onChange={(e) => props.onChange({ ...w, at: e.target.value })} aria-label="Time" />
    </span>
  );
}

export function SchedulesPage() {
  const [prompts, setPrompts] = useState<SPrompt[]>([]);
  const [exports, setExports] = useState<SExport[]>([]);
  const [draft, setDraft] = useState<SPrompt>({ id: "", name: "Morning brief", prompt: "Give me a short plan for today.", modelKey: "claude-cli::sonnet", when: { every: "weekdays", at: "08:00", weekday: 0 }, enabled: true, lastRun: 0, conversationId: null });
  const [exp, setExp] = useState<SExport>({ id: "", folder: "", when: { every: "weekly", at: "18:00", weekday: 4 }, enabled: true, lastRun: 0 });
  const [msg, setMsg] = useState<string | null>(null);
  const [me, setMe] = useState("");
  const load = () => {
    invoke<SPrompt[]>("scheduled_prompts").then(setPrompts).catch(() => {});
    invoke<SExport[]>("scheduled_exports").then(setExports).catch(() => {});
    invoke<Record<string, string>>("settings_get_all").then((s) => setMe(s["device.id"] ?? "")).catch(() => {});
  };
  useEffect(load, []);
  const saveP = (c: Change<SPrompt>) => void invoke<SPrompt[]>("scheduled_prompts_save", c).then((l) => { setPrompts(l); setMsg("Saved."); }).catch((e) => setMsg(errorText(e)));
  const saveE = (c: Change<SExport>) => void invoke<SExport[]>("scheduled_exports_save", c).then((l) => { setExports(l); setMsg("Saved."); }).catch((e) => setMsg(errorText(e)));
  // 5.12 (USE-02): settings sync, so each schedule runs on one computer only.
  const where = (x: { id: string; device?: string; deviceName?: string }, save: (c: { moveHere: string }) => void) =>
    !x.device || x.device === me ? <span className="muted small">· runs on this computer</span> : (
      <span className="muted small">· runs on {x.deviceName || "another computer"} <button className="link-btn small" onClick={() => save({ moveHere: x.id })}>Run it here instead</button></span>
    );
  const openChat = (id: string | null) => { if (!id) return; window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "chat" })); window.setTimeout(() => requestOpenConversation(id), 150); };

  return (
    <div className="page schedules-page pc-page">
      <h1>Schedules</h1>
      {msg && <p className="small muted">{msg}</p>}
      <div className="card">
        <h3>Scheduled prompts</h3>
        <p className="muted small">An AI answers a prompt on a schedule; the answer lands in its own chat and you get a notice. Omnex must be running (it catches up within 6 hours).</p>
        {prompts.map((p) => (
          <div key={p.id} className="row wrap sched-row">
            <input type="checkbox" checked={p.enabled} onChange={(e) => saveP({ upsert: { ...p, enabled: e.target.checked } })} aria-label="On" />
            <span className="grow"><b>{p.name}</b> <span className="muted small">{whenText(p.when)} · {p.modelKey.split("::")[1]}{p.lastRun ? ` · last ${new Date(p.lastRun).toLocaleString()}` : ""}</span> {where(p, saveP)}</span>
            <button className="btn btn-sm" onClick={() => void invoke<string>("scheduled_prompt_run", { id: p.id }).then((c) => { setMsg("Running now."); load(); window.setTimeout(() => openChat(c), 400); }).catch((e) => setMsg(errorText(e)))}>Run now</button>
            {p.conversationId && <button className="btn btn-sm btn-ghost" onClick={() => openChat(p.conversationId)}>Open chat</button>}
            <button className="btn btn-sm btn-ghost" onClick={() => saveP({ remove: p.id })}>Remove</button>
          </div>
        ))}
        <div className="sched-new">
          <div className="row wrap">
            <input className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Name" aria-label="Name" />
            <WhenPicker value={draft.when} onChange={(when) => setDraft({ ...draft, when })} />
            <ModelPicker value={draft.modelKey} onChange={(modelKey) => setDraft({ ...draft, modelKey })} />
          </div>
          <textarea className="input" rows={3} value={draft.prompt} onChange={(e) => setDraft({ ...draft, prompt: e.target.value })} aria-label="Prompt" />
          <button className="btn btn-primary btn-sm" disabled={!draft.prompt.trim()} onClick={() => saveP({ upsert: { ...draft, id: uid() } })}>Add scheduled prompt</button>
        </div>
      </div>

      <div className="card">
        <h3>Scheduled exports</h3>
        <p className="muted small">Every chat saved as a Markdown file into a folder (one file per chat, kept up to date). Handy for backups or a notes app.</p>
        {exports.map((x) => (
          <div key={x.id} className="row wrap sched-row">
            <input type="checkbox" checked={x.enabled} onChange={(e) => saveE({ upsert: { ...x, enabled: e.target.checked } })} aria-label="On" />
            <span className="grow mono small">{x.folder} <span className="muted">· {whenText(x.when)}</span> {where(x, saveE)}</span>
            <button className="btn btn-sm" onClick={() => void invoke<number>("export_now", { folder: x.folder }).then((n) => setMsg(`Saved ${n} chats.`)).catch((e) => setMsg(errorText(e)))}>Export now</button>
            <button className="btn btn-sm btn-ghost" onClick={() => saveE({ remove: x.id })}>Remove</button>
          </div>
        ))}
        <div className="row wrap">
          <button className="btn btn-sm" onClick={() => void invoke<string | null>("export_folder_pick").then((f) => f && setExp({ ...exp, folder: f }))}>{exp.folder ? "Change folder" : "Pick a folder"}</button>
          {exp.folder && <span className="mono small">{exp.folder}</span>}
          <WhenPicker value={exp.when} onChange={(when) => setExp({ ...exp, when })} />
          <button className="btn btn-primary btn-sm" disabled={!exp.folder} onClick={() => saveE({ upsert: { ...exp, id: uid() } })}>Add scheduled export</button>
        </div>
      </div>

      <div className="card">
        <h3>Prompt library in Claude Code and Codex</h3>
        <p className="muted small">Your prompt templates (the ≡ menu in AI Chat) become commands: type /template-name in Claude Code or Codex. Blanks like {"{{topic}}"} take what you type after the command. Only files Omnex made are changed.</p>
        <button className="btn btn-sm" onClick={() => void invoke<number>("templates_to_cli").then((n) => setMsg(`${n} templates are now commands in Claude Code and Codex.`)).catch((e) => setMsg(errorText(e)))}>Update CLI commands</button>
      </div>
    </div>
  );
}
