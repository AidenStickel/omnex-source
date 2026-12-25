// Omnex making voice commands by itself (lib/voice/autoCommands.ts has the rules). Loaded only when it runs:
// in the background when the PC is idle (never in Game mode), once a day, or when asked, as the owner picked.
// New apps and projects come from the scan without the AI (free, a few seconds); repeated and failed requests
// and repeated chat requests come from this computer's own records. Nothing leaves the computer unless the
// owner picked "home AI + cloud".
import { invoke } from "@tauri-apps/api/core";
import { api } from "../../lib/api";
import { announcement, AUTO_KEY, chatIdeas, failedRequests, fixBroken, parseAutoPrefs, repeatIdeas, tidy, type AutoPrefs, type Heard, type Idea } from "../../lib/voice/autoCommands";
import { describeStep } from "../../lib/voice/commands";
import { buildCustomSystem, buildCustomUser, parseCustomPlan } from "../../lib/voice/custom";
import { targetsOf } from "../../lib/voice/customStore";
import { VOICE_PREFS_CHANGED } from "../../lib/voice/engines";
import { askHome, nameCommand } from "../../lib/voice/homeAi";
import { applyReview, buildReview, diffScan, type LearnedCommand } from "../../lib/voice/learned";
import { loadLearned, saveLearned, scanNow } from "../../lib/voice/learnedDb";
import { NEWS_KEY } from "../../lib/voice/triggers";
import { parseMacros } from "../../lib/voice/smart";

export const LAST_KEY = "device.voice.autoLast";
/** At most this many failed requests go to the home AI per run (each takes a few seconds on the CPU). */
const MAX_BUILDS = 5;

export async function autoPrefs(): Promise<{ prefs: AutoPrefs; last: number }> {
  const raw = await api.settingsAll().catch(() => ({}) as Record<string, string>);
  return { prefs: parseAutoPrefs(raw[AUTO_KEY]), last: Number(raw[LAST_KEY]) || 0 };
}

export interface AutoResult { made: LearnedCommand[]; added: number; fixed: number; off: number; skipped?: string }

/** One run. `only` limits it to some sources (an install: just the scan; "update voice commands": not the scan). */
export async function runAuto(why: "idle" | "daily" | "asked" | "install", only?: Partial<AutoPrefs["sources"]>): Promise<AutoResult> {
  const { prefs } = await autoPrefs();
  const src = { ...prefs.sources, ...(only ?? {}) };
  if (why !== "asked") {
    const mode = await invoke<{ mode?: string }>("gpu_mode_get").catch(() => null);
    if (mode?.mode === "game") return { made: [], added: 0, fixed: 0, off: 0, skipped: "Game mode is on." };
  }
  const cloud = prefs.brain === "cloud";
  const raw = await api.settingsAll().catch(() => ({}) as Record<string, string>);
  const macros = parseMacros(raw["device.voice.macros"]);
  let store = await loadLearned();
  const before = store.commands.length;
  let fixed = 0;
  let off = 0;

  // New apps and projects: plain "open" commands, on at once (they only open what was just found).
  if (src.installs) {
    const report = await scanNow(Object.keys(store.targets), false, false);
    const diff = diffScan(store, report.targets);
    const moved = new Map(diff.renamed.map((r) => [r.from.id, r.to.id]));
    const items = buildReview(report, store, macros).filter((i) => !i.conflict).map((i) => ({ ...i, on: true }));
    store = applyReview(store, report, items, { removeGone: false });
    const added = new Set(items.map((i) => i.phrase));
    store = { ...store, commands: store.commands.map((c) => (added.has(c.phrase) ? { ...c, note: "Added by itself: new on this PC." } : c)) };
    const r = fixBroken(store, new Set([...diff.removed, ...diff.renamed.map((x) => x.from)].map((t) => t.id)), moved);
    ({ store, fixed, off } = r);
  }

  const ideas: Idea[] = [];
  const history = src.repeats || src.failures ? await invoke<Heard[]>("voice_history_recent", { days: 14 }).catch(() => []) : [];
  if (src.repeats) ideas.push(...repeatIdeas(history));
  if (src.chats) ideas.push(...chatIdeas(await invoke<string[]>("voice_chat_prompts", { days: 30, cloud }).catch(() => [])));
  // Better names from the home AI when it's running; the plain name otherwise.
  for (const idea of ideas) {
    if (!idea.needsName) continue;
    const named = await nameCommand(idea.steps.map(describeStep).join(", then "), cloud).catch(() => null);
    if (named) idea.phrase = named;
  }
  // Requests it couldn't do: the home AI builds them from the voice actions, and the request itself is the phrase.
  if (src.failures) {
    for (const f of failedRequests(history).slice(0, MAX_BUILDS)) {
      const answer = await askHome(buildCustomSystem(), buildCustomUser(f.said, f.said), cloud).catch(() => null);
      const plan = answer ? parseCustomPlan(answer, f.said) : null;
      if (plan?.ok) ideas.push({ phrase: f.said, steps: plan.steps, note: `You asked for this ${f.n} times and it didn't work before.`, needsName: false });
    }
  }

  // Tidy, then a dry run: every app or folder a command opens must be there.
  let made = tidy(store, ideas, macros);
  const ids = [...new Set(made.flatMap((c) => targetsOf(c.steps)))];
  const gone = new Set(ids.length ? await invoke<string[]>("voice_targets_check", { ids }).catch(() => ids) : []);
  made = made.filter((c) => !targetsOf(c.steps).some((t) => gone.has(t)));
  store = { ...store, commands: [...store.commands, ...made] };
  const added = store.commands.length - before;
  if (added || fixed || off) {
    await saveLearned(store);
    window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
  }
  await api.settingsSet(LAST_KEY, String(Date.now())).catch(() => {});
  const news = announcement(made) || (added ? `I added ${added} new command${added === 1 ? "" : "s"} for new apps and projects.` : "");
  if (news) {
    await api.settingsSet(NEWS_KEY, news).catch(() => {});
    await invoke("notification_add", { kind: "info", title: "New voice commands", body: news }).catch(() => {});
  }
  return { made, added, fixed, off };
}
