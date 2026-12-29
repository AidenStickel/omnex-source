// Argus Control: SignalRGB by voice (owner's answer 5; the owner runs SignalRGB on this PC).
// Two ways in, both on this computer only (src-tauri/src/argus_control.rs):
//   1. SignalRGB's local API (127.0.0.1:16038, turned on in SignalRGB → Settings; some calls need Pro):
//      brightness, lights on/off, effects by id, next/previous/shuffle, and the current effect (for restore).
//   2. Its application URL through SignalRgbLauncher.exe (no API or Pro needed):
//      effect/apply/<name>?<param>=<value>&-silentlaunch-. A color is the built-in "Solid Color" effect with
//      color=#rrggbb and breathe=false.
// Without the API, "dim" darkens the last solid color and "lights off" is solid black. Tests:
// tests/ui/argusControl.test.mjs.
import { darken } from "./colors.ts";

export type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

export const BUILTIN_EFFECTS = ["Solid Color", "Rainbow", "Neon Shift", "Side To Side", "Screen Ambience"];
const ALIASES: [RegExp, string][] = [
  [/^(ambien(t|ce)|screen ambience|match (my|the) screen|screen (colou?rs?|sync))$/, "Screen Ambience"],
  [/^(rainbow( wave| colou?rs)?|colou?r cycle|all the colou?rs)$/, "Rainbow"],
  [/^(neon|neon shift)$/, "Neon Shift"],
  [/^(side to side|back and forth)$/, "Side To Side"],
  [/^(solid|solid colou?r|plain)$/, "Solid Color"],
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

/** "rainbow mode", "the neon shift effect" → an installed effect's name, or null. `strict`: whole names and aliases only. */
export function matchEffect(said: string, names: string[], strict = false): string | null {
  const w = norm(said).replace(/^(the|a|an) /, "").replace(/ (mode|effect|lights|lighting|rgb|scene)$/, "").replace(/ (mode|effect)$/, "").trim();
  if (!w) return null;
  const all = [...new Set([...names, ...BUILTIN_EFFECTS])];
  const exact = all.find((n) => norm(n) === w);
  if (exact) return exact;
  for (const [re, n] of ALIASES) if (re.test(w) && all.includes(n)) return n;
  if (strict || w.length < 4) return null;
  return all.find((n) => norm(n).startsWith(w)) ?? all.find((n) => norm(n).includes(w)) ?? null;
}

/** encodeURIComponent plus the characters it leaves alone ( ! ' ( ) * ) that the PC side refuses. */
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** SignalRGB's application URL for an effect with its settings, silent (SignalRGB stays in the background). */
export function effectUrl(name: string, params: Record<string, string> = {}): string {
  const q = Object.entries(params).map(([k, v]) => `${enc(k)}=${enc(v)}`);
  return `effect/apply/${enc(name)}?${[...q, "-silentlaunch-"].join("&")}`;
}

export const colorUrl = (hex: string) => effectUrl("Solid Color", { color: hex.toLowerCase(), breathe: "false" });

export interface RgbState { name: string; id: string; brightness: number; enabled: boolean }
/** GET /api/v1/lighting → the current effect, brightness and on/off. */
export function parseState(v: unknown): RgbState | null {
  const d = (v as { data?: { id?: unknown; attributes?: Record<string, unknown> } })?.data;
  const a = d?.attributes;
  if (!a) return null;
  return { name: String(a.name ?? ""), id: String(d?.id ?? ""), brightness: Number(a.global_brightness ?? 100), enabled: a.enabled !== false };
}

/** GET /api/v1/lighting/effects → [{ id, name }]. */
export function parseEffects(v: unknown): { id: string; name: string }[] {
  const items = (v as { data?: { items?: { id?: unknown; attributes?: { name?: unknown } }[] } })?.data?.items;
  return Array.isArray(items) ? items.filter((i) => i.id && i.attributes?.name).map((i) => ({ id: String(i.id), name: String(i.attributes?.name) })) : [];
}

/** What was last set, so "lights on" and "dim" work without the API. Kept on this PC. */
export interface RgbLast { kind: "color" | "effect"; value: string }
const LAST_KEY = "omnex.argus.rgbLast";
export function loadLast(): RgbLast | null {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(LAST_KEY) ?? "null");
    return v && (v.kind === "color" || v.kind === "effect") && typeof v.value === "string" ? v : null;
  } catch {
    return null;
  }
}
function saveLast(l: RgbLast) {
  try {
    globalThis.localStorage?.setItem(LAST_KEY, JSON.stringify(l));
  } catch {
    // no storage: remembered until Omnex closes
  }
}

