// 5.7: Voice Studio, ElevenLabs inside Omnex (owner: "a full voice-lab integration … fully use ElevenLabs
// from my app"). Speak, your voices, Voice Design, instant cloning, the Voice Library, voice changer, sound
// effects, audio isolation, speech to text and history. The account card is shared with Accounts and
// Connections. Backend: src-tauri/src/elevenlabs.rs.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api, errorText, NAVIGATE } from "../lib/api";

export interface ElStatus { connected: boolean; source: string | null; tier: string | null; used: number; limit: number; resetsAt: number | null; voiceSlotsUsed: number | null; voiceLimit: number | null; canClone: boolean; canProfessional: boolean; name: string | null; error: string | null }
interface Voice { voiceId: string; name: string; category: string | null; description: string | null; labels: [string, string][]; previewUrl: string | null }
interface Settings { stability: number; similarityBoost: number; style: number; useSpeakerBoost: boolean; speed: number }
interface Clip { dataUrl: string; path: string; bytes: number }
interface Model { modelId: string; name: string; description: string | null; tts: boolean; sts: boolean; languages: number }
interface LibVoice { publicOwnerId: string; voiceId: string; name: string; description: string | null; accent: string | null; gender: string | null; age: string | null; useCase: string | null; language: string | null; previewUrl: string | null; addedBy: number | null }
interface Hist { id: string; voiceName: string | null; text: string | null; modelId: string | null; at: number; chars: number | null; source: string | null }

const DEFAULTS: Settings = { stability: 0.5, similarityBoost: 0.75, style: 0, useSpeakerBoost: true, speed: 1 };
export const VOICE_DEFAULT_KEY = "voice.defaultVoice";

export function useElStatus(): [ElStatus | null, () => void] {
  const [s, setS] = useState<ElStatus | null>(null);
  const load = () => void invoke<ElStatus>("el_status").then(setS).catch(() => setS(null));
  useEffect(load, []);
  return [s, load];
}

function useVoices(on: boolean): [Voice[], () => void] {
  const [v, setV] = useState<Voice[]>([]);
  const load = () => { if (on) void invoke<Voice[]>("el_voices").then(setV).catch(() => {}); };
  useEffect(load, [on]);
  return [v, load];
}

/** Plays an ElevenLabs preview (fetched by the backend: the app blocks remote audio). */
function PreviewButton(props: { url: string | null }) {
  const [busy, setBusy] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  if (!props.url) return null;
  const play = async () => {
    if (audio.current && !audio.current.paused) { audio.current.pause(); return; }
    setBusy(true);
    try { const d = await invoke<string>("el_preview", { url: props.url }); audio.current = new Audio(d); await audio.current.play(); } catch { /* ignore */ } finally { setBusy(false); }
  };
  return <button className="icon-btn" onClick={() => void play()} title="Play a preview" aria-label="Play a preview">{busy ? "…" : "▶"}</button>;
}

function Player(props: { clip: Clip | null; label?: string }) {
  if (!props.clip) return null;
  return (
    <div className="vs-player">
      <audio controls autoPlay src={props.clip.dataUrl} />
      <span className="muted small grow">{props.label ?? "Saved in Omnex's voice folder"} · {(props.clip.bytes / 1024).toFixed(0)} KB</span>
      <button className="btn btn-sm" onClick={() => void invoke("el_save_as", { path: props.clip!.path })}>Save as…</button>
    </div>
  );
}

