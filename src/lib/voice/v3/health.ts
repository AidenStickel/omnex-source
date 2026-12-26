// Voice extras: health. Service lights with Start buttons (LM Studio, the meaning model, Parakeet, whisper.cpp,
// the Orpheus voice-copy API), one Fix-it that starts whatever is down, warnings for the voice panel, and the
// start-up self-check (mic, hearing, speaking), the one check that runs by itself. Loaded lazily.
// Tests: tests/ui/voiceHealth.test.mjs (fake services).
import { invoke } from "@tauri-apps/api/core";

export type LightKey = "lmstudio" | "meaning" | "parakeet" | "whisper" | "orpheus";
export interface Light { key: LightKey; name: string; up: boolean; note?: string }
export interface HealthDeps {
  /** running_services: what answers on its port. */
  services: () => Promise<{ key: string; running: boolean }[]>;
  hearing: () => Promise<{ parakeet: boolean; whisper: boolean }>;
  /** One short phrase through the meaning model (embeddings in LM Studio). */
  embedOk: () => Promise<boolean>;
  /** "hearing" starts Parakeet and whisper.cpp together. */
  start: (key: "lmstudio" | "hearing" | "orpheus") => Promise<void>;
}

export const HEALTH_CHANGED = "omnex:voice-health";
const NAMES: Record<LightKey, string> = { lmstudio: "LM Studio (home AI)", meaning: "Meaning model", parakeet: "Parakeet (fast hearing)", whisper: "whisper.cpp (backup hearing)", orpheus: "Orpheus voice-copy API" };
let last: Light[] = [];
/** The last check's lights (the panel's warnings read these). */
export const lastHealth = () => last;
const keep = (l: Light[]) => {
  last = l;
  if (typeof window !== "undefined") window.dispatchEvent(new Event(HEALTH_CHANGED));
  return l;
};

export async function checkHealth(d: HealthDeps): Promise<Light[]> {
  const [svc, hear] = await Promise.all([d.services().catch(() => []), d.hearing().catch(() => ({ parakeet: false, whisper: false }))]);
  const running = (k: string) => svc.some((s) => s.key === k && s.running);
  const lm = running("lmstudio");
  const meaning = lm && (await d.embedOk().catch(() => false));
  const up: Record<LightKey, boolean> = { lmstudio: lm, meaning, parakeet: hear.parakeet, whisper: hear.whisper || running("whisper-server"), orpheus: running("clone-api") };
  return keep((Object.keys(NAMES) as LightKey[]).map((key) => ({ key, name: NAMES[key], up: up[key] })));
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Starts whatever is down (LM Studio first: the meaning model runs in it), then checks again. */
export async function fixAll(lights: Light[], d: HealthDeps): Promise<Light[]> {
  const down = new Set(lights.filter((l) => !l.up).map((l) => l.key));
  const notes: Partial<Record<LightKey, string>> = {};
  const go = async (k: "lmstudio" | "hearing" | "orpheus", keys: LightKey[]) => {
    try {
      await d.start(k);
    } catch (e) {
      for (const x of keys) notes[x] = `Couldn't start: ${msg(e)}`;
    }
  };
  // The meaning model loads inside LM Studio on first use; the check after this wakes it.
  if (down.has("lmstudio")) await go("lmstudio", ["lmstudio", "meaning"]);
  if (down.has("parakeet") || down.has("whisper")) await go("hearing", ["parakeet", "whisper"]);
  if (down.has("orpheus")) await go("orpheus", ["orpheus"]);
  const after = await checkHealth(d);
  return keep(after.map((l) => (notes[l.key] && !l.up ? { ...l, note: notes[l.key] } : l)));
}

/** Warnings for the voice panel, in plain words (the voice server being off is not one: replies fall back). */
export function warnings(lights: Light[]): string[] {
  const up = (k: LightKey) => lights.find((l) => l.key === k)?.up ?? true;
  const out: string[] = [];
  if (!up("lmstudio")) out.push("LM Studio is off, so the home AI and the meaning model can't help.");
  else if (!up("meaning")) out.push("The meaning model is off, so understanding is limited.");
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

export const realHealth: HealthDeps = {
  services: () => invoke<{ key: string; running: boolean }[]>("running_services"),
  hearing: () => invoke<{ parakeet: boolean; whisper: boolean }>("hearing_control", { op: "status" }),
  // LM Studio unloads the meaning model after an hour unused and reloading takes longer than one try allows
  // (live 2026-12-25: "not running" while it was only asleep), so a failed first try wakes it and asks again.
  embedOk: () => pingMeaning().then((ok) => ok || new Promise<boolean>((r) => setTimeout(() => void pingMeaning().then(r), 4000))),
  start: async (key) => {
    if (key === "lmstudio") await invoke("local_server_control", { provider: "lmstudio", action: "start" });
    else if (key === "hearing") await invoke("hearing_control", { op: "start" });
    else {
      // Voice mode puts the voice-copy model on the graphics card before LM Studio (on the processor it ran at
      // ~11 tokens/s, far too slow to speak); without the lab's script, start the two servers directly.
      const ok = await invoke<string>("voicelab_voice_mode").then(() => true).catch(() => false);
      if (!ok) {
        await invoke("voicelab_start", { key: "clone-model" }).catch(() => {});
        await invoke("voicelab_start", { key: "clone-api" });
      }
    }
  },
};

/** One light's Start button. The meaning model starts with LM Studio (it loads on first use). */
export async function startOne(key: LightKey, d: HealthDeps = realHealth): Promise<Light[]> {
  await d.start(key === "meaning" || key === "lmstudio" ? "lmstudio" : key === "orpheus" ? "orpheus" : "hearing");
  return checkHealth(d);
}

/** One short phrase through the meaning model; true when it answered. */
export const pingMeaning = () => invoke<number[][]>("voice3_embed", { texts: ["classification: hello"] }).then((v) => !!v[0]?.length).catch(() => false);

/** While voice control is on, a tiny phrase every 20 minutes keeps LM Studio from unloading the meaning model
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

let started = false;
/** Once per run, a little after start-up: mic, hearing and speaking (the one automatic check). */
export async function startupCheck(ctl: { engines: { hearing: string | null; speaking: string } }): Promise<SelfCheck | null> {
  if (started) return null;
  started = true;
  keepMeaningWarm(true);
  const lights = checkHealth(realHealth).catch(() => []);
  // LM Studio is the home AI: if it isn't running at start-up, start it once (as the Health sheet's Fix it would).
  void lights.then((l) => (l.some((x) => x.key === "lmstudio" && !x.up) ? realHealth.start("lmstudio").then(() => checkHealth(realHealth)) : null)).catch(() => {});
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
