// New PC setup checklist (2026-12-26): the rules the page draws from, as pure functions (tested in
// tests/ui/pcSetup.test.mjs). One scan gathers the facts (installs_status, the setup wizard's hardware
// reading, camera_models, running_services); this file turns them into rows in the recommended order,
// each Ready / Missing / Optional / Not running with one action, plus a pick for this PC's hardware and
// "Copy my setup" (which items and a few look settings; never keys, tokens, passwords, emails or addresses).
import { BUNDLES, getAction, INSTALLS, type InstallInfo } from "./installCatalog.ts";

export type Level = "required" | "recommended" | "optional";
export type RowState = "ready" | "missing" | "optional" | "off" | "checking";
export type GroupId = "basics" | "accounts" | "localai" | "voice" | "companion" | "code" | "sync" | "extras";
export type Special = "driver" | "model" | "speech" | "camera" | "companion";
export type Tier = "minimum" | "good" | "best";

export const GROUPS: { id: GroupId; title: string; about: string }[] = [
  { id: "basics", title: "1. Basics", about: "What draws the Omnex window, and your graphics driver." },
  { id: "accounts", title: "2. Your AI accounts", about: "Use your Claude, ChatGPT and Google plans with no API key. Each tool signs in once." },
  { id: "localai", title: "3. Local AI", about: "A home AI on this PC: free, private and offline." },
  { id: "voice", title: "4. Voice", about: "Hearing (speech to text) and natural voices, all on this PC." },
  { id: "companion", title: "5. Companion and camera", about: "The desktop companion and the camera's small vision models." },
  { id: "code", title: "6. Code page", about: "Git, Node.js and the coding agents the Code page runs." },
  { id: "sync", title: "7. Sync and phone", about: "Your own sync server between PC, Mac and phone. Docker only on the PC that hosts it." },
  { id: "extras", title: "8. Extras", about: "Handy tools some features and scripts use." },
];

export interface Part {
  id: string;
  name: string;
  group: GroupId;
  level: Level;
  why: string;
  /** The Installs catalog item this row installs (its state comes from installs_status). */
  install?: string;
  /** Other catalog items that also count as ready (Kokoro full or smaller). */
  alts?: string[];
  special?: Special;
  /** The page "Set up" or "Open" goes to. */
  page?: string;
  /** Only needed on the PC that hosts the sync server. */
  hostOnly?: boolean;
}