/** Connect / plan card (Voice Studio, Accounts → ElevenLabs, Connections). */
export function ElevenLabsAccount(props: { compact?: boolean; onChange?: () => void }) {
  const [s, reload] = useElStatus();
  const [key, setKey] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const save = async () => {
    try { await api.credentialStore("elevenlabs", key.trim()); setKey(""); setMsg("Connected."); reload(); props.onChange?.(); } catch (e) { setMsg(errorText(e)); }
  };
  const remove = async () => { try { await api.credentialDelete("elevenlabs"); setMsg("Signed out of ElevenLabs on this computer."); reload(); props.onChange?.(); } catch (e) { setMsg(errorText(e)); } };
  if (!s) return <div className="card vs-account"><p className="muted">Checking ElevenLabs…</p></div>;
  const pct = s.limit > 0 ? (s.used / s.limit) * 100 : 0;
  return (
    <div className="card vs-account">
      <div className="row"><span className="vs-logo" aria-hidden>❚❚</span><h3 className="grow">ElevenLabs{s.name ? ` · ${s.name}` : ""}</h3>{s.tier && <span className="badge">{s.tier}</span>}</div>
      {s.connected && !s.error ? (
        <>
          <div className="row small"><span className="grow">{s.used.toLocaleString()} of {s.limit.toLocaleString()} characters this period{s.resetsAt ? ` · resets ${new Date(s.resetsAt).toLocaleDateString([], { month: "short", day: "numeric" })}` : ""}</span><b>{Math.round(pct)}%</b></div>
          <div className="plan-meter"><i className={pct >= 100 ? "bad" : pct >= 80 ? "warn" : "ok"} style={{ width: `${Math.min(100, pct)}%` }} /></div>
          <p className="muted small">{s.voiceSlotsUsed !== null ? `${s.voiceSlotsUsed} of ${s.voiceLimit} voice slots used · ` : ""}Instant cloning {s.canClone ? "included" : "not in your plan"}{s.source === "environment" ? " · key from ELEVENLABS_API_KEY" : " · key in your system vault"}</p>
          <div className="row">
            {!props.compact && <span className="grow" />}
            {props.compact && <button className="btn btn-sm btn-primary" onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "voice" }))}>🎙 Open Voice Studio</button>}
            {s.source === "vault" && <button className="btn btn-sm btn-ghost" onClick={() => void remove()}>Sign out</button>}
          </div>
        </>
      ) : (
        <>
          {s.error && <p className="small tone-warn">{s.error}</p>}
          <p className="muted small">Paste your ElevenLabs API key (elevenlabs.io → Profile → API keys). It's stored in your system's credential vault; Omnex never shows it again.</p>
          <div className="row">
            <input className="input grow" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="ElevenLabs API key" aria-label="ElevenLabs API key" />
            <button className="btn btn-primary" disabled={key.trim().length < 8} onClick={() => void save()}>Connect</button>
          </div>
          <button className="link-btn small" onClick={() => void invoke("el_open_site", { page: "keys" }).catch(() => {})}>Get an API key on elevenlabs.io →</button>
        </>
      )}
      {msg && <p className="small muted">{msg}</p>}
    </div>
  );
}

type Tab = "speak" | "voices" | "design" | "clone" | "library" | "convert" | "sfx" | "history";
const TABS: [Tab, string, string][] = [
  ["speak", "🗣", "Speak"], ["voices", "◉", "My voices"], ["design", "✦", "Voice Design"], ["clone", "⧉", "Clone a voice"],
  ["library", "▦", "Voice Library"], ["convert", "⇄", "Voice changer & tools"], ["sfx", "✺", "Sound effects"], ["history", "⏱", "History"],
];

function VoiceSelect(props: { voices: Voice[]; value: string; onChange: (v: string) => void }) {
  return (
    <select className="input" value={props.value} onChange={(e) => props.onChange(e.target.value)} aria-label="Voice">
      {!props.value && <option value="">Choose a voice…</option>}
      {props.voices.map((v) => <option key={v.voiceId} value={v.voiceId}>{v.name}{v.category && v.category !== "premade" ? ` (${v.category})` : ""}</option>)}
    </select>
  );
}

function Slider(props: { label: string; value: number; min?: number; max?: number; step?: number; hint: string; onChange: (v: number) => void }) {
  return (
    <label className="vs-slider" title={props.hint}>
      <span className="row small"><span className="grow">{props.label}</span><b>{props.value.toFixed(2)}</b></span>
      <input type="range" min={props.min ?? 0} max={props.max ?? 1} step={props.step ?? 0.01} value={props.value} onChange={(e) => props.onChange(Number(e.target.value))} />
    </label>
  );
}