/** SignalRGB: the API first, the effect link when the API is off. Every method returns a short spoken line. */
export class Rgb {
  private effects: { id: string; name: string }[] | null = null;
  last: RgbLast | null = loadLast();
  private invoke: Invoke;
  private port: number;
  constructor(invoke: Invoke, port = 16038) {
    this.invoke = invoke;
    this.port = port;
  }

  private api<T = unknown>(op: string, extra: Record<string, unknown> = {}) {
    return this.invoke<T>("argus_rgb", { op, port: this.port, ...extra });
  }
  private link(url: string) {
    return this.invoke<void>("argus_rgb_url", { url });
  }
  private remember(l: RgbLast) {
    this.last = l;
    saveLast(l);
  }

  /** The current effect, brightness and on/off, or null when the API is off. */
  async state(): Promise<RgbState | null> {
    return parseState(await this.api("state").catch(() => null));
  }

  async color(hex: string, name = hex): Promise<string> {
    await this.link(colorUrl(hex));
    this.remember({ kind: "color", value: hex });
    await this.api("enabled", { value: 1 }).catch(() => {});
    return `Lights set to ${name}.`;
  }

  async effect(name: string): Promise<string> {
    this.effects ??= parseEffects(await this.api("effects").catch(() => null));
    const hit = this.effects.find((e) => e.name.toLowerCase() === name.toLowerCase());
    let viaApi = false;
    if (hit) viaApi = await this.api("apply", { id: hit.id }).then(() => true, () => false);
    if (!viaApi) await this.link(effectUrl(name));
    this.remember({ kind: "effect", value: name });
    return `${name} on.`;
  }

  /** Brightness in percent: the API's global brightness, else a darker solid color. */
  async brightness(pct: number): Promise<string> {
    const p = Math.max(0, Math.min(100, Math.round(pct)));
    if (await this.api("brightness", { value: p }).then(() => true, () => false)) return `Lights at ${p} percent.`;
    if (this.last?.kind === "color") {
      await this.link(colorUrl(darken(this.last.value, p)));
      return `Lights at ${p} percent.`;
    }
    throw new Error("Brightness needs SignalRGB's local API (SignalRGB → Settings), or set a color first.");
  }

  async off(): Promise<string> {
    if (await this.api("enabled", { value: 0 }).then(() => true, () => false)) return "Lights off.";
    await this.link(colorUrl("#000000"));
    return "Lights off.";
  }

  async on(): Promise<string> {
    if (await this.api("enabled", { value: 1 }).then(() => true, () => false)) return "Lights on.";
    const l = this.last;
    if (l?.kind === "effect") await this.link(effectUrl(l.value));
    else await this.link(colorUrl(l?.value ?? "#2fe6ff"));
    return "Lights on.";
  }

  /** next, previous or shuffle (API only). */
  async step(op: "next" | "previous" | "shuffle"): Promise<string> {
    const v = parseState(await this.api(op));
    return v?.name ? `${v.name}.` : op === "shuffle" ? "Shuffled." : "Done.";
  }

  /** Puts back an earlier state (used after a test). */
  async restore(s: RgbState): Promise<void> {
    if (s.id) await this.api("apply", { id: s.id }).catch(() => {});
    await this.api("brightness", { value: s.brightness }).catch(() => {});
    await this.api("enabled", { value: s.enabled ? 1 : 0 }).catch(() => {});
  }
}
