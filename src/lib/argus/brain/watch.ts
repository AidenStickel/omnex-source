// Argus brain part 2, Task 8: watch and learn (plan 2026-12-29-argus-brain-part2.md; owner A7). "Argus, watch me do
// this" starts noting the owner's own clicks and keys (Rust argus/watch.rs: by name, never typing in password or
// sign-in boxes); "that's it, call it morning setup" turns them into a skill (part 1's skills store, skills.ts) whose
// steps are screen abilities: bring the app forward, click a control by its name, type into a named box, press keys.
// Saying the name again ("morning setup", "do my morning setup") replays it; a button that moved is found again by its
// name. Nothing is shown as a command list. Pure. Tests: tests/ui/brainWatch.test.mjs.
import type { AbilityResult, Args } from "./abilities.ts";
import { normSaid, type Skill, type SkillStep } from "./skills.ts";

export interface Watched {
  kind: "app" | "click" | "type" | "keys";
  name: string;
  role: string;
  window: string;
  text: string;
  keys: string;
}
export interface WatchDeps {
  start: () => Promise<void>;
  /** Stops; the steps and how many were left out (secret boxes, things without names). */
  finish: () => Promise<{ steps: Watched[]; skipped: number }>;
  skills: () => Promise<Skill[]>;
  save: (skills: Skill[]) => Promise<void>;
  now: () => number;
  /** Steps waiting for a name (kept by the runtime between requests). */
  hold: { steps: SkillStep[] | null };
}

const ROLE: Record<string, string> = { button: "button", splitbutton: "button", edit: "box", combobox: "box", document: "box", link: "link", hyperlink: "link", tabitem: "tab", menuitem: "menu", listitem: "item", treeitem: "item", dataitem: "item", checkbox: "checkbox" };

/** Watched steps → skill steps (screen abilities). */
export function toSkillSteps(steps: Watched[]): SkillStep[] {
  const out: SkillStep[] = [];
  for (const w of steps) {
    if (w.kind === "app" && w.name) out.push({ name: "focus_app", args: { name: w.name } });
    else if (w.kind === "click" && w.name) out.push({ name: "click_element", args: { name: w.name, ...(ROLE[w.role] ? { role: ROLE[w.role] } : {}) } });
    else if (w.kind === "type" && w.text) out.push({ name: "type_text", args: { text: w.text, ...(w.name ? { into: w.name } : {}) } });
    else if (w.kind === "keys" && w.keys) out.push({ name: "press_keys", args: { keys: w.keys } });
  }
  // The same app twice in a row once.
  return out.filter((s, i) => !(s.name === "focus_app" && out[i - 1]?.name === "focus_app" && out[i - 1].args.name === s.args.name));
}

/** "open Notepad, click File, type “Hi”, press ctrl+s" (the first few). */
export function stepsLine(steps: SkillStep[], n = 6): string {
  const one = (s: SkillStep) => (s.name === "focus_app" ? `open ${s.args.name}` : s.name === "click_element" ? `click ${s.args.name}` : s.name === "type_text" ? `type “${String(s.args.text).slice(0, 24)}”` : `press ${s.args.keys}`);
  return steps.slice(0, n).map(one).join(", ") + (steps.length > n ? `, and ${steps.length - n} more` : "");
}

/** A spoken name → the pattern a request must match ("call it my morning setup" → "morning setup"). */
export const nameOf = (said: string) => normSaid(said.replace(/^(?:call it|name it|save it as|its called|it's called)\s+/i, "")).replace(/^(?:my|the)\s+/, "");

/** The new skill list with this recording saved under its name (a skill of the same name is replaced). */
export function saveAs(skills: Skill[], name: string, steps: SkillStep[], now: number): Skill[] {
  const pattern = nameOf(name);
  const id = Math.max(0, ...skills.map((s) => s.id)) + 1;
  return [...skills.filter((s) => s.pattern !== pattern), { id, pattern, steps, uses: 0, at: now }].slice(-60);
}

export function watchOps(d: WatchDeps) {
  const fail = (e: unknown): AbilityResult => ({ ok: false, say: typeof e === "string" ? e : e instanceof Error ? e.message : String(e) });
  const keep = async (name: string): Promise<AbilityResult> => {
    const steps = d.hold.steps;
    if (!steps?.length) return { ok: false, say: "I haven't anything new to name. Say “watch me do this” first." };
    d.hold.steps = null;
    await d.save(saveAs(await d.skills(), name, steps, d.now()));
    return { ok: true, say: `Learned “${nameOf(name)}”: ${stepsLine(steps)}. Say “${nameOf(name)}” and I'll do it.` };
  };
  return {
    watch_me: async (): Promise<AbilityResult> => {
      try {
        await d.start();
        return { ok: true, say: "Watching. Do it your way; I'll skip anything typed in password boxes. Say “that's it” when you're done." };
      } catch (e) {
        return fail(e);
      }
    },
    stop_watching: async (a: Args): Promise<AbilityResult> => {
      try {
        const r = await d.finish();
        const pending = (d.hold.steps = toSkillSteps(r.steps));
        const left = r.skipped ? ` (${r.skipped} left out: secret boxes or things without names)` : "";
        if (!pending.length) return { ok: false, say: `I didn't catch any steps I could repeat${left}.` };
        const name = String(a.name ?? "").trim();
        if (name) return keep(name);
        return { ok: true, say: `Got ${pending.length} steps: ${stepsLine(pending)}${left}. What shall I call it?` };
      } catch (e) {
        return fail(e);
      }
    },
    name_learned: async (a: Args): Promise<AbilityResult> => keep(String(a.name ?? "")),
  };
}

export const WATCH_OPS = ["watch_me", "stop_watching", "name_learned"] as const;
