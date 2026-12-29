// Code page → Voice panel: voice lines for the open game project. Links a Voice Studio project to the folder,
// writes lines with the local AI, voices them (Orpheus by default) and exports them into the game
// (res://audio/dialogue with a manifest). The full studio is on the Voice Studio page.
import { useEffect, useState } from "react";
import { NAVIGATE, errorText } from "../../lib/api";
import { Ico } from "./Ico";
import { addLines, autoMapCharacters, newProject, normalizeProject, type Project } from "../../lib/voice/studio/project";
import { parseScript } from "../../lib/voice/studio/script";
import { exportProject, loadVoices, studio, voiceLine } from "../../lib/voice/studio/run";
import { linesPrompt, parseLinesAnswer } from "../../lib/voice/studioCommands";

const LINK = (folder: string) => `omnex.voicePanel.${folder.toLowerCase()}`;
export const OPEN_PROJECT_KEY = "omnex.voiceStudioOpen";

export function VoicePanel(props: { folder: string; onClose: () => void }) {
  const [godot, setGodot] = useState<{ isGodot: boolean; name: string } | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [who, setWho] = useState("");
  const [count, setCount] = useState(5);
  const [about, setAbout] = useState("");

  useEffect(() => {
    if (!props.folder) return;
    void studio.godot(props.folder).then(setGodot).catch(() => setGodot({ isGodot: false, name: "" }));
    const id = localStorage.getItem(LINK(props.folder));
    if (id) void studio.load(id).then((raw) => setProject(normalizeProject(raw))).catch(() => localStorage.removeItem(LINK(props.folder)));
  }, [props.folder]);

  const save = async (p: Project) => { setProject(p); await studio.save(p); };
  const run = async (label: string, f: () => Promise<void>) => {
    setBusy(label); setNote(null);
    try { await f(); } catch (e) { setNote(errorText(e)); } finally { setBusy(null); }
  };
  const create = () => run("Making a voice project…", async () => {
    const name = `${godot?.name || props.folder.split(/[\\/]/).pop() || "Game"} dialogue`;
    const p = newProject(await studio.slug(name), name, Date.now());
    p.export = { ...p.export, target: godot?.isGodot ? "godot" : "folder", godotProject: godot?.isGodot ? props.folder : "", folder: godot?.isGodot ? "" : props.folder, format: "ogg" };
    await save(p);
    localStorage.setItem(LINK(props.folder), p.id);
  });
  const withVoices = async (p: Project) => {
    const info = await studio.info();
    return autoMapCharacters(p, (await loadVoices(info)).voices);
  };

  const lines = project?.lines.length ?? 0;
  const voiced = project?.lines.filter((l) => l.takes.length).length ?? 0;
  return (
    <div className="cx-pane lvs-panel">
      <div className="cx-pane-h"><b>Voice lines</b><code className="cx-m cx-sm cx-ell">{props.folder}</code><span className="cx-sp" /><button className="cx-ib" onClick={props.onClose} aria-label="Close"><Ico n="x" s={15} /></button></div>
      <div className="cx-pad lvs-panel">
        {!props.folder && <p className="cx-m">Open a session or environment with a folder first.</p>}
        {godot && <p className="cx-m cx-sm">{godot.isGodot ? `Godot project: ${godot.name}. Lines export to res://audio/dialogue with a voice_lines.json.` : "This folder isn't a Godot project, so lines export into the folder itself."}</p>}
        {!project && props.folder && <button className="btn btn-primary" disabled={!!busy} onClick={() => void create()}>Make a voice project for this game</button>}
        {project && (
          <>
            <p className="small"><b>{project.name}</b> · {lines} lines · {voiced} voiced</p>
            <div className="row">
              <input className="input grow" value={who} onChange={(e) => setWho(e.target.value)} placeholder="Character" aria-label="Character" />
              <input className="input lvs-num" type="number" min={1} max={50} value={count} onChange={(e) => setCount(Number(e.target.value) || 5)} aria-label="How many lines" />
            </div>
            <input className="input" value={about} onChange={(e) => setAbout(e.target.value)} placeholder="About (optional)" aria-label="What the lines are about" />
            <div className="row">
              <button className="btn btn-sm" disabled={!who.trim() || !!busy} onClick={() => void run("The local AI is writing…", async () => {
                const pr = linesPrompt({ count, character: who.trim(), about: about.trim(), style: "video game" });
                const got = parseLinesAnswer(await studio.ai(pr.system, pr.user, 900), who.trim(), count);
                if (!got.length) throw new Error("No lines came back. Try again.");
                await save(await withVoices(addLines(project, got.map((text) => ({ id: "", character: who.trim(), text })), Date.now())));
                setNote(`Added ${got.length} lines for ${who.trim()}.`);
              })}>Write lines</button>
              <button className="btn btn-sm" disabled={!!busy} onClick={() => void run("Importing…", async () => {
                const f = await studio.pickFile("script");
                if (!f) return;
                const [name, text] = await studio.readScript(f);
                await save(await withVoices(addLines(project, parseScript(name, text).lines, Date.now())));
              })}>Import a script…</button>
            </div>
            <div className="row">
              <button className="btn btn-sm btn-primary" disabled={!lines || !!busy} onClick={() => void run("Voicing…", async () => {
                let p = project;
                const todo = p.lines.filter((l) => !l.takes.length);
                for (const [i, l] of todo.entries()) {
                  setBusy(`Voicing line ${i + 1} of ${todo.length}…`);
                  p = await voiceLine(p, l.id);
                  await save(p);
                }
              })}>Voice new lines</button>
              <button className="btn btn-sm" disabled={!voiced || !!busy} onClick={() => void run("Exporting into the game…", async () => {
                const r = await exportProject(project);
                setNote(`Exported ${r.files.length} files to ${r.folder}${r.missing ? ` (${r.missing} lines without a take were skipped)` : ""}.`);
              })}>Export to this game</button>
              <button className="btn btn-sm btn-ghost" onClick={() => { sessionStorage.setItem(OPEN_PROJECT_KEY, project.id); window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "voice" })); }}>Open in Voice Studio</button>
            </div>
          </>
        )}
        {busy && <p className="cx-m cx-sm" role="status">{busy}</p>}
        {note && <p className="small" role="status">{note}</p>}
      </div>
    </div>
  );
}
