// Voice Studio: the calls to the backend (src-tauri/src/voice_studio/mod.rs), shared by the Voice Studio page,
// the Code page's Voice panel and voice commands. The rules they follow are tested in the other studio files.
import { invoke } from "@tauri-apps/api/core";
import { askYes } from "../../ask.ts";
import type { DesignRecipe } from "./design.ts";
import { exportList, makeTake, mixFx, prepareTake, updateLine, voiceOptions, type Line, type Project, type StudioInfo, type Take, type VoiceOption } from "./project.ts";
import { nextTakeStep, parseGate, pickBest, type TakeMetrics } from "./takes.ts";

export interface Info extends StudioInfo {
  root: string;
  libraryFile: string;
  ffmpeg: string | null;
  localAi: boolean;
  aiModel: string;
}

export interface TakeOut {
  file: string;
  path: string;
  metrics: TakeMetrics;
  gate: string | null;
  attempts: string | null;
  tookSeconds: number;
}

export interface Summary { id: string; name: string; updatedAt: number; lines: number; takes: number }

export const studio = {
  info: () => invoke<Info>("vs_info"),
  library: () => invoke<unknown>("vs_library_voices"),
  projects: () => invoke<Summary[]>("vs_projects"),
  load: (id: string) => invoke<unknown>("vs_project_load", { id }),
  save: (project: Project) => invoke<void>("vs_project_save", { project }),
  slug: (name: string) => invoke<string>("vs_project_slug", { name }),
  trash: (id: string) => invoke<string>("vs_project_trash", { id }),
  audio: (path: string) => invoke<string>("vs_audio", { path }),
  ai: (system: string, user: string, maxTokens = 800) => invoke<string>("vs_ai", { system, user, maxTokens }),
  pickFolder: (title: string) => invoke<string | null>("vs_pick_folder", { title }),
  pickFile: (kind: "script" | "audio" | "music") => invoke<string | null>("vs_pick_file", { kind }),
  readScript: (path: string) => invoke<[string, string]>("vs_read_script", { path }),
  openFolder: (path: string) => invoke<void>("vs_open_folder", { path }),
  previewDesign: (recipe: DesignRecipe, text: string) => invoke<string>("vs_preview_design", { recipe, text }),
  previewFx: (path: string, fx: Record<string, unknown>) => invoke<string>("vs_preview_fx", { path, fx }),
  lines: (query: string) => invoke<{ project: string; projectName: string; lineId: string; character: string; text: string; file: string; seconds: number; voice: string }[]>("vs_lines_library", { query }),
  godot: (folder: string) => invoke<{ isGodot: boolean; name: string }>("vs_godot_check", { folder }),
};

export async function loadVoices(info: Info): Promise<{ voices: VoiceOption[]; library: unknown }> {
  const library = await studio.library().catch(() => ({ voices: [] }));
  // ElevenLabs voices are offered only when it's connected (they cost money; labeled so in the list).
  let eleven: { voiceId: string; name: string }[] = [];
  try {
    const st = await invoke<{ connected: boolean; error: string | null }>("el_status");
    if (st.connected && !st.error) eleven = await invoke<{ voiceId: string; name: string }[]>("el_voices");
  } catch { /* not connected */ }
  return { voices: voiceOptions(info, library, eleven), library };
}

/** Runs a sound (a data URL) through effects, for hearing a character with its effects. */
export const withFx = (dataUrl: string, fx: Record<string, unknown>) => invoke<string>("vs_fx_data", { dataUrl, fx });

let current: HTMLAudioElement | null = null;
/** Plays a data URL (one sound at a time). Resolves when it ends or is stopped. */
export function playUrl(url: string): Promise<void> {
  current?.pause();
  const a = new Audio(url);
  current = a;
  return new Promise((res) => {
    a.onended = () => res();
    a.onpause = () => res();
    a.onerror = () => res();
    void a.play().catch(() => res());
  });
}
export function stopAudio() {
  current?.pause();
  current = null;
}
export async function playFile(path: string) {
  await playUrl(await studio.audio(path));
}

const ORPHEUS_FT = ["tara", "leah", "jess", "leo", "dan", "mia", "zac", "zoe"];

