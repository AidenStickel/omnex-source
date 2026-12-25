// Voice meaning ladder: proposing new abilities (spec section C). When the owner asks for the same thing three
// times and no command could do it, voice control drafts it — a custom command when existing actions can do it
// (the home AI plans the steps), otherwise an idea for Build itself — and leaves a panel note pointing at the
// Improve page. Nothing changes until the owner approves there. Commands Omnex makes by itself
// (autoCommands.ts) are a separate feature with their own switch and stay as they are.
// Drafts live in the voice store (kind "drafts", this PC only). Tests: tests/ui/voiceTrain.test.mjs.
import { invoke } from "@tauri-apps/api/core";
import { failedRequests, type Heard } from "../autoCommands.ts";
import { buildUnderstandSystem, buildUnderstandUser, parseAiActions, type Step } from "../commands.ts";
import { normalize } from "../text.ts";
import { storeGet, storeSet } from "./backend.ts";
import { VOICE_DRAFT } from "../events.ts";
import { grounded } from "./resolve.ts";

export const PROPOSE_AT = 3;

export interface Draft { id: string; said: string; n: number; kind: "command" | "code"; steps?: Step[]; idea?: string; at: number; state: "waiting" | "approved" | "dismissed" }
export interface DraftBox { load: () => Promise<Draft[]>; save: (d: Draft[]) => Promise<void> }

/** Requests no command could do, asked PROPOSE_AT times or more in two weeks. */
export const unmetRequests = (history: Heard[], now = Date.now()) => failedRequests(history, now).filter((r) => r.n >= PROPOSE_AT);

/** The unmet requests that have no draft yet (a dismissed one is never proposed again). */
export function toPropose(history: Heard[], drafts: Draft[], now = Date.now()) {
  const had = new Set(drafts.map((d) => d.said));
  return unmetRequests(history, now).filter((r) => !had.has(r.said));
}

export const draftNote = (d: Draft) => `You asked for “${d.said}” ${d.n} times; I drafted it — open it on the Improve page.`;

/** Drafts a request (once): a custom command when `plan` finds steps for it, else an idea for Build itself. */
export async function proposeAbility(said: string, deps: DraftBox & { plan: (said: string) => Promise<Step[] | null>; n?: number; now?: number }): Promise<string> {
  const s = normalize(said);
  const list = await deps.load();
  const old = list.find((d) => d.said === s);
  if (old) return old.id;
  const now = deps.now ?? Date.now();
  const steps = await deps.plan(s).catch(() => null);
  const id = `vd-${now.toString(36)}-${list.length}`;
  const d: Draft = steps?.length
    ? { id, said: s, n: deps.n ?? PROPOSE_AT, kind: "command", steps, at: now, state: "waiting" }
    : { id, said: s, n: deps.n ?? PROPOSE_AT, kind: "code", idea: `Voice control: make “${s}” work (asked ${deps.n ?? PROPOSE_AT} times; no command could do it).`, at: now, state: "waiting" };
  await deps.save([...list, d].slice(-100));
  return id;
}

/** The owner's OK: the custom command is saved, or the idea goes to Build itself (which still asks before keeping code). */
export async function approveDraft(d: Draft, act: { saveCommand: (phrase: string, steps: Step[]) => Promise<void>; addIdea: (text: string) => Promise<void> }, box: DraftBox): Promise<Draft> {
  if (d.kind === "command" && d.steps?.length) await act.saveCommand(d.said, d.steps);
  else await act.addIdea(d.idea ?? d.said);
  return mark(d, "approved", box);
}

export const dismissDraft = (d: Draft, box: DraftBox) => mark(d, "dismissed", box);

async function mark(d: Draft, state: Draft["state"], box: DraftBox): Promise<Draft> {
  const next = { ...d, state };
  await box.save((await box.load()).map((x) => (x.id === d.id ? next : x)));
  return next;
}

// ---------- the real store, the home AI and the panel hook ----------

export const storeBox: DraftBox = {
  load: async () => {
    try {
      const v = JSON.parse((await storeGet("drafts")) || "[]");
      return Array.isArray(v) ? (v as Draft[]) : [];
    } catch {
      return [];
    }
  },
  save: (d) => storeSet("drafts", JSON.stringify(d)).then(() => {}),
};

/** The home AI plans steps from existing actions; only plans grounded in what was said count. */
export async function planWithHomeAi(said: string): Promise<Step[] | null> {
  const { askHome } = await import("../homeAi");
  const raw = await askHome(buildUnderstandSystem(), buildUnderstandUser(said, { page: "", labels: [] }));
  const p = parseAiActions(raw ?? "");
  return p.ok && p.steps.length && grounded(said, p.steps) ? p.steps : null;
}

let busy = false;
/** After "I don't have that command": drafts the request when this was the third time. */
export async function proposeIfUnmet(failed: string, now = Date.now()) {
  if (busy) return;
  busy = true;
  try {
    const history = ((await invoke<Heard[] | null>("voice_history_recent", { days: 14 }).catch(() => null)) ?? []).filter((h) => h && typeof h.heard === "string");
    const k = normalize(failed);
    // The failure just now may not be in the history yet.
    const recent = history.some((h) => !h.ok && normalize(h.heard) === k && now - h.at < 3000);
    const all = recent ? history : [...history, { at: now, heard: failed, ok: false, plan: [] }];
    const want = toPropose(all, await storeBox.load(), now).find((r) => r.said === k);
    if (!want) return;
    await proposeAbility(want.said, { ...storeBox, plan: planWithHomeAi, n: want.n, now });
    const d = (await storeBox.load()).find((x) => x.said === want.said);
    if (d && typeof window !== "undefined") window.dispatchEvent(new CustomEvent(VOICE_DRAFT, { detail: { note: draftNote(d) } }));
  } finally {
    busy = false;
  }
}
