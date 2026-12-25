// N198 Tool kits and critics: the screen's rules, as pure functions (tests/ui/kits.test.mjs).
// The Rust side is src-tauri/src/kits.rs (kits) and personas.rs (critics).

export interface Cost { prompt: number; tools: number; skills: number; total: number }
export interface Shared { kit: string; project: string }
export interface ToolState { name: string; about: string; tokens: number; present: boolean; page: string; command?: string; args?: string[]; sharedWith: Shared[] }
export interface SkillState { name: string; about: string; tokens: number; present: boolean }
export interface ArchiveState { name: string; title: string; present: boolean }
export interface KitTool { name: string; about: string; tokens: number; command?: string; args?: string[]; page?: string }
export interface Kit {
  id: string; name: string; about: string; prompt: string;
  tools: KitTool[]; skills: { name: string; about: string; tokens: number }[];
  library: { name: string; title: string }[]; prompts: { name: string; body: string }[];
  checks: string[]; critics: string[];
}
export interface KitView { kit: Kit; cost: Cost }
export interface KitStatus {
  kit: KitView | null; tools: ToolState[]; skills: SkillState[]; archives: ArchiveState[];
  warning: string | null;
}
export interface Applied { kit: string | null; addedTemplates: string[]; addedPersonas: string[] }

/** The critic personas from the starter kit (Rust: personas::CRITICS). */
export const CRITICS: { id: string; name: string }[] = [
  { id: "bug-hunter", name: "Bug hunter" },
  { id: "security", name: "Security" },
  { id: "plain-reader", name: "Plain-language reader" },
];

/** Critics run only after the session's check passed (N183). */
export function criticsAllowed(state: string | null | undefined): boolean {
  return state === "pass";
}

export function criticNote(state: string | null | undefined): string {
  return criticsAllowed(state) ? "" : "Critics run only after the check passes.";
}

const n = (x: number) => x.toLocaleString("en-US");

export function tokenLine(c: Cost): string {
  return `About ${n(c.total)} tokens (prompt ${n(c.prompt)}, tools ${n(c.tools)}, skills ${n(c.skills)})`;
}

function sharedText(s: Shared[]): string {
  if (!s.length) return "";
  return ` Also used by ${s.map(x => `${x.kit} in “${x.project}”`).join(" and ")}.`;
}

export function toolLine(t: ToolState): string {
  const base = t.present ? "Ready." : t.page ? `Missing. Set it up on the ${t.page[0].toUpperCase()}${t.page.slice(1)} page.` : "Missing. Press Add to set it up for Claude Code and Codex.";
  const shared = sharedText(t.sharedWith);
  return t.present && !shared ? "Ready" : base + shared;
}

export function archiveLine(a: ArchiveState): string {
  return a.present ? "On this PC" : "Not downloaded yet";
}

export function missingParts(s: Pick<KitStatus, "tools" | "skills" | "archives">): { tools: number; skills: number; archives: number } {
  return { tools: s.tools.filter(t => !t.present).length, skills: s.skills.filter(t => !t.present).length, archives: s.archives.filter(t => !t.present).length };
}

export function kitSummary(s: Pick<KitStatus, "tools" | "skills" | "archives">): string {
  const m = missingParts(s);
  const parts: string[] = [];
  if (m.tools) parts.push(`${m.tools} tool${m.tools > 1 ? "s" : ""}`);
  if (m.skills) parts.push(`${m.skills} skill${m.skills > 1 ? "s" : ""}`);
  if (m.archives) parts.push(`${m.archives} Library archive${m.archives > 1 ? "s" : ""}`);
  return parts.length ? `On. Still to add: ${parts.join(", ")}.` : "Everything this kit needs is ready.";
}