export const PARTS: Part[] = [
  { id: "webview2", name: "Microsoft Edge WebView2", group: "basics", level: "required", install: "webview2", why: "Draws every Omnex page on Windows. It comes with Windows 10 and 11." },
  { id: "gpu-driver", name: "Graphics driver", group: "basics", level: "optional", special: "driver", why: "A current driver gives local AI, Voice mode and the camera the full speed of your graphics card." },
  { id: "claude-cli", name: "Claude Code", group: "accounts", level: "recommended", install: "claude-cli", page: "connections", why: "Claude with your Pro or Max plan in Chat, Multi-AI, Automation and the Code page." },
  { id: "codex-cli", name: "Codex CLI", group: "accounts", level: "optional", install: "codex-cli", page: "connections", why: "ChatGPT with your Plus or Pro plan, the same way." },
  { id: "gemini-cli", name: "Gemini CLI", group: "accounts", level: "optional", install: "gemini-cli", page: "code", why: "Gemini with your Google account in the Code page." },
  { id: "lmstudio", name: "LM Studio", group: "localai", level: "recommended", install: "lmstudio", page: "models", why: "Runs local models with your graphics card; Omnex manages its models and server." },
  { id: "home-model", name: "A home AI model", group: "localai", level: "recommended", special: "model", page: "models", why: "The setup wizard picks one model that fits this PC, downloads it, checks it and tests it." },
  { id: "ollama", name: "Ollama", group: "localai", level: "optional", install: "ollama", page: "models", why: "Another way to run local models. Pick LM Studio or Ollama; you don't need both." },
  { id: "whisper-cpp", name: "whisper.cpp", group: "voice", level: "recommended", install: "whisper-cpp", why: "Speech to text on this PC: captions, lyrics, push-to-talk and the voice lab's checks." },
  { id: "whisper-base-en", name: "Whisper base.en model", group: "voice", level: "recommended", install: "whisper-base-en", why: "The English model whisper.cpp listens with." },
  { id: "speech-server", name: "Speech server (127.0.0.1:8081)", group: "voice", level: "recommended", special: "speech", why: "Captions and push-to-talk send audio to it. Omnex starts it from the files above." },
  { id: "voice-runtime", name: "Natural voice runtime (sherpa-onnx)", group: "voice", level: "recommended", install: "voice-runtime", page: "voicecontrol", why: "Speaks replies with natural voices, offline." },
  { id: "voice-kokoro", name: "Kokoro voices", group: "voice", level: "recommended", install: "voice-kokoro", alts: ["voice-kokoro-small"], page: "voicecontrol", why: "28 natural English voices for voice control and the companion." },
  { id: "voice-asr-parakeet", name: "Parakeet fast hearing", group: "voice", level: "recommended", install: "voice-asr-parakeet", page: "voicecontrol", why: "Hears commands about 3× faster and more accurately than whisper base.en." },
  { id: "voice-asr-live", name: "Live words (Nemotron)", group: "voice", level: "optional", install: "voice-asr-live", page: "voicecontrol", why: "Shows your words while you speak." },
  { id: "camera-models", name: "Camera models", group: "companion", level: "recommended", special: "camera", page: "camera", why: "Four small Google MediaPipe models (about 17.6 MB) for presence, gestures, expressions and pose. They run in the window; video never leaves the PC." },
  { id: "companion", name: "Companion", group: "companion", level: "optional", special: "companion", page: "companion", why: "Turn it on, choose a character, Always listen, the talk slider and Tune presets." },
  { id: "git", name: "Git", group: "code", level: "recommended", install: "git", page: "code", why: "The Code page's changes, checkpoints and worktrees; Claude Code and Codex expect it." },
  { id: "node", name: "Node.js", group: "code", level: "recommended", install: "node", why: "Needed to install Codex CLI, OpenCode, Pi and Gemini CLI." },
  { id: "opencode", name: "OpenCode", group: "code", level: "optional", install: "opencode", page: "code", why: "An open-source coding agent for the Code page (npm @opencode/cli)." },
  { id: "pi", name: "Pi coding agent", group: "code", level: "optional", install: "pi", page: "code", why: "A small, fast coding agent plus pi-acp for the Code page." },
  { id: "tailscale", name: "Tailscale", group: "sync", level: "recommended", install: "tailscale", page: "server", why: "The private network your PC, Mac and phone sync over." },
  { id: "docker", name: "Docker Desktop", group: "sync", level: "optional", install: "docker", page: "server", hostOnly: true, why: "Runs your sync server. Only the PC that hosts the server needs it." },
  { id: "omnex-mobile", name: "Omnex Mobile (Android)", group: "sync", level: "optional", install: "omnex-mobile", page: "server", why: "Queue prompts and watch tasks from your phone." },
  { id: "ffmpeg", name: "FFmpeg", group: "extras", level: "optional", install: "ffmpeg", why: "Converts audio and video for voice tools and project scripts." },
  { id: "python", name: "Python", group: "extras", level: "optional", install: "python", why: "Runs project scripts and Python tools." },
  { id: "uv", name: "uv", group: "extras", level: "optional", install: "uv", why: "Python environments for Chatterbox and model conversion." },
];