/** Says a sample with a voice, without saving anything (Kokoro through its recipe; servers through voice_speak_server). */
export async function sayWith(v: { engine: string; voice: string; recipe?: DesignRecipe }, text: string): Promise<string> {
  if (v.engine === "kokoro" || (v.recipe && v.engine === "draft")) {
    const recipe = v.recipe ?? { mix: { [v.voice]: 1 }, lang: v.voice.startsWith("b") ? "gb" : "us", speed: 1, pitchSemitones: 0, roughness: 0, effects: [] };
    return studio.previewDesign(recipe, text);
  }
  const url = v.engine === "chatterbox" ? "http://127.0.0.1:8092" : ORPHEUS_FT.includes(v.voice) ? "http://127.0.0.1:8091" : "http://127.0.0.1:8095";
  return invoke<string>("voice_speak_server", { url, voice: v.voice, text, speed: 1 });
}

/** ElevenLabs is paid: asked once per session before the first paid take. */
let paidOk = false;
export async function confirmPaid(): Promise<boolean> {
  if (paidOk) return true;
  paidOk = await askYes("ElevenLabs costs money: each take uses your ElevenLabs characters. Use it for this session?");
  return paidOk;
}

async function oneTake(p: Project, line: Line, takeNo: number, draft: boolean): Promise<Take> {
  const prep = prepareTake(p, line, takeNo, draft);
  if ("error" in prep) throw new Error(prep.error);
  let out: TakeOut;
  if (prep.req.engine === "elevenlabs") {
    if (!(await confirmPaid())) throw new Error("Skipped: ElevenLabs wasn't confirmed.");
    const clip = await invoke<{ path: string }>("el_tts", { voiceId: prep.req.voice, modelId: "eleven_multilingual_v2", text: prep.req.text, settings: null });
    out = await invoke<TakeOut>("vs_take_import", { project: p.id, lineId: line.id, takeNo, source: clip.path, effects: prep.req.effects });
  } else {
    out = await invoke<TakeOut>("vs_take", { req: prep.req });
  }
  return makeTake({ file: out.file, metrics: out.metrics, gate: parseGate(out.gate, out.attempts) }, prep, Date.now() + takeNo);
}

/**
 * Makes takes for one line by the project's mode: "pick" makes takeCount takes; "best" retries until one
 * passes and picks it. `onTake` sees each take as it lands (to save and show progress).
 */
export async function voiceLine(p: Project, lineId: string, opts: { draft?: boolean; onTake?: (p: Project) => void } = {}): Promise<Project> {
  let proj = p;
  const fresh: Take[] = [];
  const limits = { count: opts.draft ? 1 : proj.takeCount, maxTries: Math.max(proj.takeCount, 4) };
  for (;;) {
    const line = proj.lines.find((l) => l.id === lineId);
    if (!line) throw new Error("That line is gone.");
    if (nextTakeStep(opts.draft ? "pick" : proj.takeMode, fresh.map((t) => t.check), limits) === "done") break;
    const take = await oneTake(proj, line, line.takes.length + 1, !!opts.draft);
    fresh.push(take);
    proj = updateLine(proj, lineId, (l) => ({ ...l, takes: [...l.takes, take] }), Date.now());
    opts.onTake?.(proj);
  }
  if (proj.takeMode === "best" && !opts.draft) {
    const best = pickBest(fresh);
    if (best) proj = updateLine(proj, lineId, (l) => ({ ...l, chosen: best.id }), Date.now());
  }
  return proj;
}

export interface ExportResult { folder: string; files: string[]; manifest: string; combined: string | null }

export async function exportProject(p: Project): Promise<ExportResult & { missing: number }> {
  const { lines, missing } = exportList(p);
  const e = p.export;
  const res = await invoke<ExportResult>("vs_export", {
    req: {
      project: p.id, projectName: p.name, target: e.target, folder: e.folder || null, godotProject: e.godotProject || null, godotDir: e.godotDir || null,
      format: e.format, subtitles: e.subtitles, mix: mixFx(e), combined: e.combined, gap: e.gap, music: e.music || null, musicDb: e.musicDb, lines,
    },
  });
  return { ...res, missing };
}
