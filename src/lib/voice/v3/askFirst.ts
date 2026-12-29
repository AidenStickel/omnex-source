// Voice control 3: the editable "ask first" list (owner's answers 7 and 9). Normal commands never ask; the risky
// ones ask once. The owner can add actions that should always ask, or drop ones that shouldn't, except the
// ones that always ask: power changes, deleting, sending code to an agent, pressing keys in other programs and
// closing every window. Kept per device in device.voice.askFirst. Tests: tests/ui/voice3Actions.test.mjs.
import { ACTIONS, needsConfirm, type Step } from "../commands.ts";

export const ASK_FIRST_KEY = "device.voice.askFirst";
export interface AskRules { always: string[]; never: string[] }
/** Always ask, whatever the list says. */
export const LOCKED = new Set(["power", "chat_delete", "delete_last_note", "macro_delete", "code_send", "press_keys", "close_others", "run_automation"]);

export function parseAskRules(raw: string | undefined | null): AskRules {
  try {
    const v = JSON.parse(raw || "{}");
    const ids = new Set(ACTIONS.map((a) => a.id));
    const list = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string" && ids.has(s)) : []);
    return { always: list(v.always), never: list(v.never).filter((s) => !LOCKED.has(s)) };
  } catch {
    return { always: [], never: [] };
  }
}

/** Whether this step asks "Sure?" first, with the owner's list applied. */
export function asksFirst(st: Step, rules: AskRules): boolean {
  if (LOCKED.has(st.action)) return needsConfirm(st) || st.action === "power";
  if (rules.always.includes(st.action)) return true;
  if (rules.never.includes(st.action)) return false;
  return needsConfirm(st);
}

/** Rows for Settings: every action that asks by default or could be made to ask. */
export function askRows(rules: AskRules): { id: string; label: string; asks: boolean; locked: boolean }[] {
  return ACTIONS.filter((a) => a.risk !== "safe" || a.pc || rules.always.includes(a.id)).map((a) => {
    const locked = LOCKED.has(a.id);
    const byDefault = a.risk === "confirm";
    return { id: a.id, label: a.describe, locked, asks: locked || rules.always.includes(a.id) || (byDefault && !rules.never.includes(a.id)) };
  });
}

/** The list after ticking or unticking one row. */
export function toggleAsk(rules: AskRules, id: string, ask: boolean): AskRules {
  if (LOCKED.has(id)) return rules;
  const def = ACTIONS.find((a) => a.id === id)?.risk === "confirm";
  const always = rules.always.filter((x) => x !== id);
  const never = rules.never.filter((x) => x !== id);
  if (ask && !def) always.push(id);
  if (!ask && def) never.push(id);
  return { always, never };
}