export interface Status { installed: boolean | null; running: boolean | null; applies?: boolean }
export interface Hardware { gpu: string | null; brand: string; vramMb: number | null; unified: boolean; ramBytes: number }
export interface Facts {
  platform: "windows" | "mac";
  /** installs_status by id; undefined while the scan runs. */
  status?: Record<string, Status>;
  hardware?: Hardware | null;
  /** Home AIs answering now, with their chat models (setup wizard scan). */
  engines?: { label: string; models: string[] }[];
  camera?: { have: number; total: number } | null;
  speechRunning?: boolean | null;
}

const catalog = (id?: string): InstallInfo | undefined => (id ? INSTALLS.find((i) => i.id === id) : undefined);

/** The graphics driver row's catalog item for this card (null when there's nothing to link). */
export function driverFor(h: Hardware | null | undefined): "gpu-nvidia" | "gpu-amd" | null {
  const b = (h?.brand ?? "").toLowerCase();
  if (b.includes("nvidia")) return "gpu-nvidia";
  if (b.includes("amd") || b.includes("radeon")) return "gpu-amd";
  return null;
}

/** Rows that apply to this computer. */
export function visibleParts(f: Facts): Part[] {
  return PARTS.filter((p) => {
    if (p.special === "driver") return f.platform === "windows" && (f.hardware === undefined || driverFor(f.hardware) !== null);
    const item = catalog(p.install);
    if (p.install && !item) return false;
    if (item && !item.platforms.includes(f.platform) && !(p.id === "omnex-mobile")) return false;
    return f.status?.[p.install ?? ""]?.applies !== false;
  });
}

const notReady = (p: Part): RowState => (p.level === "optional" ? "optional" : "missing");

export function rowState(p: Part, f: Facts): RowState {
  switch (p.special) {
    case "driver":
      return f.hardware === undefined ? "checking" : "optional";
    case "model":
      if (f.engines === undefined) return "checking";
      return f.engines.some((e) => e.models.length > 0) ? "ready" : notReady(p);
    case "speech": {
      if (f.speechRunning === undefined || f.speechRunning === null) return f.speechRunning === null ? notReady(p) : "checking";
      if (f.speechRunning) return "ready";
      const has = (id: string) => f.status?.[id]?.installed === true;
      return has("whisper-cpp") && has("whisper-base-en") ? "off" : notReady(p);
    }
    case "camera":
      if (f.camera === undefined) return "checking";
      return f.camera && f.camera.have >= f.camera.total && f.camera.total > 0 ? "ready" : notReady(p);
    case "companion":
      return "optional";
  }
  if (!f.status) return "checking";
  const ids = [p.install ?? "", ...(p.alts ?? [])];
  const list = ids.map((id) => f.status?.[id]).filter((s): s is Status => !!s);
  if (!list.length) return "checking";
  const ok = list.find((s) => s.installed === true);
  if (ok) return catalog(p.install)?.service && ok.running === false ? "off" : "ready";
  if (list.every((s) => s.installed === null)) return "optional";
  return notReady(p);
}

export type ActionKind = "install" | "npm" | "site" | "page" | "wizard" | "speech" | "camera" | "none";
export interface Action { kind: ActionKind; label: string; target?: string }

/** The one button a row shows. */
export function actionFor(p: Part, state: RowState, f: Facts): Action {
  if (state === "checking") return { kind: "none", label: "" };
  if (p.special === "driver") {
    const d = driverFor(f.hardware);
    return d ? { kind: "site", label: "Open driver page", target: d } : { kind: "none", label: "" };
  }
  if (state === "ready") return p.page ? { kind: "page", label: "Open", target: p.page } : { kind: "none", label: "" };
  if (p.special === "model") return { kind: "wizard", label: "Set up home AI" };
  if (p.special === "camera") return { kind: "camera", label: "Download models" };
  if (p.special === "companion") return { kind: "page", label: "Set up", target: "companion" };
  if (p.special === "speech") {
    if (state === "off") return { kind: "speech", label: "Start speech server" };
    const first = ["whisper-cpp", "whisper-base-en"].find((id) => f.status?.[id]?.installed !== true) ?? "whisper-cpp";
    return { kind: "install", label: `Install ${catalog(first)?.name ?? first} first`, target: first };
  }
  if (state === "off") return { kind: "page", label: "Set up", target: p.page ?? "installs" };
  const item = catalog(p.install);
  if (!item) return { kind: "none", label: "" };
  const how = getAction(item);
  if (how === "npm") {
    if (f.status && f.status.node?.installed !== true) return { kind: "install", label: "Install Node.js first", target: "node" };
    return { kind: "npm", label: "Install", target: item.id };
  }
  if (how === "site") return { kind: "site", label: "Get ↗", target: item.id };
  return { kind: "install", label: "Install", target: item.id };
}

