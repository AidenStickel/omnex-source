// Voice extras: health. Service lights with Start buttons (the home AI and the meaning model, wherever they run:
// LM Studio, Ollama or another local server, as device.voice.localModel and device.voice.meaningModel say;
// Parakeet, whisper.cpp, the Orpheus voice-copy API), one Fix-it that starts whatever is down, warnings for the
// voice panel, and the start-up self-check (mic, hearing, speaking), the one check that runs by itself. Loaded
// lazily. Fix (owner, 2026-12-28): the panel said "LM Studio is off" while the home AI was Ollama: the lights and
// the warnings follow the configured providers, and LM Studio is named only when something uses it.
// Tests: tests/ui/voiceHealth.test.mjs (fake services).
import { invoke } from "@tauri-apps/api/core";

export type LightKey = "home" | "meaning" | "parakeet" | "whisper" | "orpheus";
export interface Light {
  key: LightKey;
  name: string;
  up: boolean;
  note?: string;
  /** The home AI's and the meaning model's provider ("lmstudio", "ollama", …; "auto" = the first running one). */
  host?: string;
  /** Meaning model: whether its provider answers (false = the provider is off, not just the model asleep). */
  hostUp?: boolean;
}
export interface HealthDeps {
  /** running_services: what answers on its port (LM Studio, whisper, the voice lab). */
  services: () => Promise<{ key: string; running: boolean }[]>;
  hearing: () => Promise<{ parakeet: boolean; whisper: boolean }>;
  /** One short phrase through the meaning model (voice3_embed, which honors device.voice.meaningModel). */
  embedOk: () => Promise<boolean>;
  /** "hearing" starts Parakeet and whisper.cpp together; a provider id ("lmstudio", "ollama", …) starts it. */
  start: (key: string) => Promise<void>;
  /** The settings (the home AI and meaning model choices). Without it: LM Studio, as before. */
  settings?: () => Promise<Record<string, string>>;
  /** Is this local provider answering? ("auto": any local one.) LM Studio uses `services`. */
  providerUp?: (id: string) => Promise<boolean>;
}

export const HOME_KEY = "device.voice.localModel";
export const MEANING_KEY = "device.voice.meaningModel";
export const HEALTH_CHANGED = "omnex:voice-health";
const HOST_NAME: Record<string, string> = { lmstudio: "LM Studio", ollama: "Ollama", llamacpp: "llama.cpp", jan: "Jan", gpt4all: "GPT4All", "local-openai": "Your local server" };
/** A provider's name in plain words. */
export const hostName = (id: string | undefined) => (id && HOST_NAME[id]) || (id && id !== "auto" ? id : "The home AI");
/** The provider of a model key ("ollama::qwen3:4b" → "ollama"); nothing picked or "auto" → "auto". */
export function providerOf(model: string | undefined): string {
  const m = (model ?? "").trim();
  const i = m.indexOf("::");
  return i > 0 ? m.slice(0, i) : "auto";
}
/** Where the meaning model runs: Ollama when the setting says "ollama::…", else LM Studio (src-tauri voice3/embed.rs). */
export const meaningHost = (raw: Record<string, string | undefined>) => ((raw[MEANING_KEY] ?? "").trim().startsWith("ollama::") ? "ollama" : "lmstudio");
/** With no meaning model set and Ollama's nomic-embed-text installed, Ollama's copy is preferred (the same v1.5
 *  vectors as LM Studio's). Returns the setting to save, or null. */
export function preferredMeaning(current: string | undefined, ollamaIds: string[]): string | null {
  if ((current ?? "").trim()) return null;
  const hit = ollamaIds.find((id) => /^nomic-embed-text(:latest)?$/i.test(id.trim()));
  return hit ? `ollama::${hit.trim().replace(/:latest$/i, "")}` : null;
}

const NAMES: Record<LightKey, string> = { home: "Home AI", meaning: "Meaning model", parakeet: "Parakeet (fast hearing)", whisper: "whisper.cpp (backup hearing)", orpheus: "Orpheus voice-copy API" };
let last: Light[] = [];
/** The last check's lights (the panel's warnings read these). */
export const lastHealth = () => last;
const keep = (l: Light[]) => {
  last = l;
  if (typeof window !== "undefined") window.dispatchEvent(new Event(HEALTH_CHANGED));
  return l;
};

