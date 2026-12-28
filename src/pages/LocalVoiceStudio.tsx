// Voice Studio (local, free): projects → characters → script → takes → export, new voices and the lines
// library. Orpheus is the main engine (Kokoro for fast drafts, Chatterbox to copy a clip); ElevenLabs stays
// in its own tab as a paid option. Logic: src/lib/voice/studio/*.ts; backend: src-tauri/src/voice_studio/.
import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../lib/api";
import { lastAnswer } from "../lib/voice/registry";
import { EMOTION_TAGS, insertTag, DEFAULT_LINE, type Engine } from "../lib/voice/studio/delivery";
import { buildDesignPrompt, DEFAULT_PARAMS, mergeParams, paramsToRecipe, parseDesignAnswer, parseDescription, referenceText, uniqueVoiceId, type DesignRecipe, type EffectId, type VoiceParams } from "../lib/voice/studio/design";
import { mixRecipes } from "../lib/voice/studio/blend";
import { addLines, autoMapCharacters, chosenTake, exportList, mixFx, newProject, normalizeProject, takeLineFrom, updateLine, type Character, type Line, type Project, type VoiceOption } from "../lib/voice/studio/project";
import { cancelQueue, finishItem, newQueue, nextItem, pauseQueue, progressBar, restoreQueue, resumeQueue, retryFailed, startQueue } from "../lib/voice/studio/queue";
import { loadVoices, playFile, playUrl, sayWith, stopAudio, studio, voiceLine, exportProject, withFx, type Info, type Summary } from "../lib/voice/studio/run";
import { parseScript, plainFromDoc, splitNarration, NARRATOR, type ScriptLine } from "../lib/voice/studio/script";
import { findVoiceByWords, linesPrompt, parseLinesAnswer, STUDIO_REQUEST_EVENT, STUDIO_REQUEST_KEY, type StudioRequest } from "../lib/voice/studioCommands";
import { askYes } from "../lib/ask";
import "../pills-arguscam.css";

const ENGINES: [Engine, string][] = [["orpheus", "Orpheus (best, main)"], ["kokoro", "Kokoro (instant drafts)"], ["chatterbox", "Chatterbox (copies a clip)"], ["elevenlabs", "ElevenLabs (costs money)"]];
const CHAR_FX: [EffectId, string][] = [["robot", "Robot"], ["radio", "Radio"], ["phone", "Phone"], ["monster", "Monster"], ["small_creature", "Small creature"], ["cave", "Echo / cave"], ["megaphone", "Megaphone"]];
const ROOM_FX: [EffectId, string][] = [["small_room", "Small room"], ["hall", "Hall"], ["outdoors", "Outdoors"], ["helmet", "Helmet"]];
const SAMPLE = "Hello there. This is how I sound when I read a line for you.";

type Step = "characters" | "script" | "takes" | "export";
type Tab = "studio" | "design" | "lines";

function Slider(props: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; fmt?: (v: number) => string }) {
  return (
    <label className="lvs-slider">
      <span className="row small"><span className="grow">{props.label}</span><b>{props.fmt ? props.fmt(props.value) : props.value.toFixed(2)}</b></span>
      <input type="range" min={props.min} max={props.max} step={props.step} value={props.value} onChange={(e) => props.onChange(Number(e.target.value))} />
    </label>
  );
}

function VoiceSelect(props: { voices: VoiceOption[]; value: string; onChange: (v: VoiceOption | null) => void; allowNone?: boolean }) {
  const groups = [...new Set(props.voices.map((v) => v.group))];
  return (
    <select className="input" value={props.value} onChange={(e) => props.onChange(props.voices.find((v) => v.key === e.target.value) ?? null)} aria-label="Voice">
      <option value="">{props.allowNone ? "Default (Justin, Orpheus)" : "Choose a voice…"}</option>
      {groups.map((g) => <optgroup key={g} label={g}>{props.voices.filter((v) => v.group === g).map((v) => <option key={v.key} value={v.key}>{v.name}{v.source === "designed" ? " · Original" : ""}</option>)}</optgroup>)}
    </select>
  );
}

function FxChips(props: { value: EffectId[]; onChange: (v: EffectId[]) => void }) {
  const toggle = (id: EffectId) => props.onChange(props.value.includes(id) ? props.value.filter((x) => x !== id) : [...props.value, id]);
  return (
    <div className="lvs-chips">
      {[...CHAR_FX, ...ROOM_FX].map(([id, label]) => <button key={id} type="button" className={`chip${props.value.includes(id) ? " on" : ""}`} aria-pressed={props.value.includes(id)} onClick={() => toggle(id)}>{label}</button>)}
    </div>
  );
}

const voiceKey = (c?: Character) => (c?.voice ? `${c.voice.engine}:${c.voice.voice}` : "");