export interface Row { part: Part; state: RowState; action: Action }

/** Every row in the recommended order (group order, then the list's order). */
export function checklist(f: Facts): Row[] {
  const parts = visibleParts(f);
  return GROUPS.flatMap((g) => parts.filter((p) => p.group === g.id)).map((part) => {
    const state = rowState(part, f);
    return { part, state, action: actionFor(part, state, f) };
  });
}

export function summary(rows: Row[]) {
  const n = (s: RowState) => rows.filter((r) => r.state === s).length;
  const needed = rows.filter((r) => r.part.level !== "optional");
  const done = needed.filter((r) => r.state === "ready").length;
  return { ready: n("ready"), missing: n("missing"), optional: n("optional"), off: n("off"), checking: n("checking"), total: rows.length, pct: needed.length ? Math.round((done / needed.length) * 100) : 100 };
}

/** The next few things to do, in order: missing first, then services that aren't running. */
export function nextSteps(rows: Row[], max = 3): Row[] {
  return [...rows.filter((r) => r.state === "missing"), ...rows.filter((r) => r.state === "off")].slice(0, max);
}

export const STATE_WORD: Record<RowState, string> = { ready: "Ready", missing: "Missing", optional: "Optional", off: "Not running", checking: "Checking…" };

// ---------- Recommended for this PC ----------

const GIB = 1024 ** 3;

/** Minimum: no card or under 6 GB VRAM, or under 16 GB RAM. Good: 6–11 GB VRAM and 16 GB+. Best: 12 GB+ and 32 GB+. */
export function tierOf(h: Hardware | null | undefined): Tier {
  if (!h) return "minimum";
  const ram = h.ramBytes / GIB;
  // Reported sizes run a little under the label (16 GB shows as about 15.9 GiB; an 8 GB card as 8176 MB).
  if (h.unified) return ram >= 30 ? "best" : ram >= 15 ? "good" : "minimum";
  const vram = h.vramMb ?? 0;
  if (vram >= 11_500 && ram >= 30) return "best";
  if (vram >= 5_800 && ram >= 15) return "good";
  return "minimum";
}

export const TIERS: Record<Tier, { title: string; model: string; about: string; picks: string[] }> = {
  minimum: {
    title: "Minimum",
    model: "Qwen3 1.7B (Qwen3 4B with 16 GB of RAM)",
    about: "Cloud AIs do the heavy work; a small home AI answers quick questions. The smaller Kokoro voices keep speech light.",
    picks: ["lmstudio", "git", "node", "whisper-cpp", "whisper-base-en", "voice-runtime", "voice-kokoro-small", "voice-asr-parakeet", "ffmpeg"],
  },
  good: {
    title: "Good",
    model: "Qwen3 8B",
    about: "An 8B home AI on the graphics card, full Kokoro voices, fast hearing and live words.",
    picks: ["lmstudio", "git", "node", "whisper-cpp", "whisper-base-en", "voice-runtime", "voice-kokoro", "voice-asr-parakeet", "voice-asr-live", "ffmpeg"],
  },
  best: {
    title: "Best",
    model: "Qwen3 14B or Qwen3 30B-A3B",
    about: "A bigger home AI, every voice model, and room for the Orpheus voices (Installs → Local voice setup). Keep voice first on the graphics card.",
    picks: ["lmstudio", "git", "node", "whisper-cpp", "whisper-base-en", "voice-runtime", "voice-kokoro", "voice-asr-parakeet", "voice-asr-live", "ffmpeg"],
  },
};