/** The home AI's and the meaning model's providers from the settings. */
async function hosts(d: HealthDeps): Promise<{ home: string; meaning: string }> {
  if (!d.settings) return { home: "lmstudio", meaning: "lmstudio" };
  const raw = (await d.settings().catch(() => null)) ?? {};
  return { home: providerOf(raw[HOME_KEY]), meaning: meaningHost(raw) };
}

export async function checkHealth(d: HealthDeps): Promise<Light[]> {
  const [svc, hear, h] = await Promise.all([d.services().catch(() => []), d.hearing().catch(() => ({ parakeet: false, whisper: false })), hosts(d)]);
  const running = (k: string) => svc.some((s) => s.key === k && s.running);
  const cache = new Map<string, Promise<boolean>>();
  const hostUp = (p: string) => {
    let v = cache.get(p);
    if (!v) {
      v = p === "lmstudio" ? Promise.resolve(running("lmstudio")) : p === "auto" && running("lmstudio") ? Promise.resolve(true) : (d.providerUp?.(p) ?? Promise.resolve(false)).catch(() => false);
      cache.set(p, v);
    }
    return v;
  };
  const [homeUp, meaningHostUp] = await Promise.all([hostUp(h.home), hostUp(h.meaning)]);
  const meaning = meaningHostUp && (await d.embedOk().catch(() => false));
  const up: Record<LightKey, boolean> = { home: homeUp, meaning, parakeet: hear.parakeet, whisper: hear.whisper || running("whisper-server"), orpheus: running("clone-api") };
  const name = (k: LightKey) => (k === "home" ? (h.home === "auto" ? "Home AI" : `${hostName(h.home)} (home AI)`) : k === "meaning" ? `Meaning model (${hostName(h.meaning)})` : NAMES[k]);
  return keep((Object.keys(NAMES) as LightKey[]).map((key) => ({ key, name: name(key), up: up[key], ...(key === "home" ? { host: h.home } : key === "meaning" ? { host: h.meaning, hostUp: meaningHostUp } : {}) })));
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** What to start for these lights: each down light's provider once (the home AI's first: the meaning model may
 *  run in the same one), then hearing, then the voice-copy API. "auto" (no home AI picked) starts nothing. */
export function startPlan(lights: Light[]): { key: string; lights: LightKey[] }[] {
  const down = (k: LightKey) => lights.find((l) => l.key === k && !l.up);
  const out: { key: string; lights: LightKey[] }[] = [];
  const add = (key: string, l: LightKey) => {
    if (key === "auto") return;
    const e = out.find((x) => x.key === key);
    if (e) e.lights.push(l);
    else out.push({ key, lights: [l] });
  };
  const home = down("home");
  if (home) add(home.host ?? "lmstudio", "home");
  const mean = down("meaning");
  // A meaning model whose provider is up (only the model is asleep) needs no start: the check after wakes it.
  const homeLight = lights.find((l) => l.key === "home");
  if (mean && !(homeLight?.up && homeLight.host === mean.host)) add(mean.host ?? "lmstudio", "meaning");
  if (down("parakeet") || down("whisper")) out.push({ key: "hearing", lights: ["parakeet", "whisper"] });
  if (down("orpheus")) out.push({ key: "orpheus", lights: ["orpheus"] });
  return out;
}

/** Starts whatever is down (the home AI's provider first: the meaning model may run in it), then checks again. */
export async function fixAll(lights: Light[], d: HealthDeps): Promise<Light[]> {
  const notes: Partial<Record<LightKey, string>> = {};
  for (const step of startPlan(lights)) {
    try {
      await d.start(step.key);
    } catch (e) {
      for (const x of step.lights) notes[x] = `Couldn't start: ${msg(e)}`;
    }
  }
  const after = await checkHealth(d);
  return keep(after.map((l) => (notes[l.key] && !l.up ? { ...l, note: notes[l.key] } : l)));
}

/** Warnings for the voice panel, in plain words (the voice server being off is not one: replies fall back). A
 *  provider is named only when the home AI or the meaning model is set to use it. */
