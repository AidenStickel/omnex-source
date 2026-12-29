// Argus brain part 2, Task 6: awareness for "this", "that" and "it" (plan 2026-12-29-argus-brain-part2.md; owner's
// "get it first try" answers): the clipboard's text, the selected text, recent files, and a light always-on screen
// summary (the window in front and its top controls, read every few seconds with UI Automation; local only, nothing
// saved). The summary and a clipboard snippet go in the per-request note next to the owner's words, never the system
// prompt (the brain speed rule). Secrets (passwords, keys, card numbers) never go in. Pure. Tests: brainAware.test.mjs.
import { looksSecret } from "../hands/safety.ts";
import type { AbilityResult } from "./abilities.ts";

export interface Glance {
  title: string;
  exe: string;
  names: string[];
  uac?: boolean;
  /** When it was read (ms). */
  at?: number;
}
export interface AwareDeps {
  clipboard: () => Promise<string>;
  selection: () => Promise<string>;
  recent: (n: number) => Promise<string[]>;
}

const one = (t: string) => t.replace(/\s+/g, " ").trim();
const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/** The glance in one line ("Chrome: “Inbox - Gmail”, showing Compose, Inbox, Search mail"). */
export function glanceLine(g: Glance | null, now: number, maxAgeMs = 30_000): string {
  if (!g || !g.title || (g.at !== undefined && now - g.at > maxAgeMs)) return "";
  if (g.uac) return "A Windows permission prompt is in front.";
  const app = g.exe.replace(/\.exe$/i, "");
  return `${app}: “${cut(one(g.title), 70)}”${g.names.length ? `, showing ${g.names.slice(0, 8).map((n) => cut(one(n), 24)).join(", ")}` : ""}`;
}

/** The clipboard for the note: a short, single-line snippet, never a secret. */
export function clipLine(text: string): string {
  const t = one(text);
  if (!t || looksSecret(t)) return "";
  return `Clipboard: “${cut(t, 120)}”`;
}

/** The note's awareness lines. */
export function awareNote(g: Glance | null, clip: string, now: number): string {
  const lines = [glanceLine(g, now) && `Screen now: ${glanceLine(g, now)}.`, clipLine(clip)];
  return lines.filter(Boolean).join("\n");
}

/** Whether to read the window again: a new title, or the last reading is old. */
export const glanceDue = (last: Glance | null, title: string, now: number, everyMs = 30_000) => !last || last.title !== title || now - (last.at ?? 0) > everyMs;

export function awareOps(d: AwareDeps) {
  const fail = (e: unknown): AbilityResult => ({ ok: false, say: typeof e === "string" ? e : e instanceof Error ? e.message : String(e) });
  return {
    read_clipboard: async (): Promise<AbilityResult> => {
      const t = (await d.clipboard().catch(() => "")).trim();
      if (!t) return { ok: false, say: "The clipboard has no text." };
      if (looksSecret(t)) return { ok: false, say: "The clipboard holds something that looks like a password or key, so I'll leave it alone." };
      return { ok: true, say: `Clipboard text: ${cut(t, 1000)}`, more: true };
    },
    selected_text: async (): Promise<AbilityResult> => {
      try {
        const t = (await d.selection()).trim();
        if (looksSecret(t)) return { ok: false, say: "That looks like a password or key, so I'll leave it alone." };
        return { ok: true, say: `Selected text: ${cut(t, 1000)}`, more: true };
      } catch (e) {
        return fail(e);
      }
    },
    recent_files: async (): Promise<AbilityResult> => {
      const f = await d.recent(10).catch(() => [] as string[]);
      return f.length ? { ok: true, say: `Recent files, newest first: ${f.join("; ")}.`, more: true } : { ok: false, say: "Windows shows no recent files." };
    },
  };
}

export const AWARE_OPS = ["read_clipboard", "selected_text", "recent_files"] as const;