/** Microphone recording → a file path the backend can upload. */
function Recorder(props: { onFile: (path: string) => void }) {
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const buf = await new Blob(chunks, { type: "audio/webm" }).arrayBuffer();
        let bin = ""; new Uint8Array(buf).forEach((b) => (bin += String.fromCharCode(b)));
        props.onFile(await invoke<string>("el_save_recording", { dataBase64: btoa(bin) }));
      };
      r.start(); setRec(r); setErr(null);
    } catch (e) { setErr(errorText(e)); }
  };
  return <>{rec ? <button className="btn btn-sm btn-danger" onClick={() => { rec.stop(); setRec(null); }}>■ Stop recording</button> : <button className="btn btn-sm" onClick={() => void start()}>● Record</button>}{err && <span className="small tone-warn">{err}</span>}</>;
}

const fileName = (p: string) => p.split(/[\\/]/).pop() ?? p;

export function VoiceStudioPage() {
  const [status, reloadStatus] = useElStatus();
  const on = !!status?.connected && !status.error;
  const [voices, reloadVoices] = useVoices(on);
  const [tab, setTab] = useState<Tab>("speak");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async <T,>(f: () => Promise<T>): Promise<T | undefined> => { setBusy(true); setErr(null); try { return await f(); } catch (e) { setErr(errorText(e)); return undefined; } finally { setBusy(false); } };

  // speak
  const [voice, setVoice] = useState("");
  const [models, setModels] = useState<Model[]>([]);
  const [model, setModel] = useState("eleven_multilingual_v2");
  const [text, setText] = useState("");
  const [set, setSet] = useState<Settings>(DEFAULTS);
  const [clip, setClip] = useState<Clip | null>(null);
  // If the key can't list models (keys with limited permissions), offer the main ones anyway.
  useEffect(() => {
    const fallback: Model[] = [["eleven_multilingual_v2", "Eleven Multilingual v2"], ["eleven_v3", "Eleven v3"], ["eleven_flash_v2_5", "Eleven Flash v2.5 (fastest)"], ["eleven_turbo_v2_5", "Eleven Turbo v2.5"]].map(([modelId, name]) => ({ modelId, name, description: null, tts: true, sts: false, languages: 0 }));
    if (on) void invoke<Model[]>("el_models").then((m) => setModels(m.filter((x) => x.tts))).catch(() => setModels(fallback));
  }, [on]);
  useEffect(() => { void api.settingsAll().then((s) => { if (s[VOICE_DEFAULT_KEY]) setVoice(s[VOICE_DEFAULT_KEY]); }).catch(() => {}); }, []);
  useEffect(() => { if (!voice && voices.length) setVoice(voices[0].voiceId); }, [voices, voice]);
  useEffect(() => { if (voice && on) void invoke<Settings>("el_voice_settings", { voiceId: voice }).then(setSet).catch(() => setSet(DEFAULTS)); }, [voice, on]);

  // voices
  const [editing, setEditing] = useState<{ id: string; name: string; description: string } | null>(null);
  // design
  const [desc, setDesc] = useState("");
  const [designText, setDesignText] = useState("");
  const [previews, setPreviews] = useState<{ generatedVoiceId: string; dataUrl: string; duration: number | null }[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  // clone
  const [cloneName, setCloneName] = useState("");
  const [cloneDesc, setCloneDesc] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const [noise, setNoise] = useState(true);
  // library
  const [q, setQ] = useState("");
  const [gender, setGender] = useState("");
  const [lib, setLib] = useState<LibVoice[]>([]);
  // convert / sfx
  const [src, setSrc] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [sfx, setSfx] = useState("");
  const [secs, setSecs] = useState(0);
  // history
  const [hist, setHist] = useState<Hist[]>([]);
  const [after, setAfter] = useState<string | null>(null);
  const [playing, setPlaying] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    if (!on) return;
    if (tab === "history" && !hist.length) void run(async () => { const [h, n] = await invoke<[Hist[], string | null]>("el_history", { after: null }); setHist(h); setAfter(n); });
    if (tab === "library" && !lib.length) void run(async () => setLib((await invoke<[LibVoice[], boolean]>("el_library", { search: null, gender: null, page: 0 }))[0]));
  }, [tab, on]);

  const pct = status && status.limit > 0 ? (status.used / status.limit) * 100 : 0;
  const v = voices.find((x) => x.voiceId === voice);
  return (
    <div className="page voice-studio">
      <div className="row"><h1 className="grow">Voice Studio</h1>
        {on && <span className="vs-credits" title="ElevenLabs characters used this period"><span className="plan-meter"><i className={pct >= 80 ? "warn" : "ok"} style={{ width: `${Math.min(100, pct)}%` }} /></span>{status!.used.toLocaleString()} / {status!.limit.toLocaleString()} chars</span>}
        <button className="btn btn-sm btn-ghost" onClick={() => void invoke("el_open_site", { page: "voicelab" })}>elevenlabs.io ↗</button>
        <button className="btn btn-sm btn-ghost" onClick={() => void invoke("el_open_folder")}>Open voice folder</button>
      </div>
      <p className="muted">ElevenLabs inside Omnex: speak with any voice, design and clone voices, browse the Voice Library, change voices in recordings, make sound effects and transcribe audio.</p>
      {!on && <ElevenLabsAccount onChange={() => { reloadStatus(); reloadVoices(); }} />}
      {on && (
        <>
          <div className="seg vs-tabs" role="tablist" aria-label="Voice Studio">
            {TABS.map(([id, icon, label]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}><span aria-hidden>{icon}</span> {label}</button>)}
          </div>
          {err && <div className="alert" role="alert" onClick={() => setErr(null)}>{err}</div>}

          {tab === "speak" && (
            <div className="vs-grid">
              <div className="card">
                <h3>Text to speech</h3>
                <textarea className="input" rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type or paste what the voice should say…" aria-label="Text to speak" />
                <div className="row small muted"><span className="grow">{text.length.toLocaleString()} characters</span>{v && <span>{v.name}</span>}</div>
                <div className="row">
                  <button className="btn btn-primary" disabled={busy || !voice || !text.trim()} onClick={() => void run(async () => setClip(await invoke<Clip>("el_tts", { voiceId: voice, modelId: model, text, settings: set })))}>{busy ? "Generating…" : "▶ Generate speech"}</button>
                  <button className="btn btn-sm btn-ghost" disabled={!voice} onClick={() => void api.settingsSet(VOICE_DEFAULT_KEY, voice)} title="Used for Read aloud in AI Chat">Make this my default voice</button>
                </div>
                <Player clip={clip} />
              </div>
              <div className="card">
                <h3>Voice and settings</h3>
                <label className="small">Voice</label>
                <div className="row"><VoiceSelect voices={voices} value={voice} onChange={setVoice} /><PreviewButton url={v?.previewUrl ?? null} /></div>
                <label className="small">Model</label>
                <select className="input" value={model} onChange={(e) => setModel(e.target.value)} aria-label="Model">{models.map((m) => <option key={m.modelId} value={m.modelId}>{m.name}</option>)}{!models.length && <option value={model}>{model}</option>}</select>
                <Slider label="Stability" value={set.stability} hint="Lower: more expressive; higher: steadier" onChange={(x) => setSet({ ...set, stability: x })} />
                <Slider label="Similarity" value={set.similarityBoost} hint="How closely to match the original voice" onChange={(x) => setSet({ ...set, similarityBoost: x })} />
                <Slider label="Style exaggeration" value={set.style} hint="More style, slower generation" onChange={(x) => setSet({ ...set, style: x })} />
                <Slider label="Speed" value={set.speed} min={0.7} max={1.2} hint="0.7 to 1.2" onChange={(x) => setSet({ ...set, speed: x })} />
                <label className="row toggle"><input type="checkbox" checked={set.useSpeakerBoost} onChange={(e) => setSet({ ...set, useSpeakerBoost: e.target.checked })} />Speaker boost</label>
                <div className="row"><button className="btn btn-sm" disabled={!voice} onClick={() => void run(() => invoke("el_voice_settings_save", { voiceId: voice, settings: set }))}>Save as this voice's defaults</button><button className="btn btn-sm btn-ghost" onClick={() => setSet(DEFAULTS)}>Reset</button></div>
              </div>
            </div>
          )}

          {tab === "voices" && (
            <div className="card">
              <div className="row"><h3 className="grow">My voices ({voices.length})</h3><button className="btn btn-sm btn-ghost" onClick={reloadVoices}>↻</button></div>
              <div className="vs-voices">
                {voices.map((x) => (
                  <div key={x.voiceId} className="vs-voice">
                    <div className="row"><b className="grow">{x.name}</b><span className="badge">{x.category ?? "voice"}</span><PreviewButton url={x.previewUrl} /></div>
                    {x.description && <p className="small muted">{x.description}</p>}
                    <div className="vs-labels">{x.labels.map(([k, val]) => <span key={k} className="chip">{val}</span>)}</div>
                    {editing?.id === x.voiceId ? (
                      <div className="vs-edit">
                        <input className="input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} aria-label="Voice name" />
                        <input className="input" value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} placeholder="Description" aria-label="Description" />
                        <div className="row"><button className="btn btn-sm btn-primary" onClick={() => void run(async () => { await invoke("el_voice_edit", { voiceId: x.voiceId, name: editing.name, description: editing.description }); setEditing(null); reloadVoices(); })}>Save</button><button className="btn btn-sm btn-ghost" onClick={() => setEditing(null)}>Cancel</button></div>
                      </div>
                    ) : (
                      <div className="row">
                        <button className="btn btn-sm" onClick={() => { setVoice(x.voiceId); setTab("speak"); }}>Use</button>
                        {x.category !== "premade" && <button className="btn btn-sm btn-ghost" onClick={() => setEditing({ id: x.voiceId, name: x.name, description: x.description ?? "" })}>Edit</button>}
                        {x.category !== "premade" && <button className="btn btn-sm btn-ghost danger-text" onClick={() => { if (window.confirm(`Delete the voice "${x.name}" from your ElevenLabs account? This can't be undone.`)) void run(async () => { await invoke("el_voice_delete", { voiceId: x.voiceId }); reloadVoices(); }); }}>Delete</button>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "design" && (
            <div className="card">
              <h3>Voice Design</h3>
              <p className="muted small">Describe the voice you want (age, accent, tone, pace, setting). ElevenLabs makes three voices to choose from; save the one you like to your voices.</p>
              <textarea className="input" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="A calm, warm male narrator in his 40s with a slight British accent, speaking slowly like a documentary host" aria-label="Voice description" />
              <textarea className="input" rows={2} value={designText} onChange={(e) => setDesignText(e.target.value)} placeholder="Optional: what the previews should say (100+ characters), or leave empty for a sample line" aria-label="Preview text" />
              <button className="btn btn-primary" disabled={busy || desc.trim().length < 20} onClick={() => void run(async () => setPreviews(await invoke("el_design", { description: desc, text: designText || null })))}>{busy ? "Designing…" : "✦ Design voices"}</button>
              {previews.length > 0 && (
                <div className="vs-previews">
                  {previews.map((p, i) => (
                    <div key={p.generatedVoiceId} className="vs-preview">
                      <b>Voice {i + 1}</b>
                      <audio controls src={p.dataUrl} />
                      <div className="row">
                        <input className="input grow" value={names[p.generatedVoiceId] ?? ""} onChange={(e) => setNames({ ...names, [p.generatedVoiceId]: e.target.value })} placeholder="Name to save as" aria-label={`Name for voice ${i + 1}`} />
                        <button className="btn btn-sm btn-primary" disabled={!(names[p.generatedVoiceId] ?? "").trim()} onClick={() => void run(async () => { await invoke("el_design_save", { name: names[p.generatedVoiceId].trim(), description: desc, generatedVoiceId: p.generatedVoiceId }); setNames({}); setPreviews([]); reloadVoices(); setTab("voices"); })}>Save</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === "clone" && (
            <div className="card">
              <h3>Clone a voice (instant)</h3>
              <p className="muted small">Add one to a few minutes of clean speech from one person. Only clone voices you have the right to use.{status && !status.canClone ? " Your current ElevenLabs plan doesn't include instant cloning." : ""}</p>
              <input className="input" value={cloneName} onChange={(e) => setCloneName(e.target.value)} placeholder="Voice name" aria-label="Voice name" />
              <input className="input" value={cloneDesc} onChange={(e) => setCloneDesc(e.target.value)} placeholder="Description (optional)" aria-label="Description" />
              <div className="row">
                <button className="btn btn-sm" onClick={() => void run(async () => setFiles([...files, ...(await invoke<string[]>("el_pick_audio", { many: true }))]))}>+ Add recordings</button>
                <Recorder onFile={(p) => setFiles((f) => [...f, p])} />
                <label className="row toggle"><input type="checkbox" checked={noise} onChange={(e) => setNoise(e.target.checked)} />Remove background noise</label>
              </div>
              {files.length > 0 && <ul className="vs-files">{files.map((f) => <li key={f}><span className="grow">{fileName(f)}</span><button className="icon-btn" onClick={() => setFiles(files.filter((x) => x !== f))} aria-label="Remove">✕</button></li>)}</ul>}
              <button className="btn btn-primary" disabled={busy || !cloneName.trim() || !files.length} onClick={() => void run(async () => { await invoke("el_clone", { name: cloneName.trim(), description: cloneDesc, files, removeNoise: noise }); setFiles([]); setCloneName(""); reloadVoices(); setTab("voices"); })}>{busy ? "Cloning…" : "Create voice"}</button>
            </div>
          )}

          {tab === "library" && (
            <div className="card">
              <div className="row">
                <input className="input grow" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void run(async () => setLib((await invoke<[LibVoice[], boolean]>("el_library", { search: q, gender, page: 0 }))[0]))} placeholder="Search the Voice Library (e.g. narrator, calm, British)" aria-label="Search voices" />
                <select className="input" value={gender} onChange={(e) => setGender(e.target.value)} aria-label="Gender"><option value="">Any voice</option><option value="female">Female</option><option value="male">Male</option><option value="neutral">Neutral</option></select>
                <button className="btn" onClick={() => void run(async () => setLib((await invoke<[LibVoice[], boolean]>("el_library", { search: q, gender, page: 0 }))[0]))}>Search</button>
              </div>
              <div className="vs-voices">
                {lib.map((x) => (
                  <div key={x.publicOwnerId + x.voiceId} className="vs-voice">
                    <div className="row"><b className="grow">{x.name}</b><PreviewButton url={x.previewUrl} /></div>
                    <div className="vs-labels">{[x.gender, x.age, x.accent, x.useCase, x.language].filter(Boolean).map((l) => <span key={l} className="chip">{l}</span>)}</div>
                    {x.description && <p className="small muted">{x.description.slice(0, 140)}</p>}
                    <div className="row"><span className="muted small grow">{x.addedBy ? `${x.addedBy.toLocaleString()} added` : ""}</span><button className="btn btn-sm" onClick={() => void run(async () => { await invoke("el_library_add", { publicOwnerId: x.publicOwnerId, voiceId: x.voiceId, name: x.name }); reloadVoices(); })}>+ Add to my voices</button></div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "convert" && (
            <div className="vs-grid">
              <div className="card">
                <h3>Your audio</h3>
                <div className="row">
                  <button className="btn btn-sm" onClick={() => void run(async () => { const p = await invoke<string[]>("el_pick_audio", { many: false }); if (p[0]) setSrc(p[0]); })}>Choose a file…</button>
                  <Recorder onFile={setSrc} />
                </div>
                <p className="small">{src ? fileName(src) : <span className="muted">No audio chosen yet.</span>}</p>
                <h3>Voice changer</h3>
                <div className="row"><VoiceSelect voices={voices} value={voice} onChange={setVoice} /><button className="btn btn-primary" disabled={busy || !src || !voice} onClick={() => void run(async () => setClip(await invoke<Clip>("el_sts", { voiceId: voice, file: src, removeNoise: true })))}>Change voice</button></div>
                <h3>Clean up</h3>
                <button className="btn" disabled={busy || !src} onClick={() => void run(async () => setClip(await invoke<Clip>("el_isolate", { file: src })))}>Remove background noise and music</button>
                <h3>Speech to text</h3>
                <button className="btn" disabled={busy || !src} onClick={() => void run(async () => { const [t, lang] = await invoke<[string, string | null]>("el_transcribe", { file: src }); setTranscript(`${lang ? `[${lang}] ` : ""}${t}`); })}>Transcribe</button>
              </div>
              <div className="card">
                <h3>Result</h3>
                {busy && <p className="muted">Working…</p>}
                <Player clip={clip} />
                {transcript && <><textarea className="input" rows={8} readOnly value={transcript} aria-label="Transcript" /><button className="btn btn-sm" onClick={() => void navigator.clipboard.writeText(transcript)}>Copy</button></>}
                {!clip && !transcript && !busy && <p className="muted small">Results appear here and are saved in Omnex's voice folder.</p>}
              </div>
            </div>
          )}

          {tab === "sfx" && (
            <div className="card">
              <h3>Sound effects</h3>
              <textarea className="input" rows={3} value={sfx} onChange={(e) => setSfx(e.target.value)} placeholder="A heavy wooden door creaks open in an empty stone hall" aria-label="Sound description" />
              <Slider label={secs ? `Length ${secs.toFixed(1)} s` : "Length: automatic"} value={secs} min={0} max={22} step={0.5} hint="0 lets ElevenLabs choose" onChange={setSecs} />
              <button className="btn btn-primary" disabled={busy || !sfx.trim()} onClick={() => void run(async () => setClip(await invoke<Clip>("el_sfx", { text: sfx, seconds: secs || null, influence: null })))}>{busy ? "Making…" : "✺ Make sound"}</button>
              <Player clip={clip} />
            </div>
          )}

          {tab === "history" && (
            <div className="card">
              <div className="row"><h3 className="grow">History</h3><button className="btn btn-sm btn-ghost" onClick={() => void run(async () => { const [h, n] = await invoke<[Hist[], string | null]>("el_history", { after: null }); setHist(h); setAfter(n); })}>↻</button></div>
              <ul className="vs-history">
                {hist.map((h) => (
                  <li key={h.id}>
                    <span className="grow"><b>{h.voiceName ?? "Voice"}</b><small>{h.text?.slice(0, 140) ?? h.source ?? ""}</small><small className="muted">{new Date(h.at).toLocaleString()}{h.chars ? ` · ${h.chars} chars` : ""}{h.modelId ? ` · ${h.modelId}` : ""}</small></span>
                    {playing?.id === h.id ? <audio controls autoPlay src={playing.url} /> : <button className="btn btn-sm" onClick={() => void run(async () => setPlaying({ id: h.id, url: await invoke<string>("el_history_audio", { id: h.id }) }))}>▶ Play</button>}
                  </li>
                ))}
              </ul>
              {after && <button className="btn btn-sm" onClick={() => void run(async () => { const [h, n] = await invoke<[Hist[], string | null]>("el_history", { after }); setHist([...hist, ...h]); setAfter(n); })}>Load more</button>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** 5.7: "Read aloud" for a chat answer with your default ElevenLabs voice (Voice Studio → Make this my default voice). */
export function ReadAloud(props: { text: string }) {
  const [state, setState] = useState<"idle" | "busy" | "playing">("idle");
  const [title, setTitle] = useState("Read aloud with your ElevenLabs voice");
  const audio = useRef<HTMLAudioElement | null>(null);
  const go = async () => {
    if (state === "playing") { audio.current?.pause(); setState("idle"); return; }
    setState("busy");
    try {
      const s = await api.settingsAll();
      let voice = s[VOICE_DEFAULT_KEY];
      if (!voice) voice = (await invoke<Voice[]>("el_voices"))[0]?.voiceId;
      if (!voice) throw new Error("No ElevenLabs voice yet. Open Voice Studio.");
      const plain = speakable(props.text);
      const clip = await invoke<Clip>("el_tts", { voiceId: voice, modelId: "eleven_flash_v2_5", text: plain, settings: null });
      audio.current = new Audio(clip.dataUrl);
      audio.current.onended = () => setState("idle");
      await audio.current.play();
      setState("playing");
    } catch (e) { setTitle(errorText(e)); setState("idle"); }
  };
  return <button className="link-btn" onClick={() => void go()} title={state === "playing" ? "Stop" : title} aria-label={state === "playing" ? "Stop reading" : "Read aloud"}>{state === "busy" ? "…" : state === "playing" ? "■ stop" : "🔊"}</button>;
}

/** Text worth speaking: code blocks become "(code)", Markdown marks go, capped at 2,500 characters. */
export function speakable(text: string): string {
  const fence = String.fromCharCode(96).repeat(3);
  const parts = text.split(fence);
  const prose = parts.map((p, i) => (i % 2 === 1 ? " (code) " : p)).join(" ");
  return prose.replace(/[#*_>|~]+/g, " ").replace(new RegExp(String.fromCharCode(96), "g"), "").replace(/\s+/g, " ").trim().slice(0, 2500);
}