/** "Install the recommended set": the New PC essentials bundle with what this tier skips unticked. */
export function recommendedBundle(t: Tier): { id: string; untick: string[] } {
  const b = BUNDLES.find((x) => x.id === "pc-essentials");
  return { id: "pc-essentials", untick: (b?.items ?? []).filter((id) => !TIERS[t].picks.includes(id)) };
}

// ---------- Copy my setup ----------

/** Look and menu settings that are safe to carry to another PC. Nothing else is ever exported. */
export const EXPORT_SETTINGS = ["theme", "themeVariant", "shellMenu", "advancedMode", "reduceMotion", "introEnabled", "introSound", "logoAnimation", "codeLook", "menuStyle", "serverLook", "menuOrder", "menuHidden", "privacyFirewall", "offlineEnabled"] as const;

const SECRET_KEY = /key|token|secret|pass|auth|cookie|session|email|mail|url|host|address|account|phone|path|folder/i;

/** A value that could be a key, token, email, address or file path. */
export function looksSecret(v: string): boolean {
  return /sk-|ghp_|gho_|xox[abp]-|eyJ|bearer|@|:\/\/|\\|\/Users\/|\/home\/|\b\d{1,3}(\.\d{1,3}){3}\b|\.ts\.net/i.test(v) || /[A-Za-z0-9+/=_-]{32,}/.test(v);
}

export function safeSettings(s: Record<string, unknown>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const k of EXPORT_SETTINGS) {
    const v = s[k];
    if (SECRET_KEY.test(k) || v === undefined || v === null) continue;
    if (typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))) out[k] = v;
    else if (typeof v === "string" && v.length <= 2000 && !looksSecret(v)) out[k] = v;
  }
  return out;
}

export interface SetupFile { kind: "omnex-setup"; version: 1; made: string; platform: string; items: string[]; settings: Record<string, string | number | boolean> }

export function exportSetup(rows: Row[], settings: Record<string, unknown>, made: Date, platform: string): SetupFile {
  const items = [...new Set(rows.filter((r) => r.state === "ready" || r.state === "off").flatMap((r) => (r.part.install ? [r.part.install] : [])))].sort();
  return { kind: "omnex-setup", version: 1, made: made.toISOString().slice(0, 10), platform, items, settings: safeSettings(settings) };
}

export function parseSetup(text: string): { ok: true; file: SetupFile } | { ok: false; error: string } {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return { ok: false, error: "That isn't an Omnex setup file. Paste the text Copy my setup made on your other PC." };
  }
  const o = v as Partial<SetupFile>;
  if (!o || o.kind !== "omnex-setup" || o.version !== 1 || !Array.isArray(o.items)) return { ok: false, error: "That isn't an Omnex setup file. Paste the text Copy my setup made on your other PC." };
  const items = o.items.filter((id): id is string => typeof id === "string" && INSTALLS.some((i) => i.id === id));
  const settings = safeSettings(o.settings && typeof o.settings === "object" ? (o.settings as Record<string, unknown>) : {});
  return { ok: true, file: { kind: "omnex-setup", version: 1, made: String(o.made ?? "").slice(0, 10), platform: String(o.platform ?? "").slice(0, 20), items, settings } };
}

/** Items the other PC had that aren't ready here (and apply to this computer), in the checklist's order. */
export function missingHere(file: SetupFile, rows: Row[]): Row[] {
  return rows.filter((r) => r.part.install && file.items.includes(r.part.install) && r.state !== "ready" && r.state !== "off" && r.state !== "checking");
}