export function warnings(lights: Light[]): string[] {
  const get = (k: LightKey) => lights.find((l) => l.key === k);
  const up = (k: LightKey) => get(k)?.up ?? true;
  const out: string[] = [];
  const homeHost = get("home")?.host ?? "lmstudio";
  const mean = get("meaning");
  const meanHost = mean?.host ?? "lmstudio";
  const meanHostOff = mean?.hostUp === false;
  if (!up("home") && !up("meaning") && meanHostOff && homeHost === meanHost && homeHost !== "auto") out.push(`${hostName(homeHost)} is off, so the home AI and the meaning model can't help.`);
  else {
    if (!up("home")) out.push(homeHost === "auto" ? "No home AI is running, so harder commands can't get help." : `${hostName(homeHost)} is off, so the home AI can't help.`);
    if (!up("meaning")) out.push(meanHostOff && meanHost !== homeHost ? `${hostName(meanHost)} is off, so the meaning model can't help.` : "The meaning model is off, so understanding is limited.");
  }
  if (!up("parakeet") && !up("whisper")) out.push("Hearing on this PC is off, so spoken commands can't be heard.");
  return out;
}

// ---------- the start-up self-check ----------

export interface SelfCheck { at: number; mic: boolean; hearing: boolean; speaking: boolean; ok: boolean; text: string }
let lastCheck: SelfCheck | null = null;
export const lastSelfCheck = () => lastCheck;

export async function selfCheck(d: { mic: () => Promise<boolean>; hearing: () => Promise<boolean>; speaking: () => Promise<boolean> }, now = Date.now()): Promise<SelfCheck> {
  const safe = (f: () => Promise<boolean>) => f().catch(() => false);
  const [mic, hearing, speaking] = await Promise.all([safe(d.mic), safe(d.hearing), safe(d.speaking)]);
  const bad = [!mic && "no microphone found", !hearing && "hearing isn't working", !speaking && "speaking didn't work"].filter(Boolean);
  const ok = !bad.length;
  lastCheck = { at: now, mic, hearing, speaking, ok, text: ok ? "Start-up check: all good (mic, hearing, speaking)." : `Start-up check: ${bad.join("; ")}.` };
  return lastCheck;
}

// ---------- the real services ----------

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function localUp(id: string): Promise<boolean> {
  const { refreshProviders } = await import("../../providers");
  const list = await refreshProviders();
  return list.some((p) => p.kind === "local" && p.available && (id === "auto" || p.id === id));
}

export const realHealth: HealthDeps = {
  services: () => invoke<{ key: string; running: boolean }[]>("running_services"),
  hearing: () => invoke<{ parakeet: boolean; whisper: boolean }>("hearing_control", { op: "status" }),
  // LM Studio unloads the meaning model after an hour unused and reloading takes longer than one try allows
  // (live 2026-12-25: "not running" while it was only asleep), so a failed first try wakes it and asks again.
  embedOk: () => pingMeaning().then((ok) => ok || new Promise<boolean>((r) => setTimeout(() => void pingMeaning().then(r), 4000))),
  settings: () => import("../../api").then((m) => m.api.settingsAll()),
  providerUp: (id) => localUp(id),
  start: async (key) => {
    if (key === "hearing") await invoke("hearing_control", { op: "start" });
    else if (key === "orpheus") {
      // Voice mode puts the voice-copy model on the graphics card before LM Studio (on the processor it ran at
      // ~11 tokens/s, far too slow to speak); without the lab's script, start the two servers directly.
      const ok = await invoke<string>("voicelab_voice_mode").then(() => true).catch(() => false);
      if (!ok) {
        await invoke("voicelab_start", { key: "clone-model" }).catch(() => {});
        await invoke("voicelab_start", { key: "clone-api" });
      }
    } else if (key === "ollama") {
      // The Ollama app first (it serves with its own models folder, set in the app); else "ollama serve".
      const opened = await invoke("pc_action", { kind: "open_app", args: { name: "Ollama" }, confirmed: true }).then(() => true).catch(() => false);
      if (!opened) await invoke("local_server_control", { provider: "ollama", action: "start" });
      for (let i = 0; i < 10 && !(await localUp("ollama").catch(() => false)); i++) await wait(1000);
    } else await invoke("local_server_control", { provider: key, action: "start" });
  },
};

