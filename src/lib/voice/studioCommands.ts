// Voice Studio from chat and voice (tests: tests/ui/voiceStudioCommands.test.mjs). Built-in phrasings
// (zero tokens) for the voice_studio action, the request the studio page reads, and the local AI prompt for
// "make 5 lines for my shopkeeper". catalog.ts adds STUDIO_CATALOG to its list; registry.ts runs the action.
import type { ArgValue, Step } from "./commands.ts";
import type { CatalogEntry } from "./catalog.ts";

type Slots = Record<string, string>;
const st = (args: Record<string, ArgValue>): Step => ({ action: "voice_studio", args });
export const MAX_AI_LINES = 50;

const lines = (s: Slots): Step | null => {
  if (!/^\d{1,4}$/.test(s.count ?? "")) return null;
  const n = Math.max(1, Math.min(MAX_AI_LINES, Number(s.count)));
  const args: Record<string, ArgValue> = { op: "lines", count: String(n), character: s.character.trim() };
  if (s.about) args.about = s.about.trim();
  return st(args);
};

export const STUDIO_CATALOG: CatalogEntry[] = [
  {
    group: "Voice Studio", describe: "Read the last answer in a voice", example: "read this in the storyteller voice",
    phrases: ["read (this|that|it|the last answer|the answer) (in|with) [the|a|my] {voice} voice", "read (this|that|it|the last answer) as [the|a|my] {voice}"],
    to: (s) => st({ op: "read", voice: s.voice }),
  },
  {
    group: "Voice Studio", describe: "Write voice lines for a character (local AI)", example: "make 5 lines for my shopkeeper",
    phrases: ["(make|write|generate|create) {count} [voice|dialogue] lines for [my|the|a|an] {character} about {about}", "(make|write|generate|create) {count} [voice|dialogue] lines for [my|the|a|an] {character}"],
    to: lines,
  },
  {
    group: "Voice Studio", describe: "Design a new voice from words", example: "make a new voice that sounds like a gruff old pirate",
    phrases: ["(make|design|create) a [new] voice (for|like|that sounds like|which sounds like|of) {description}"],
    to: (s) => st({ op: "design", description: s.description }),
  },
  {
    group: "Voice Studio", describe: "Voice every line of the open script", example: "voice all the lines",
    phrases: ["(voice|generate|record) all [the] [voice] lines", "(voice|generate) the (whole|entire) script"],
    to: () => st({ op: "batch" }),
  },
  {
    group: "Voice Studio", describe: "Export the voice lines (to a folder or your Godot game)", example: "export the voice lines to godot",
    phrases: ["export [the|my] voice lines to {target}", "export [the|my] voice lines"],
    to: (s) => st({ op: "export", target: /godot|game|project/.test(s.target ?? "") ? "godot" : "folder" }),
  },
];

export type StudioRequest =
  | { op: "read"; voice: string }
  | { op: "lines"; count: number; character: string; about: string }
  | { op: "design"; description: string }
  | { op: "batch" }
  | { op: "export"; target: "godot" | "folder" };

/** Where the request waits when the studio page isn't open yet (it reads and clears it on open). */
export const STUDIO_REQUEST_KEY = "omnex.voiceStudioRequest";
export const STUDIO_REQUEST_EVENT = "omnex:voice-studio-request";

export function studioRequest(a: Record<string, ArgValue>): StudioRequest | null {
  const s = (k: string) => (typeof a[k] === "string" ? (a[k] as string).trim() : "");
  switch (a.op) {
    case "read": return { op: "read", voice: s("voice") };
    case "lines": return { op: "lines", count: Math.max(1, Math.min(MAX_AI_LINES, Number(s("count")) || 5)), character: s("character"), about: s("about") };
    case "design": return s("description") ? { op: "design", description: s("description") } : null;
    case "batch": return { op: "batch" };
    case "export": return { op: "export", target: s("target") === "godot" ? "godot" : "folder" };
    default: return null;
  }
}

export function describeStudio(a: Record<string, ArgValue>): string {
  const r = studioRequest(a);
  if (!r) return "Open Voice Studio";
  switch (r.op) {
    case "read": return `Read the last answer in the ${r.voice || "chosen"} voice`;
    case "lines": return `Write ${r.count} voice lines for ${r.character || "a character"}${r.about ? ` about ${r.about}` : ""} (local AI) in Voice Studio`;
    case "design": return `Design a new voice: ${r.description}`;
    case "batch": return "Voice every line of the open script";
    case "export": return r.target === "godot" ? "Export the voice lines to your Godot project" : "Export the voice lines to a folder";
  }
}

const ROLE_WORDS: Record<string, string[]> = {
  narrator: ["storyteller", "narrator", "audiobook"],
  storyteller: ["storyteller", "narrator", "audiobook"],
  main: ["main"],
};

/** A voice by name ("atlas") or by style ("storyteller"; "narrator" finds storyteller voices too). */
export function findVoiceByWords<T extends { key: string; name: string; styles?: string[] }>(voices: T[], words: string): T | null {
  const w = words.toLowerCase().replace(/\bvoice\b/g, "").trim();
  if (!w) return null;
  const byName = voices.find((v) => v.name.toLowerCase() === w) ?? voices.find((v) => v.name.toLowerCase().includes(w) || v.key.toLowerCase().endsWith(`:${w}`));
  if (byName) return byName;
  const wanted = ROLE_WORDS[w] ?? [w];
  return voices.find((v) => (v.styles ?? []).some((s) => wanted.includes(s.toLowerCase()))) ?? null;
}

/** Prompt for the local model (LM Studio): short, speakable lines, one per row. */
export function linesPrompt(o: { count: number; character: string; about?: string; style?: string }): { system: string; user: string } {
  const system = [
    "You write short spoken lines for voice acting. Reply with the lines only, one per row, numbered 1., 2., …",
    "Each line is one or two sentences a character says out loud. No stage directions, no narration, no quotes.",
    "You may use these emotion tags where they fit: <laugh> <chuckle> <sigh> <cough> <sniffle> <groan> <yawn> <gasp>.",
    "Never imitate a real person, actor or a famous character.",
  ].join(" ");
  const user = `Write ${o.count} different lines for the character "${o.character}"${o.about ? ` about ${o.about}` : ""}${o.style ? ` (${o.style})` : ""}.`;
  return { system, user };
}

/** The model's answer → clean lines (numbering, bullets, quotes and "Name:" removed), at most `max`. */
export function parseLinesAnswer(raw: string, character: string, max: number): string[] {
  const text = raw.replace(/<think>[\s\S]*?<\/think>/gi, "");
  const prefix = new RegExp(`^${character.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*:\\s*`, "i");
  const rows = text.split(/\r?\n/);
  const LISTED = /^\s*(\d{1,3}[.)]|[-*•])\s+/;
  const anyListed = rows.some((r) => LISTED.test(r));
  const out: string[] = [];
  for (const row of rows) {
    const listed = LISTED.test(row);
    // In a numbered answer, other rows ("Sure! Here are some lines.") aren't lines.
    if (anyListed && !listed && !prefix.test(row.trim())) continue;
    let t = row.replace(/^\s*(\d{1,3}[.)]|[-*•])\s+/, "").replace(prefix, "").trim();
    if (!t) continue;
    if (!listed && !prefix.test(row.trim()) && /:\s*$/.test(t)) continue; // "Here you go:"
    t = t.replace(/^["“”']+|["“”']+$/g, "").trim();
    if (!t || t.length > 600) continue;
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}