export function LocalVoiceStudio() {
  const [info, setInfo] = useState<Info | null>(null);
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [library, setLibrary] = useState<unknown>(null);
  const [list, setList] = useState<Summary[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [tab, setTab] = useState<Tab>("studio");
  const [step, setStep] = useState<Step>("script");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const projRef = useRef<Project | null>(null);
  projRef.current = project;

  const refresh = useCallback(async () => {
    try {
      const i = await studio.info();
      setInfo(i);
      const v = await loadVoices(i);
      setVoices(v.voices);
      setLibrary(v.library);
      setList(await studio.projects());
    } catch (e) { setErr(errorText(e)); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  // "Open in Voice Studio" from the Code page's Voice panel.
  useEffect(() => {
    const id = sessionStorage.getItem("omnex.voiceStudioOpen");
    if (id) { sessionStorage.removeItem("omnex.voiceStudioOpen"); void open(id); }
  }, []);

  // Saves a moment after each change.
  const saveTimer = useRef<number | null>(null);
  const change = useCallback((p: Project) => {
    projRef.current = p; // read right away by the batch loop, before the next render
    setProject(p);
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => { void studio.save(p).catch((e) => setErr(errorText(e))); }, 500);
  }, []);

  const run = async (label: string, f: () => Promise<void>) => {
    setBusy(label); setErr(null); setMsg(null);
    try { await f(); } catch (e) { setErr(errorText(e)); } finally { setBusy(null); }
  };

  const open = async (id: string) => run("Opening…", async () => {
    const p = normalizeProject(await studio.load(id));
    if (!p) throw new Error("That project file can't be read.");
    setProject({ ...p, queue: p.queue ? restoreQueue(p.queue) : undefined });
    setTab("studio");
  });
  const create = async (name: string, lines: ScriptLine[] = []) => {
    const id = await studio.slug(name || "Voice lines");
    let p = newProject(id, name || "Voice lines", Date.now());
    if (lines.length) p = addLines(p, lines, Date.now());
    p = autoMapCharacters(p, voices);
    await studio.save(p);
    setProject(p);
    setList(await studio.projects());
    return p;
  };

  // ---- voice commands ("read this in the storyteller voice", "make 5 lines for my shopkeeper") ----
  const [design, setDesign] = useState<{ description: string } | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const handleRequest = useCallback(async () => {
    const raw = sessionStorage.getItem(STUDIO_REQUEST_KEY);
    if (!raw) return;
    sessionStorage.removeItem(STUDIO_REQUEST_KEY);
    let req: (StudioRequest & { text?: string }) | null = null;
    try { req = JSON.parse(raw); } catch { return; }
    if (!req) return;
    if (req.op === "read") {
      const v = findVoiceByWords(voices, req.voice) ?? voices.find((x) => x.voice === "clone:omnex-justin") ?? null;
      if (!v) { setErr(`No voice called "${req.voice}" yet. Make one in New voice.`); return; }
      setReading(v.name);
      try {
        for (const part of splitNarration(req.text ?? "", 380)) {
          await playUrl(await sayWith(v, part));
        }
      } catch (e) { setErr(errorText(e)); } finally { setReading(null); }
    } else if (req.op === "lines") {
      const r = req;
      await run(`Writing ${r.count} lines…`, async () => {
        const p0 = projRef.current ?? (await create("Voice lines"));
        const character = r.character ? r.character.replace(/\b\w/g, (c) => c.toUpperCase()) : "Character";
        const pr = linesPrompt({ count: r.count, character, about: r.about });
        const lines = parseLinesAnswer(await studio.ai(pr.system, pr.user, 900), character, r.count);
        if (!lines.length) throw new Error("The local AI didn't write any lines. Try again.");
        change(autoMapCharacters(addLines(p0, lines.map((text) => ({ id: "", character, text })), Date.now()), voices));
        setTab("studio"); setStep("script");
        setMsg(`Added ${lines.length} lines for ${character}.`);
      });
    } else if (req.op === "design") {
      setDesign({ description: req.description });
      setTab("design");
    } else if (req.op === "batch") {
      setTab("studio"); setStep("takes");
      if (projRef.current) startBatch(projRef.current, true);
    } else if (req.op === "export") {
      setTab("studio"); setStep("export");
      if (projRef.current) change({ ...projRef.current, export: { ...projRef.current.export, target: req.target === "godot" ? "godot" : "folder" } });
    }
  }, [voices]);
  useEffect(() => {
    if (!voices.length) return;
    void handleRequest();
    const on = () => void handleRequest();
    window.addEventListener(STUDIO_REQUEST_EVENT, on);
    return () => window.removeEventListener(STUDIO_REQUEST_EVENT, on);
  }, [voices, handleRequest]);

  // ---- batch queue ----
  const runningRef = useRef(false);
  const [, force] = useState(0);
  const startBatch = (p: Project, onlyMissing: boolean) => {
    const ids = p.lines.filter((l) => !onlyMissing || !l.takes.length).map((l) => l.id);
    const q = startQueue(newQueue(ids));
    change({ ...p, queue: q });
    void pump();
  };
  const pump = async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    try {
      for (;;) {
        const p = projRef.current;
        if (!p?.queue) break;
        const [q, lineId] = nextItem(p.queue);
        if (!lineId) { if (q !== p.queue) change({ ...p, queue: q }); break; }
        change({ ...p, queue: q });
        const t0 = Date.now();
        let ok = true;
        try {
          // Only this line's takes are copied back, so edits made meanwhile (or Pause) are kept.
          const merge = (np: Project) => { const cur = projRef.current; if (cur) change(takeLineFrom(cur, np, lineId)); };
          merge(await voiceLine({ ...p, queue: q }, lineId, { onTake: merge }));
        } catch (e) { ok = false; setErr(`${lineId}: ${errorText(e)}`); }
        const after = projRef.current;
        if (after?.queue) change({ ...after, queue: finishItem(after.queue, lineId, ok, (Date.now() - t0) / 1000) });
        force((n) => n + 1);
      }
    } finally { runningRef.current = false; }
  };
  /** One line (Make takes / Draft), merged into whatever the project is by then. */
  const voiceOne = async (lineId: string, draft: boolean) => {
    const p = projRef.current;
    if (!p) return;
    const merge = (np: Project) => { const cur = projRef.current; if (cur) change(takeLineFrom(cur, np, lineId)); };
    merge(await voiceLine(p, lineId, { draft, onTake: merge }));
  };
  const queueOp = (f: (q: NonNullable<Project["queue"]>) => NonNullable<Project["queue"]>, thenPump = false) => {
    const p = projRef.current;
    if (!p?.queue) return;
    change({ ...p, queue: f(p.queue) });
    if (thenPump) window.setTimeout(() => void pump(), 0);
  };

  const status = info && (
    <div className="lvs-status">
      {([["Orpheus", info.orpheus], ["Kokoro", info.kokoro], ["Chatterbox", info.chatterbox], ["Local AI", info.localAi], ["ffmpeg", !!info.ffmpeg]] as [string, boolean][]).map(([n, ok]) => (
        <span key={n} className={`lvs-dot ${ok ? "ok" : "off"}`} title={ok ? `${n} is ready` : `${n} isn't running or installed`}>{n}</span>
      ))}
      <button className="btn btn-sm btn-ghost" onClick={() => void refresh()}>Refresh</button>
    </div>
  );

  return (
    <div className="lvs">
      <div className="row lvs-top">
        <div className="seg" role="tablist" aria-label="Voice Studio">
          {([["studio", "Studio"], ["design", "New voice"], ["lines", "Lines library"]] as [Tab, string][]).map(([id, l]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>{l}</button>)}
        </div>
        <span className="grow" />
        {status}
      </div>
      {info && !info.orpheus && <p className="small muted">Orpheus isn't running. Start it with G:\OmnexWork\voicelab\start-all-voice-servers.cmd, or use Kokoro drafts for now.</p>}
      {info && !info.ffmpeg && <p className="small tone-warn">ffmpeg isn't installed, so effects and export can't run. Get it in Installs → FFmpeg.</p>}
      {reading && <div className="lvs-banner"><span className="grow">Reading in the {reading} voice…</span><button className="btn btn-sm" onClick={stopAudio}>Stop</button></div>}
      {busy && <p className="small muted" role="status">{busy}</p>}
      {msg && <p className="small" role="status">{msg}</p>}
      {err && <div className="alert" role="alert" onClick={() => setErr(null)}>{err}</div>}

      {tab === "studio" && (
        <div className="lvs-layout">
          <ProjectList list={list} current={project?.id ?? null} onOpen={(id) => void open(id)} onNew={(name) => void run("Creating…", async () => { await create(name); setStep("script"); })}
            onDelete={(id) => void askYes("Move this project to the studio's .trash folder? You can move it back by hand.").then((ok) => { if (ok) void run("Moving to trash…", async () => { await studio.trash(id); if (project?.id === id) setProject(null); setList(await studio.projects()); }); })}
            root={info?.root ?? ""} />
          {project ? (
            <div className="lvs-main">
              <div className="row lvs-proj">
                <h2 className="grow">{project.name}</h2>
                <label className="small">Engine <select className="input" value={project.engine} onChange={(e) => change({ ...project, engine: e.target.value as Engine, updatedAt: Date.now() })}>{ENGINES.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select></label>
                <label className="small">Takes <select className="input" value={project.takeMode} onChange={(e) => change({ ...project, takeMode: e.target.value as "pick" | "best" })}><option value="pick">Several takes, I pick</option><option value="best">One best take (auto-check and retry)</option></select></label>
                {project.takeMode === "pick" && <label className="small">How many <input className="input lvs-num" type="number" min={1} max={6} value={project.takeCount} onChange={(e) => change({ ...project, takeCount: Math.max(1, Math.min(6, Number(e.target.value) || 3)) })} /></label>}
              </div>
              <div className="seg lvs-steps" role="tablist" aria-label="Steps">
                {([["characters", "1 Characters"], ["script", "2 Script"], ["takes", "3 Takes"], ["export", "4 Export"]] as [Step, string][]).map(([id, l]) => <button key={id} role="tab" aria-selected={step === id} className={step === id ? "on" : ""} onClick={() => setStep(id)}>{l}</button>)}
              </div>
              {step === "characters" && <Characters project={project} voices={voices} onChange={change} onError={setErr} />}
              {step === "script" && <Script project={project} voices={voices} onChange={change} run={run} onError={setErr} />}
              {step === "takes" && <Takes project={project} onChange={change} run={run} onError={setErr} startBatch={(m) => startBatch(project, m)} queueOp={queueOp} voiceOne={voiceOne} />}
              {step === "export" && <Export project={project} onChange={change} run={run} onError={setErr} />}
            </div>
          ) : (
            <div className="card lvs-main"><h3>Start a project</h3><p className="muted small">A project holds one script: a game's dialogue, a video's narration or an audiobook chapter. Make one on the left, or open one you already have.</p></div>
          )}
        </div>
      )}
      {tab === "design" && <NewVoice voices={voices} library={library} seed={design} onSaved={() => void refresh()} onError={setErr} />}
      {tab === "lines" && <LinesLibrary project={project} onAdd={(t, c) => project && change(addLines(project, [{ id: "", character: c, text: t }], Date.now()))} onError={setErr} />}
    </div>
  );
}

function ProjectList(props: { list: Summary[]; current: string | null; root: string; onOpen: (id: string) => void; onNew: (name: string) => void; onDelete: (id: string) => void }) {
  const [name, setName] = useState("");
  return (
    <aside className="card lvs-projects">
      <h3>Projects</h3>
      <div className="row"><input className="input grow" value={name} onChange={(e) => setName(e.target.value)} placeholder="New project name" aria-label="New project name" onKeyDown={(e) => { if (e.key === "Enter" && name.trim()) { props.onNew(name.trim()); setName(""); } }} /><button className="btn btn-sm btn-primary" disabled={!name.trim()} onClick={() => { props.onNew(name.trim()); setName(""); }}>New</button></div>
      <ul className="lvs-plist">
        {props.list.map((p) => (
          <li key={p.id} className={p.id === props.current ? "on" : ""}>
            <button className="link-btn grow" onClick={() => props.onOpen(p.id)}><b>{p.name}</b><small className="muted">{p.lines} lines · {p.takes} takes</small></button>
            <button className="icon-btn" title="Move to trash" aria-label={`Move ${p.name} to trash`} onClick={() => props.onDelete(p.id)}>✕</button>
          </li>
        ))}
        {!props.list.length && <li className="muted small">No projects yet.</li>}
      </ul>
      {props.root && <p className="small muted lvs-path" title={props.root}>Saved in {props.root} <button className="link-btn small" onClick={() => void studio.openFolder(props.root)}>Open</button></p>}
    </aside>
  );
}

function Characters(props: { project: Project; voices: VoiceOption[]; onChange: (p: Project) => void; onError: (e: string) => void }) {
  const p = props.project;
  const set = (name: string, f: (c: Character) => Character) => props.onChange({ ...p, updatedAt: Date.now(), characters: p.characters.map((c) => (c.name === name ? f(c) : c)) });
  const [newName, setNewName] = useState("");
  return (
    <div className="card">
      <div className="row"><h3 className="grow">Characters and voices</h3><button className="btn btn-sm" onClick={() => props.onChange(autoMapCharacters(p, props.voices))}>Match voices by name</button></div>
      <p className="small muted">Each character speaks with one voice. Effects (robot, radio, rooms…) are added to every line of that character.</p>
      {p.characters.map((c) => (
        <div key={c.name} className="lvs-char">
          <div className="row">
            <b className="lvs-cname">{c.name}</b>
            <VoiceSelect voices={props.voices} value={voiceKey(c)} allowNone onChange={(v) => set(c.name, (x) => ({ ...x, voice: v ? { engine: v.engine, voice: v.voice, label: v.name, recipe: v.recipe } : undefined }))} />
            <button className="btn btn-sm" onClick={() => void sayWith(c.voice ?? { engine: "orpheus", voice: "clone:omnex-justin" }, SAMPLE).then((u) => (c.effects.length ? withFx(u, { effects: c.effects }) : u)).then(playUrl).catch((e) => props.onError(errorText(e)))}>Hear</button>
          </div>
          <FxChips value={c.effects} onChange={(effects) => set(c.name, (x) => ({ ...x, effects }))} />
        </div>
      ))}
      <div className="row"><input className="input grow" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Add a character" aria-label="Add a character" /><button className="btn btn-sm" disabled={!newName.trim() || p.characters.some((c) => c.name.toLowerCase() === newName.trim().toLowerCase())} onClick={() => { props.onChange({ ...p, characters: [...p.characters, { name: newName.trim(), effects: [] }] }); setNewName(""); }}>Add</button></div>
    </div>
  );
}

function Script(props: { project: Project; voices: VoiceOption[]; onChange: (p: Project) => void; run: (l: string, f: () => Promise<void>) => Promise<void>; onError: (e: string) => void }) {
  const p = props.project;
  const [typed, setTyped] = useState("");
  const [aiChar, setAiChar] = useState(p.characters[0]?.name ?? "");
  const [aiCount, setAiCount] = useState(5);
  const [aiAbout, setAiAbout] = useState("");
  const [source, setSource] = useState("");
  const [notes, setNotes] = useState<{ id: string; title: string; body: string }[]>([]);
  const [docs, setDocs] = useState<{ id: string; title: string }[]>([]);
  const [openLine, setOpenLine] = useState<string | null>(null);
  const cursor = useRef<Record<string, number>>({});
  useEffect(() => {
    void invoke<{ id: string; title: string; body: string }[]>("notes_list").then(setNotes).catch(() => {});
    void invoke<{ id: string; title: string }[]>("doc_list").then(setDocs).catch(() => {});
  }, []);
  const add = (lines: ScriptLine[], what: string) => {
    if (!lines.length) { props.onError(`No lines found in ${what}.`); return; }
    props.onChange(autoMapCharacters(addLines(p, lines, Date.now()), props.voices));
  };
  const narration = (text: string) => splitNarration(plainFromDoc(text), 380).map((t) => ({ id: "", character: NARRATOR, text: t }));
  const fromOmnex = async () => {
    if (source === "answer") { const t = await lastAnswer(); if (!t.trim()) throw new Error("There's no chat answer yet. Open a chat first."); add(narration(t), "the answer"); }
    else if (source.startsWith("note:")) { const n = notes.find((x) => x.id === source.slice(5)); if (n) add(narration(`${n.title}. ${n.body}`), "the note"); }
    else if (source.startsWith("doc:")) { const d = await invoke<{ title: string; content: string }>("doc_get", { id: source.slice(4) }); add(narration(d.content), "the document"); }
  };
  const setLine = (id: string, f: (l: Line) => Line) => props.onChange(updateLine(p, id, f, Date.now()));
  return (
    <div className="lvs-script">
      <div className="lvs-add">
        <div className="card">
          <h3>Type lines</h3>
          <textarea className="input" rows={4} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={"SHOPKEEPER: Welcome, traveler!\nHero (whispering): Is it safe here?\nPlain lines are read by the narrator."} aria-label="Type lines" />
          <div className="row"><button className="btn btn-sm btn-primary" disabled={!typed.trim()} onClick={() => { add(parseScript("typed.txt", typed).lines, "what you typed"); setTyped(""); }}>Add lines</button>
            <button className="btn btn-sm" disabled={!typed.trim()} title="Long text (a story, a chapter, a video script) split into narration parts" onClick={() => { add(narration(typed), "the text"); setTyped(""); }}>Add as narration</button>
            <button className="btn btn-sm" onClick={() => void props.run("Reading the script…", async () => { const f = await studio.pickFile("script"); if (!f) return; const [name, text] = await studio.readScript(f); const r = parseScript(name, text); add(r.lines, name); if (r.warnings.length) props.onError(r.warnings.join(" ")); })}>Import a script…</button>
          </div>
          <p className="small muted">TXT (NAME: line), CSV (speaker, line, emotion, id columns) or game dialogue JSON.</p>
        </div>
        <div className="card">
          <h3>AI writes lines</h3>
          <div className="row"><input className="input grow" value={aiChar} onChange={(e) => setAiChar(e.target.value)} placeholder="Character" aria-label="Character" list="lvs-chars" /><input className="input lvs-num" type="number" min={1} max={50} value={aiCount} onChange={(e) => setAiCount(Number(e.target.value) || 5)} aria-label="How many lines" /></div>
          <datalist id="lvs-chars">{p.characters.map((c) => <option key={c.name} value={c.name} />)}</datalist>
          <input className="input" value={aiAbout} onChange={(e) => setAiAbout(e.target.value)} placeholder="About (optional): selling potions, a dragon attack…" aria-label="What the lines are about" />
          <button className="btn btn-sm" disabled={!aiChar.trim()} onClick={() => void props.run("The local AI is writing…", async () => { const pr = linesPrompt({ count: aiCount, character: aiChar.trim(), about: aiAbout.trim() }); add(parseLinesAnswer(await studio.ai(pr.system, pr.user, 900), aiChar.trim(), aiCount).map((text) => ({ id: "", character: aiChar.trim(), text })), "the AI's answer"); })}>Write {aiCount} lines</button>
          <p className="small muted">Uses the local model in LM Studio (free, on this PC).</p>
        </div>
        <div className="card">
          <h3>From Omnex</h3>
          <select className="input" value={source} onChange={(e) => setSource(e.target.value)} aria-label="Voice something from Omnex">
            <option value="">Choose…</option>
            <option value="answer">The last chat answer</option>
            {notes.length > 0 && <optgroup label="Notes">{notes.slice(0, 50).map((n) => <option key={n.id} value={`note:${n.id}`}>{n.title || "Untitled note"}</option>)}</optgroup>}
            {docs.length > 0 && <optgroup label="Documents">{docs.slice(0, 50).map((d) => <option key={d.id} value={`doc:${d.id}`}>{d.title || "Untitled document"}</option>)}</optgroup>}
          </select>
          <button className="btn btn-sm" disabled={!source} onClick={() => void props.run("Adding…", fromOmnex)}>Add as narration</button>
        </div>
      </div>
      <div className="card">
        <div className="row"><h3 className="grow">Script ({p.lines.length} lines)</h3></div>
        <ol className="lvs-lines">
          {p.lines.map((l) => (
            <li key={l.id}>
              <div className="row">
                <select className="input lvs-who" value={l.character} onChange={(e) => setLine(l.id, (x) => ({ ...x, character: e.target.value }))} aria-label="Character">{p.characters.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}</select>
                <textarea className="input grow" rows={1} value={l.text} onChange={(e) => setLine(l.id, (x) => ({ ...x, text: e.target.value }))} onSelect={(e) => (cursor.current[l.id] = (e.target as HTMLTextAreaElement).selectionStart)} aria-label="Line" />
                <select className="input lvs-tag" value="" onChange={(e) => { const tag = e.target.value; if (tag) setLine(l.id, (x) => ({ ...x, text: insertTag(x.text, tag, cursor.current[l.id] ?? x.text.length).text })); }} aria-label="Insert an emotion tag" title="Insert an emotion tag (Orpheus)">
                  <option value="">+ tag</option>{EMOTION_TAGS.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
                <button className={`btn btn-sm${l.mode === "auto" ? " on" : ""}`} title="Automatic: picks a natural delivery from the text" onClick={() => setLine(l.id, (x) => ({ ...x, mode: x.mode === "auto" ? "manual" : "auto" }))}>{l.mode === "auto" ? "Automatic" : "Manual"}</button>
                <button className="icon-btn" onClick={() => setOpenLine(openLine === l.id ? null : l.id)} title="Direction and sliders" aria-label="Direction and sliders">⚙</button>
                <button className="icon-btn" onClick={() => props.onChange({ ...p, lines: p.lines.filter((x) => x.id !== l.id), updatedAt: Date.now() })} title="Remove line" aria-label="Remove line">✕</button>
              </div>
              {openLine === l.id && (
                <div className="lvs-dir">
                  <input className="input" value={l.direction ?? ""} onChange={(e) => setLine(l.id, (x) => ({ ...x, direction: e.target.value, mode: "manual" }))} placeholder="Direction: angry, whispering, tired, laughing…" aria-label="Direction" />
                  <div className="lvs-sliders">
                    <Slider label="Speed" value={l.settings.speed} min={0.7} max={1.3} step={0.05} onChange={(v) => setLine(l.id, (x) => ({ ...x, mode: "manual", settings: { ...x.settings, speed: v } }))} />
                    <Slider label="Pitch" value={l.settings.pitch} min={-6} max={6} step={0.5} fmt={(v) => `${v > 0 ? "+" : ""}${v}`} onChange={(v) => setLine(l.id, (x) => ({ ...x, settings: { ...x.settings, pitch: v } }))} />
                    <Slider label="Energy" value={l.settings.energy} min={0} max={1} step={0.05} onChange={(v) => setLine(l.id, (x) => ({ ...x, mode: "manual", settings: { ...x.settings, energy: v } }))} />
                    <Slider label="Pause before" value={l.settings.pauseBefore} min={0} max={2} step={0.05} fmt={(v) => `${v.toFixed(2)} s`} onChange={(v) => setLine(l.id, (x) => ({ ...x, settings: { ...x.settings, pauseBefore: v } }))} />
                    <Slider label="Pause after" value={l.settings.pauseAfter} min={0} max={2} step={0.05} fmt={(v) => `${v.toFixed(2)} s`} onChange={(v) => setLine(l.id, (x) => ({ ...x, settings: { ...x.settings, pauseAfter: v } }))} />
                  </div>
                  <div className="row small">
                    <label>Engine for this line <select className="input" value={l.engine ?? ""} onChange={(e) => setLine(l.id, (x) => ({ ...x, engine: (e.target.value || undefined) as Engine | undefined }))}><option value="">The character's</option>{ENGINES.map(([id, lb]) => <option key={id} value={id}>{lb}</option>)}</select></label>
                    <input className="input lvs-key" value={l.key ?? ""} onChange={(e) => setLine(l.id, (x) => ({ ...x, key: e.target.value || undefined }))} placeholder="Game id (optional)" aria-label="Game id" />
                    <button className="btn btn-sm btn-ghost" onClick={() => setLine(l.id, (x) => ({ ...x, settings: { ...DEFAULT_LINE }, direction: undefined }))}>Reset</button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ol>
        {!p.lines.length && <p className="muted small">No lines yet. Type, import, or let the AI write some above.</p>}
      </div>
    </div>
  );
}

function Takes(props: { project: Project; onChange: (p: Project) => void; run: (l: string, f: () => Promise<void>) => Promise<void>; onError: (e: string) => void; startBatch: (onlyMissing: boolean) => void; queueOp: (f: (q: NonNullable<Project["queue"]>) => NonNullable<Project["queue"]>, pump?: boolean) => void; voiceOne: (lineId: string, draft: boolean) => Promise<void> }) {
  const p = props.project;
  const q = p.queue;
  const [onlyMissing, setOnlyMissing] = useState(true);
  const [working, setWorking] = useState<string | null>(null);
  const voice1 = async (lineId: string, draft: boolean) => {
    setWorking(lineId);
    try { await props.voiceOne(lineId, draft); } catch (e) { props.onError(errorText(e)); } finally { setWorking(null); }
  };
  const active = !!q && (q.state === "running" || q.state === "pausing");
  return (
    <div className="lvs-takes">
      <div className="card">
        <div className="row">
          <h3 className="grow">Voice the whole script</h3>
          <label className="row small toggle"><input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} />Only lines without takes</label>
          {(!q || q.state === "idle" || q.state === "done" || q.state === "stopped") && <button className="btn btn-sm btn-primary" disabled={!p.lines.length} onClick={() => props.startBatch(onlyMissing)}>Start</button>}
          {q?.state === "running" && <button className="btn btn-sm" onClick={() => props.queueOp(pauseQueue)}>Pause</button>}
          {q?.state === "paused" && <button className="btn btn-sm btn-primary" onClick={() => props.queueOp(resumeQueue, true)}>Resume</button>}
          {q && q.state !== "done" && q.state !== "stopped" && <button className="btn btn-sm btn-ghost" onClick={() => props.queueOp(cancelQueue)}>Stop</button>}
          {q && q.items.some((i) => i.status === "failed") && <button className="btn btn-sm btn-ghost" onClick={() => props.queueOp((x) => resumeQueue(retryFailed(x)), true)}>Retry failed</button>}
        </div>
        {q && <pre className="lvs-bar" aria-live="polite">{progressBar(q, 24)}{q.state === "pausing" ? " · pausing after this line" : q.state === "paused" ? " · paused" : q.state === "stopped" ? " · stopped" : ""}</pre>}
        <p className="small muted">{p.takeMode === "pick" ? `Makes ${p.takeCount} takes per line, each checked; you pick the one to use.` : "Makes one take per line, checks it and retries until one passes."}</p>
      </div>
      {p.lines.map((l, i) => {
        const chosen = chosenTake(l);
        return (
          <div key={l.id} className="card lvs-line">
            <div className="row"><span className="muted small">{i + 1}</span><b>{l.character}</b><span className="grow">{l.text}</span>
              <button className="btn btn-sm btn-primary" disabled={!!working || !!active} onClick={() => void voice1(l.id, false)}>{working === l.id ? "Making…" : p.takeMode === "pick" ? `Make ${p.takeCount} takes` : "Make best take"}</button>
              <button className="btn btn-sm" disabled={!!working || !!active} title="Instant draft with Kokoro" onClick={() => void voice1(l.id, true)}>Draft</button>
            </div>
            {l.takes.length > 0 && (
              <ul className="lvs-tlist">
                {l.takes.map((t, k) => (
                  <li key={t.id} className={chosen?.id === t.id ? "on" : ""}>
                    <button className="btn btn-sm" onClick={() => void playFile(`${p.id}/${t.file}`).catch((e) => props.onError(errorText(e)))}>▶ {k + 1}</button>
                    <span className={`badge ${t.check.ok ? "ok" : "warn"}`} title={t.check.reasons.join(" ") || "Passed the checks"}>{t.check.ok ? "OK" : "Check"} {t.check.score}</span>
                    <span className="small muted">{t.seconds.toFixed(1)} s · {t.engine}{t.metrics.gateAttempts && t.metrics.gateAttempts > 1 ? ` · ${t.metrics.gateAttempts} tries` : ""}</span>
                    <span className="small grow tone-warn">{t.check.reasons.join(" ")}</span>
                    <button className="btn btn-sm" disabled={chosen?.id === t.id && l.chosen === t.id} onClick={() => props.onChange(updateLine(p, l.id, (x) => ({ ...x, chosen: t.id }), Date.now()))}>{l.chosen === t.id ? "✓ Using" : "Use this"}</button>
                    <button className="icon-btn" aria-label="Remove take" title="Remove take (the file stays in the project folder)" onClick={() => props.onChange(updateLine(p, l.id, (x) => ({ ...x, takes: x.takes.filter((y) => y.id !== t.id), chosen: x.chosen === t.id ? undefined : x.chosen }), Date.now()))}>✕</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Export(props: { project: Project; onChange: (p: Project) => void; run: (l: string, f: () => Promise<void>) => Promise<void>; onError: (e: string) => void }) {
  const p = props.project;
  const e = p.export;
  const set = (o: Partial<Project["export"]>) => props.onChange({ ...p, export: { ...e, ...o }, updatedAt: Date.now() });
  const { lines, missing } = exportList(p);
  const [result, setResult] = useState<{ folder: string; files: number; combined: string | null } | null>(null);
  return (
    <div className="lvs-export">
      <div className="card">
        <h3>Where</h3>
        <label className="row"><input type="radio" checked={e.target === "default"} onChange={() => set({ target: "default" })} />Voice Studio folder (the project's exports folder)</label>
        <label className="row"><input type="radio" checked={e.target === "folder"} onChange={() => set({ target: "folder" })} />Any folder or drive</label>
        {e.target === "folder" && <div className="row"><input className="input grow" value={e.folder} onChange={(x) => set({ folder: x.target.value })} placeholder="Pick a folder" aria-label="Export folder" /><button className="btn btn-sm" onClick={() => void studio.pickFolder("Export voice lines to…").then((f) => f && set({ folder: f }))}>Choose…</button></div>}
        <label className="row"><input type="radio" checked={e.target === "godot"} onChange={() => set({ target: "godot" })} />Straight into a Godot game</label>
        {e.target === "godot" && (
          <>
            <div className="row"><input className="input grow" value={e.godotProject} onChange={(x) => set({ godotProject: x.target.value })} placeholder="The game's folder (with project.godot)" aria-label="Godot project folder" /><button className="btn btn-sm" onClick={() => void studio.pickFolder("Your Godot project's folder").then((f) => f && set({ godotProject: f }))}>Choose…</button></div>
            <input className="input" value={e.godotDir} onChange={(x) => set({ godotDir: x.target.value })} placeholder="res://audio/dialogue" aria-label="Folder inside the game" />
            <p className="small muted">Files get numbered names (001_guard_halt.ogg) and a voice_lines.json with res:// paths. Nothing is written outside the game folder.</p>
          </>
        )}
      </div>
      <div className="card">
        <h3>Format and mix</h3>
        <div className="row">
          <label className="small">Format <select className="input" value={e.format} onChange={(x) => set({ format: x.target.value as "wav" | "mp3" | "ogg" })}><option value="wav">WAV</option><option value="mp3">MP3</option><option value="ogg">OGG (Godot)</option></select></label>
          <label className="small">Subtitles <select className="input" value={e.subtitles} onChange={(x) => set({ subtitles: x.target.value as Project["export"]["subtitles"] })}><option value="none">None</option><option value="srt">SRT</option><option value="vtt">WebVTT</option><option value="both">Both</option></select></label>
        </div>
        <label className="row toggle"><input type="checkbox" checked={e.level} onChange={(x) => set({ level: x.target.checked })} />Even out the volume ({e.levelLufs} LUFS)</label>
        <label className="row toggle"><input type="checkbox" checked={e.denoise} onChange={(x) => set({ denoise: x.target.checked })} />Clean up noise</label>
        <Slider label="Fade in" value={e.fadeIn} min={0} max={1} step={0.05} fmt={(v) => `${v.toFixed(2)} s`} onChange={(v) => set({ fadeIn: v })} />
        <Slider label="Fade out" value={e.fadeOut} min={0} max={1} step={0.05} fmt={(v) => `${v.toFixed(2)} s`} onChange={(v) => set({ fadeOut: v })} />
        <label className="row toggle"><input type="checkbox" checked={e.combined} onChange={(x) => set({ combined: x.target.checked })} />Also one joined file (narration, a video's voice track)</label>
        {e.combined && (
          <>
            <Slider label="Gap between lines" value={e.gap} min={0} max={2} step={0.05} fmt={(v) => `${v.toFixed(2)} s`} onChange={(v) => set({ gap: v })} />
            <div className="row"><input className="input grow" value={e.music} onChange={(x) => set({ music: x.target.value })} placeholder="Background music (optional; it ducks under the voice)" aria-label="Background music" /><button className="btn btn-sm" onClick={() => void studio.pickFile("music").then((f) => f && set({ music: f }))}>Choose…</button></div>
            {e.music && <Slider label="Music level" value={e.musicDb} min={-30} max={0} step={1} fmt={(v) => `${v} dB`} onChange={(v) => set({ musicDb: v })} />}
          </>
        )}
        {lines[0] && <button className="btn btn-sm" onClick={() => void props.run("Making a preview…", async () => { await playUrl(await studio.previewFx(`${p.id}/${lines[0].file}`, mixFx(e))); })}>Hear the first line with this mix</button>}
      </div>
      <div className="card">
        <h3>Export</h3>
        <p className="small">{lines.length} lines ready{missing ? ` · ${missing} without a take (skipped)` : ""}.</p>
        <button className="btn btn-primary" disabled={!lines.length || (e.target === "folder" && !e.folder) || (e.target === "godot" && !e.godotProject)} onClick={() => void props.run("Exporting…", async () => { const r = await exportProject(p); setResult({ folder: r.folder, files: r.files.length, combined: r.combined }); })}>Export {lines.length} lines</button>
        {result && <p className="small">Saved {result.files} files{result.combined ? " and the joined file" : ""} in {result.folder}. <button className="link-btn small" onClick={() => void studio.openFolder(result.folder)}>Open folder</button></p>}
      </div>
    </div>
  );
}

type DesignMode = "describe" | "sliders" | "mix" | "recording";

function NewVoice(props: { voices: VoiceOption[]; library: unknown; seed: { description: string } | null; onSaved: () => void; onError: (e: string) => void }) {
  const [mode, setMode] = useState<DesignMode>("describe");
  const [desc, setDesc] = useState(props.seed?.description ?? "");
  const [useAi, setUseAi] = useState(true);
  const [params, setParams] = useState<VoiceParams>({ ...DEFAULT_PARAMS });
  const [notes, setNotes] = useState<string[]>([]);
  const [live, setLive] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [mix, setMix] = useState<{ key: string; weight: number }[]>([{ key: "", weight: 1 }, { key: "", weight: 1 }]);
  const [rec, setRec] = useState("");
  const [consent, setConsent] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [forChatterbox, setForChatterbox] = useState(true);
  const [name, setName] = useState("");
  const [about, setAbout] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  const mixable = props.voices.filter((v) => v.recipe);

  const fromWords = async (text: string) => {
    const kw = parseDescription(text);
    let p = kw.params;
    const extra: string[] = [];
    if (useAi) {
      setBusy("The local AI is reading the description…");
      try {
        const pr = buildDesignPrompt(text);
        const ans = parseDesignAnswer(String(await studio.ai(pr.system, pr.user, 300)));
        if (ans.ok) p = mergeParams(kw.params, ans); else extra.push("The local AI's answer couldn't be used, so only the word list was used.");
      } catch { extra.push("The local AI didn't answer, so only the word list was used."); }
      finally { setBusy(null); }
    }
    setParams(p); setNotes([...kw.notes, ...extra]); setMode("sliders");
    if (!name) setName(text.split(/[,.]/)[0].replace(/^(a|an|the)\s+/i, "").slice(0, 30));
    setAbout(text);
  };
  useEffect(() => { if (props.seed?.description) { setDesc(props.seed.description); void fromWords(props.seed.description); } }, [props.seed]);

  const recipe = (): DesignRecipe | null => {
    if (mode === "mix") {
      const r = mixRecipes(mix.filter((m) => m.key).map((m) => ({ voice: { key: m.key, name: props.voices.find((v) => v.key === m.key)?.name ?? m.key, engine: props.voices.find((v) => v.key === m.key)?.engine, design: { kokoro_mix: props.voices.find((v) => v.key === m.key)?.recipe?.mix } }, weight: m.weight })));
      if (!r.ok) { props.onError(r.problems.join(" ")); return null; }
      const first = props.voices.find((v) => v.key === mix[0].key);
      return { mix: r.mix, lang: first?.recipe?.lang ?? "us", speed: r.speed, pitchSemitones: 0, roughness: 0, effects: [] };
    }
    return paramsToRecipe(params);
  };
  const preview = async () => {
    const r = recipe();
    if (!r) return;
    setBusy("Making a preview…");
    try { await playUrl(await studio.previewDesign(r, referenceText(params).split(". ").slice(0, 2).join(". ") + ".")); } catch (e) { props.onError(errorText(e)); } finally { setBusy(null); }
  };
  // Live preview while sliders move (after they stop for a moment).
  const liveTimer = useRef<number | null>(null);
  const firstParams = useRef(true);
  useEffect(() => {
    // Only when a setting changes (not when the page opens).
    if (firstParams.current) { firstParams.current = false; return; }
    if (mode !== "sliders" || !live) return;
    if (liveTimer.current) window.clearTimeout(liveTimer.current);
    liveTimer.current = window.setTimeout(() => void preview(), 900);
    return () => { if (liveTimer.current) window.clearTimeout(liveTimer.current); };
  }, [params]);

  const save = async () => {
    const ids = (Array.isArray((props.library as { voices?: unknown[] })?.voices) ? (props.library as { voices: { id?: string }[] }).voices : []).map((v) => v.id ?? "");
    const id = uniqueVoiceId(name, ids);
    const base = { id, name: name.trim(), gender: params.gender, accent: params.accent === "gb" ? "British" : "American", styles: about.split(/[,;]/).map((s) => s.trim().toLowerCase()).filter((s) => s && s.length < 20).slice(0, 6), description: about.trim() };
    setBusy("Making the voice (reference clip, then the Orpheus copy)…");
    try {
      let res: { voice: string };
      if (mode === "recording") {
        res = await invoke<{ voice: string }>("vs_make_voice", { req: { voice: { ...base, source: "own" }, recording: rec, consent, transcript, chatterbox: forChatterbox } });
      } else {
        const r = recipe();
        if (!r) return;
        res = await invoke<{ voice: string }>("vs_make_voice", { req: { voice: { ...base, source: "designed", design: { kokoro_mix: r.mix, kokoro_speed: r.speed, pitch_semitones: r.pitchSemitones, roughness: r.roughness, effects: r.effects, lang: r.lang, params } }, recipe: r, transcript: referenceText(params) } });
      }
      setSaved(res.voice);
      props.onSaved();
    } catch (e) { props.onError(errorText(e)); } finally { setBusy(null); }
  };

  return (
    <div className="lvs-design">
      <div className="seg" role="tablist" aria-label="How to make the voice">
        {([["describe", "Describe it"], ["sliders", "Sliders"], ["mix", "Mix voices"], ["recording", "From my recording"]] as [DesignMode, string][]).map(([id, l]) => <button key={id} role="tab" aria-selected={mode === id} className={mode === id ? "on" : ""} onClick={() => setMode(id)}>{l}</button>)}
      </div>
      {busy && <p className="small muted" role="status">{busy}</p>}
      {mode === "describe" && (
        <div className="card">
          <textarea className="input" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="gruff old pirate, deep, slow, raspy" aria-label="Describe the voice" />
          <label className="row toggle small"><input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} />Let the local AI read the description too</label>
          <button className="btn btn-primary" disabled={!desc.trim() || !!busy} onClick={() => void fromWords(desc)}>Make settings from this</button>
          <p className="small muted">Voices are original: made from blended synthetic voices, never copied from a real person.</p>
        </div>
      )}
      {mode === "sliders" && (
        <div className="card">
          {notes.map((n) => <p key={n} className="small muted">{n}</p>)}
          <div className="row">
            <label className="small">Gender <select className="input" value={params.gender} onChange={(e) => setParams({ ...params, gender: e.target.value as VoiceParams["gender"] })}><option value="female">Female</option><option value="male">Male</option><option value="neutral">Neutral</option></select></label>
            <label className="small">Accent <select className="input" value={params.accent} onChange={(e) => setParams({ ...params, accent: e.target.value as VoiceParams["accent"] })}><option value="us">American</option><option value="gb">British</option></select></label>
            <label className="row toggle small"><input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} />Live preview</label>
          </div>
          <div className="lvs-sliders">
            <Slider label="Age" value={params.age} min={0} max={1} step={0.05} fmt={(v) => (v < 0.2 ? "child" : v < 0.4 ? "young" : v < 0.7 ? "adult" : "old")} onChange={(v) => setParams({ ...params, age: v })} />
            <Slider label="Pitch" value={params.pitch} min={-1} max={1} step={0.05} fmt={(v) => (v < -0.4 ? "deep" : v > 0.4 ? "high" : "middle")} onChange={(v) => setParams({ ...params, pitch: v })} />
            <Slider label="Energy" value={params.energy} min={0} max={1} step={0.05} onChange={(v) => setParams({ ...params, energy: v })} />
            <Slider label="Roughness" value={params.roughness} min={0} max={1} step={0.05} onChange={(v) => setParams({ ...params, roughness: v })} />
            <Slider label="Speed" value={params.speed} min={0.7} max={1.3} step={0.05} onChange={(v) => setParams({ ...params, speed: v })} />
          </div>
          <FxChips value={params.effects} onChange={(effects) => setParams({ ...params, effects })} />
          <p className="small muted">Blend: {Object.entries(paramsToRecipe(params).mix).map(([k, w]) => `${k} ${Math.round(w * 100)}%`).join(", ")}{paramsToRecipe(params).pitchSemitones ? ` · pitch ${paramsToRecipe(params).pitchSemitones > 0 ? "+" : ""}${paramsToRecipe(params).pitchSemitones}` : ""}</p>
          <button className="btn btn-sm" disabled={!!busy} onClick={() => void preview()}>Preview</button>
        </div>
      )}
      {mode === "mix" && (
        <div className="card">
          <p className="small muted">Blend two or more voices that have a Kokoro recipe (Kokoro voices and designed voices).</p>
          {mix.map((m, i) => (
            <div key={i} className="row">
              <VoiceSelect voices={mixable} value={m.key} onChange={(v) => setMix(mix.map((x, k) => (k === i ? { ...x, key: v?.key ?? "" } : x)))} />
              <Slider label="Weight" value={m.weight} min={0} max={1} step={0.05} onChange={(w) => setMix(mix.map((x, k) => (k === i ? { ...x, weight: w } : x)))} />
              {mix.length > 2 && <button className="icon-btn" aria-label="Remove" onClick={() => setMix(mix.filter((_, k) => k !== i))}>✕</button>}
            </div>
          ))}
          <div className="row"><button className="btn btn-sm" disabled={mix.length >= 5} onClick={() => setMix([...mix, { key: "", weight: 0.5 }])}>+ Add a voice</button><button className="btn btn-sm" disabled={!!busy} onClick={() => void preview()}>Preview</button></div>
        </div>
      )}
      {mode === "recording" && (
        <div className="card">
          <p className="small">Only your own voice, or a voice you have the right to use. Clips of celebrities, actors or characters are refused.</p>
          <div className="row"><input className="input grow" value={rec} onChange={(e) => setRec(e.target.value)} placeholder="A clear recording, 6 to 12 seconds" aria-label="Recording" /><button className="btn btn-sm" onClick={() => void studio.pickFile("audio").then((f) => f && setRec(f))}>Choose…</button></div>
          <label className="row toggle"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />This is my own voice, or I have the right to use it.</label>
          <textarea className="input" rows={2} value={transcript} onChange={(e) => setTranscript(e.target.value)} placeholder="Exactly what the recording says" aria-label="What the recording says" />
          <div className="row">
            <button className="btn btn-sm" disabled={!rec || !!busy} onClick={() => { setBusy("Listening…"); void invoke<string>("vs_transcribe", { path: rec }).then(setTranscript).catch((e) => props.onError(errorText(e))).finally(() => setBusy(null)); }}>Write it down for me</button>
            <label className="row toggle small"><input type="checkbox" checked={forChatterbox} onChange={(e) => setForChatterbox(e.target.checked)} />Also for Chatterbox</label>
          </div>
        </div>
      )}
      <div className="card">
        <h3>Save to the Voice Library</h3>
        <div className="row"><input className="input grow" value={name} onChange={(e) => setName(e.target.value)} placeholder="Voice name (e.g. Old Pirate)" aria-label="Voice name" /></div>
        <input className="input" value={about} onChange={(e) => setAbout(e.target.value)} placeholder="Describe it (styles, separated by commas)" aria-label="Voice description" />
        <button className="btn btn-primary" disabled={!name.trim() || !!busy || mode === "describe" || (mode === "recording" && (!rec || !consent || transcript.trim().length < 10))} onClick={() => void save()}>Make and save the voice</button>
        {saved && <p className="small">Saved as {saved} (Original). <button className="link-btn small" onClick={() => void sayWith({ engine: "orpheus", voice: saved }, SAMPLE).then(playUrl).catch((e) => props.onError(errorText(e)))}>Hear it in Orpheus</button></p>}
      </div>
    </div>
  );
}

function LinesLibrary(props: { project: Project | null; onAdd: (text: string, character: string) => void; onError: (e: string) => void }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Awaited<ReturnType<typeof studio.lines>>>([]);
  const search = () => void studio.lines(q).then(setRows).catch((e) => props.onError(errorText(e)));
  useEffect(search, []);
  return (
    <div className="card">
      <div className="row"><input className="input grow" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} placeholder="Search your generated lines (words, character, project)" aria-label="Search lines" /><button className="btn" onClick={search}>Search</button></div>
      <ul className="lvs-tlist">
        {rows.map((r) => (
          <li key={r.project + r.lineId}>
            <button className="btn btn-sm" onClick={() => void playFile(r.file).catch((e) => props.onError(errorText(e)))}>▶</button>
            <span className="grow"><b>{r.character}</b> {r.text}<small className="muted"> · {r.projectName} · {r.seconds.toFixed(1)} s</small></span>
            <button className="btn btn-sm btn-ghost" onClick={() => void navigator.clipboard.writeText(r.file)}>Copy path</button>
            {props.project && <button className="btn btn-sm" onClick={() => props.onAdd(r.text, r.character)}>Reuse in {props.project.name}</button>}
          </li>
        ))}
        {!rows.length && <li className="muted small">No generated lines found.</li>}
      </ul>
    </div>
  );
}