/** One light's Start button: the home AI and the meaning model start their provider. */
export async function startOne(key: LightKey, d: HealthDeps = realHealth): Promise<Light[]> {
  const l = (lastHealth().find((x) => x.key === key) ?? null) as Light | null;
  const host = l?.host ?? (key === "home" || key === "meaning" ? (await hosts(d))[key] : "");
  const k = key === "home" || key === "meaning" ? host : key === "orpheus" ? "orpheus" : "hearing";
  if (k && k !== "auto") await d.start(k);
  return checkHealth(d);
}

/** One short phrase through the meaning model; true when it answered. */
export const pingMeaning = () => invoke<number[][]>("voice3_embed", { texts: ["classification: hello"] }).then((v) => !!v[0]?.length).catch(() => false);

/** While voice control is on, a tiny phrase every 20 minutes keeps LM Studio (or Ollama) from unloading the meaning model
 *  (its auto-unload is 60 minutes), so the first command after a quiet hour still gets meaning-match. */
export const KEEP_WARM_MS = 20 * 60 * 1000;
let warm: ReturnType<typeof setInterval> | null = null;
export function keepMeaningWarm(on: boolean) {
  if (on && !warm) warm = setInterval(() => void pingMeaning(), KEEP_WARM_MS);
  if (!on && warm) {
    clearInterval(warm);
    warm = null;
  }
}

/** How often the lights are checked again while something is down (live 2026-12-26: "LM Studio is off" stayed
 *  on the voice panel long after LM Studio was running, because nothing checked again after start-up). */
export const RECHECK_MS = 60 * 1000;
/** Check again only while a light is down; once everything is up the warning is already gone. */
export const needsRecheck = (lights: Light[]) => lights.some((l) => !l.up);
let recheck: ReturnType<typeof setInterval> | null = null;

/** Saves Ollama's nomic-embed-text as the meaning model when none is set and Ollama has it. */
async function preferOllamaMeaning() {
  const { api } = await import("../../api");
  const raw = await api.settingsAll();
  if ((raw[MEANING_KEY] ?? "").trim()) return;
  if (!(await localUp("ollama").catch(() => false))) return;
  const { loadModels } = await import("../../providers");
  const pick = preferredMeaning(raw[MEANING_KEY], (await loadModels("ollama", true)).map((m) => m.id));
  if (pick) await api.settingsSet(MEANING_KEY, pick);
}

let started = false;
/** Once per run, a little after start-up: mic, hearing and speaking (the one automatic check). */
export async function startupCheck(ctl: { engines: { hearing: string | null; speaking: string } }): Promise<SelfCheck | null> {
  if (started) return null;
  started = true;
  keepMeaningWarm(true);
  // Justin's set lines go to the disk cache while his model is loaded and the PC is idle (clone_voice, 2026-12-29).
  setTimeout(() => void import("./cloneLines").then((m) => m.queueSetLines()).catch(() => {}), 45_000);
  // No meaning model set and Ollama has nomic-embed-text: use Ollama's copy (owner, 2026-12-28).
  await preferOllamaMeaning().catch(() => {});
  const lights = checkHealth(realHealth).catch(() => [] as Light[]);
  // The home AI (whichever provider it's set to): if it isn't running at start-up, start it once (as the Health
  // sheet's Fix it would).
  void lights.then((l) => {
    const home = l.find((x) => x.key === "home" && !x.up && x.host && x.host !== "auto");
    return home ? realHealth.start(home.host!).then(() => checkHealth(realHealth)) : null;
  }).catch(() => {});
  // The realistic voice (Orpheus voice copy) stops with the PC; without it replies fall back to the robotic
  // Windows voice (live 2026-12-26), so start it once too.
  void lights.then((l) => (l.some((x) => x.key === "orpheus" && !x.up) ? realHealth.start("orpheus").then(() => checkHealth(realHealth)) : null)).catch(() => {});
  if (!recheck) recheck = setInterval(() => void (needsRecheck(lastHealth()) ? checkHealth(realHealth).catch(() => {}) : null), RECHECK_MS);
  return selfCheck({
    mic: async () => (await navigator.mediaDevices?.enumerateDevices?.() ?? []).some((x) => x.kind === "audioinput"),
    hearing: async () => ctl.engines.hearing === "cloud" || (await lights).some((l) => (l.key === "parakeet" || l.key === "whisper") && l.up),
    speaking: async () => ctl.engines.speaking !== "off",
  });
}
