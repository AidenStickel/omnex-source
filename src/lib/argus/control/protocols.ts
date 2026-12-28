// Argus Control: protocols (owner's answer 11), named routines like "engage gaming protocol". Ready-made ones
// (Gaming, Work, Night, Focus, Movie) plus the owner's own, made by voice or on the Companion page. A protocol
// is a list of plain steps that run in order; a failed step is reported and the rest still run. Saved in the
// synced setting `argus.protocols` (a ready-made protocol the owner edited is saved under its own id; "Reset"
// brings the original back). Tests: tests/ui/argusControl.test.mjs.
import { colorHex, colorName } from "./colors.ts";

export type StepKind =
  | "open_app" | "close_app" | "open_url" | "rgb_color" | "rgb_effect" | "rgb_brightness" | "rgb_off" | "rgb_on"
  | "perf_mode" | "volume" | "media" | "dnd" | "quiet" | "companion_mode" | "wallpaper" | "ha" | "say" | "wait" | "voice";
export interface ProtoStep { kind: StepKind; value?: string }
export interface Protocol { id: string; name: string; steps: ProtoStep[]; builtIn?: boolean }
export interface ProtoStore { v: 1; list: Protocol[]; hidden: string[] }

export const STEP_KINDS: { kind: StepKind; label: string; hint: string }[] = [
  { kind: "open_app", label: "Open an app", hint: "App name, like Steam or Discord" },
  { kind: "close_app", label: "Close an app", hint: "App name (it may ask to save)" },
  { kind: "open_url", label: "Open a website", hint: "https://…" },
  { kind: "rgb_color", label: "Lights: color", hint: "red, warm white, #ff8800" },
  { kind: "rgb_effect", label: "Lights: effect", hint: "Rainbow, Neon Shift…" },
  { kind: "rgb_brightness", label: "Lights: brightness", hint: "0 to 100" },
  { kind: "rgb_off", label: "Lights off", hint: "" },
  { kind: "rgb_on", label: "Lights on", hint: "" },
  { kind: "perf_mode", label: "Performance mode", hint: "gaming or ai" },
  { kind: "volume", label: "Volume", hint: "0 to 100" },
  { kind: "media", label: "Music", hint: "play or pause" },
  { kind: "dnd", label: "Do not disturb", hint: "on or off" },
  { kind: "quiet", label: "Companion quiet mode", hint: "on or off" },
  { kind: "companion_mode", label: "Companion mode", hint: "focus, game, party, night or off" },
  { kind: "wallpaper", label: "Wallpaper", hint: "A picture file (full path)" },
  { kind: "ha", label: "Smart home device", hint: "turn_on:desk lamp" },
  { kind: "say", label: "Argus says", hint: "A line to say" },
  { kind: "wait", label: "Wait", hint: "Seconds (up to 30)" },
  { kind: "voice", label: "Voice command", hint: "Any safe Omnex voice command, like “open downloads”" },
];

const KINDS = new Set(STEP_KINDS.map((k) => k.kind));
const pct = (v: string | undefined) => {
  const n = Number(String(v ?? "").replace(/%|percent/g, "").trim());
  return Number.isFinite(n) && String(v ?? "").trim() !== "" ? String(Math.max(0, Math.min(100, Math.round(n)))) : null;
};
const HA_SERVICES = ["turn_on", "turn_off", "toggle", "media_play", "media_pause", "media_stop", "volume_up", "volume_down"];

/** A step that is safe and complete, normalized; null for anything else. */
export function validateStep(s: unknown): ProtoStep | null {
  if (!s || typeof s !== "object") return null;
  const kind = (s as ProtoStep).kind;
  const raw = (s as ProtoStep).value;
  const value = typeof raw === "string" ? raw.trim().slice(0, 300) : typeof raw === "number" ? String(raw) : "";
  if (!KINDS.has(kind)) return null;
  const ok = (v: string | null): ProtoStep | null => (v === null ? null : { kind, value: v });
  switch (kind) {
    case "open_app": case "close_app": return /^[\w .+&'-]{1,60}$/.test(value) ? { kind, value } : null;
    case "open_url": return /^https?:\/\/[^\s"<>]+$/i.test(value) ? { kind, value } : null;
    case "rgb_color": return ok(colorHex(value));
    case "rgb_effect": return /^[\w .'&-]{2,60}$/.test(value) ? { kind, value } : null;
    case "rgb_brightness": case "volume": return ok(pct(value));
    case "rgb_off": case "rgb_on": return { kind };
    case "perf_mode": return /^(gaming|ai)$/.test(value.toLowerCase()) ? { kind, value: value.toLowerCase() } : null;
    case "media": return /^(play|pause)$/.test(value.toLowerCase()) ? { kind, value: value.toLowerCase() } : null;
    case "dnd": case "quiet": return /^(on|off)$/.test(value.toLowerCase()) ? { kind, value: value.toLowerCase() } : null;
    case "companion_mode": return /^(focus|game|party|night|off)$/.test(value.toLowerCase()) ? { kind, value: value.toLowerCase() } : null;
    case "wallpaper": return /\.(jpe?g|png|bmp)$/i.test(value) && /^([a-z]:\\|\/)/i.test(value) ? { kind, value } : null;
    case "ha": {
      const [svc, ...rest] = value.split(":");
      const target = rest.join(":").trim();
      return HA_SERVICES.includes(svc) && /^[\w .'-]{2,60}$/.test(target) ? { kind, value: `${svc}:${target}` } : null;
    }
    case "say": return value ? { kind, value: value.replace(/[<>]/g, "") } : null;
    case "wait": {
      const n = Number(value);
      return Number.isFinite(n) && n > 0 ? { kind, value: String(Math.min(30, Math.round(n))) } : null;
    }
    // A voice command, checked against the real command list when it's made and again when it runs (ops.ts).
    case "voice": return /^[\w .,'&%:+-]{2,120}$/.test(value) ? { kind, value: value.toLowerCase() } : null;
  }
  return null;
}

/** One step in plain words, for the read-back and the page. */
export function describeStep(s: ProtoStep): string {
  const v = s.value ?? "";
  switch (s.kind) {
    case "open_app": return `open ${v}`;
    case "close_app": return `close ${v}`;
    case "open_url": return `open ${v.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "")}`;
    case "rgb_color": return `set the lights to ${colorName(v)}`;
    case "rgb_effect": return `switch the lights to ${v}`;
    case "rgb_brightness": return `set the lights to ${v} percent`;
    case "rgb_off": return "turn the lights off";
    case "rgb_on": return "turn the lights on";
    case "perf_mode": return v === "gaming" ? "give the graphics card to games" : "give the graphics card to the AI";
    case "volume": return `set the volume to ${v} percent`;
    case "media": return v === "play" ? "play music" : "pause music";
    case "dnd": return v === "on" ? "turn on do not disturb" : "turn off do not disturb";
    case "quiet": return v === "on" ? "keep the companion quiet" : "let the companion talk again";
    case "companion_mode": return v === "off" ? "end the companion's mode" : `put the companion in ${v} mode`;
    case "wallpaper": return `change the wallpaper to ${v.split(/[\\/]/).pop()}`;
    case "ha": {
      const [svc, target] = v.split(/:(.*)/);
      return `${svc.replace(/_/g, " ").replace("media ", "")} the ${target}`;
    }
    case "say": return `say “${v}”`;
    case "wait": return `wait ${v} seconds`;
    case "voice": return v;
  }
}

/** "house party" → "House Party" (for what Argus says and shows). */
export const titleName = (name: string) => name.replace(/(^|[\s-])([a-z])/g, (_m, a: string, c: string) => a + c.toUpperCase());

/** "The movie night protocol will: dim the lights, then open Netflix." */
export function readBack(p: Pick<Protocol, "name" | "steps">): string {
  const parts = p.steps.map(describeStep);
  const list = parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")}, then ${parts[parts.length - 1]}`;
  return parts.length ? `The ${p.name} protocol will ${list}.` : `The ${p.name} protocol has no steps yet.`;
}

const S = (kind: StepKind, value?: string): ProtoStep => (value === undefined ? { kind } : { kind, value });
export const READY: Protocol[] = [
  { id: "gaming", name: "Gaming", builtIn: true, steps: [S("perf_mode", "gaming"), S("rgb_effect", "Neon Shift"), S("rgb_brightness", "100"), S("companion_mode", "game"), S("dnd", "on"), S("say", "Gaming protocol engaged. The graphics card is all yours.")] },
  { id: "work", name: "Work", builtIn: true, steps: [S("perf_mode", "ai"), S("rgb_color", "#d8ecff"), S("rgb_brightness", "80"), S("companion_mode", "off"), S("dnd", "off"), S("say", "Work protocol engaged. Ready when you are.")] },
  { id: "night", name: "Night", builtIn: true, steps: [S("rgb_color", "#ffc27a"), S("rgb_brightness", "20"), S("volume", "25"), S("companion_mode", "night"), S("say", "Night protocol engaged. Lights down.")] },
  { id: "focus", name: "Focus", builtIn: true, steps: [S("rgb_color", "#2fe6ff"), S("rgb_brightness", "60"), S("dnd", "on"), S("quiet", "on"), S("companion_mode", "focus"), S("say", "Focus protocol engaged. I'll hold everything that can wait.")] },
  { id: "movie", name: "Movie", builtIn: true, steps: [S("rgb_color", "#4b00ff"), S("rgb_brightness", "10"), S("dnd", "on"), S("companion_mode", "focus"), S("volume", "60"), S("say", "Movie protocol engaged. Enjoy the film.")] },
];
/** "Stand down": back to everyday (no protocol). */
export const STAND_DOWN: Protocol = { id: "standdown", name: "Stand down", builtIn: true, steps: [S("perf_mode", "ai"), S("companion_mode", "off"), S("dnd", "off"), S("quiet", "off"), S("rgb_on")] };

export const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "protocol";
/** "Movie night" from what was said: plain words, capitalized, without "protocol". */
export function cleanName(name: string): string {
  const w = name.toLowerCase().replace(/\b(the|a|an|protocol|routine)\b/g, " ").replace(/[^a-z0-9 '-]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
  return w ? w[0].toUpperCase() + w.slice(1) : "";
}

export function decodeStore(raw: string | undefined | null): ProtoStore {
  try {
    const v = JSON.parse(raw || "{}") ?? {};
    const list = (Array.isArray(v.list) ? v.list : [])
      .map((p: Protocol) => ({ id: slug(String(p?.id ?? p?.name ?? "")), name: cleanName(String(p?.name ?? "")) || "Protocol", steps: (Array.isArray(p?.steps) ? p.steps : []).map(validateStep).filter(Boolean).slice(0, 30) as ProtoStep[] }))
      .filter((p: Protocol) => p.id)
      .slice(0, 100);
    const hidden = (Array.isArray(v.hidden) ? v.hidden : []).filter((x: unknown) => typeof x === "string");
    return { v: 1, list, hidden };
  } catch {
    return { v: 1, list: [], hidden: [] };
  }
}
export const encodeStore = (s: ProtoStore) => JSON.stringify({ v: 1, list: s.list.map(({ id, name, steps }) => ({ id, name, steps })), hidden: s.hidden });

/** Every protocol: the ready-made ones (or the owner's edit of one), then the owner's own. */
export function allProtocols(s: ProtoStore): Protocol[] {
  const mine = new Map(s.list.map((p) => [p.id, p]));
  const ready = READY.filter((r) => !s.hidden.includes(r.id)).map((r) => (mine.has(r.id) ? { ...mine.get(r.id)!, builtIn: true } : r));
  return [...ready, ...s.list.filter((p) => !READY.some((r) => r.id === p.id))];
}

/** The protocol a spoken name means ("gaming", "the movie night"). */
export function findProtocol(name: string, list: Protocol[]): Protocol | null {
  const w = cleanName(name).toLowerCase();
  if (!w) return null;
  const n = (p: Protocol) => p.name.toLowerCase();
  const stem = (s: string) => s.replace(/(ing|e)$/, "");
  return list.find((p) => n(p) === w || p.id === slug(w)) ?? list.find((p) => stem(n(p)) === stem(w)) ?? (w.length >= 4 ? list.find((p) => n(p).startsWith(w) || w.startsWith(n(p))) : undefined) ?? null;
}

/** Saves a protocol (a ready-made one becomes the owner's edit of it). */
export function upsert(s: ProtoStore, p: Protocol): ProtoStore {
  const clean: Protocol = { id: p.id || slug(p.name), name: cleanName(p.name) || p.name, steps: p.steps.map(validateStep).filter(Boolean) as ProtoStep[] };
  return { ...s, list: [...s.list.filter((x) => x.id !== clean.id), clean], hidden: s.hidden.filter((h) => h !== clean.id) };
}

/** Removes the owner's protocol; for a ready-made one, removes the edit (back to the original). */
export function remove(s: ProtoStore, id: string, hideReady = false): ProtoStore {
  const isReady = READY.some((r) => r.id === id);
  return { ...s, list: s.list.filter((x) => x.id !== id), hidden: isReady && hideReady ? [...new Set([...s.hidden, id])] : s.hidden };
}
