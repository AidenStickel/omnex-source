// Companion Part 1c commands, run in the main window: status answers (short first, then "Want details?" unless the
// detail setting says full), the Neon status card next to the companion, job control (pause / resume, stop asks
// first, retry failed, start next), "switch to my other Claude account" (asks first, by nickname) and the card's
// buttons. Reuses Omnex's own commands: automation, code sessions, Improve, account switching. Loaded when used.
import { invoke } from "@tauri-apps/api/core";
import type { RunCtx, RunResult } from "../voice/registry";
import { switchAiAccount } from "../accountSwitch";
import { bubble, loadCompanion, refreshFollow, tell, voiceCtl } from "./cmdKit";
import { live } from "./live";
import type { CompanionSettings } from "./settings";
import { dayStart, gather, type Part } from "./statusData";
import { bestAiLine, bestTime, brand, cardData, codeLine, doingLine, finishedLine, forecastLine, homeLine, moneyLine, recapLine, resetsLine, runningLine, savedLine, scrub, stopPlan, switchPlan, usageFull, usageShort, type CardData, type Snap } from "./statusFmt";

const ASK_MS = 20000;
let pausedImprove = false;
/** When the companion itself switched an account (so the watcher doesn't announce it twice). */
export let selfSwitchAt = 0;

const answer = (say: string, ...tells: [string, string?][]): RunResult => {
  for (const [op, arg] of tells) tell(op, arg ?? "");
  return { say: scrub(say) };
};
/** A question waits for its answer (listening without the wake word); unanswered, it lapses and listening goes back to normal. */
export async function waitFor(kind: "details" | "confirm" | "limit98", op: string, arg: string, ms = ASK_MS) {
  const a = { kind, op, arg, until: Date.now() + ms };
  live.ask = a;
  await refreshFollow().catch(() => {});
  window.setTimeout(() => {
    if (live.ask !== a) return;
    live.ask = null;
    void refreshFollow().catch(() => {});
  }, ms + 500);
}

/** Shows (or refreshes) the card next to the companion; an alert with buttons sits on top. */
export function showCard(s: Snap, keep = false, alert?: CardData["alert"]) {
  tell("card", JSON.stringify({ d: { ...cardData(s), alert }, keep }));
}

const PARTS: Record<string, Part[]> = {
  usage: ["plans"], doing: ["jobs"], resets: ["plans"], code: ["jobs"], home: ["home"], running: ["jobs"], spent: ["money"],
  finished: ["jobs"], best: ["router"], saved: ["money"], bigjob: ["plans"], recap: ["plans", "jobs", "money"], card: ["plans", "jobs", "money"],
};
const CARD = new Set(["usage", "resets", "running", "code", "doing", "spent", "bigjob", "card"]);

/** The short and the full answer for a topic. */
export function lines(topic: string, sub: string, s: Snap, set: Pick<CompanionSettings, "summaries">): { short: string; full: string; mood: string } {
  const start = dayStart(s.at);
  switch (topic) {
    case "usage": return { short: usageShort(s), full: usageFull(s), mood: "happy" };
    case "doing": return { short: doingLine(s, sub || "claude"), full: `${doingLine(s, sub || "claude")} ${runningLine(s)}`, mood: "happy" };
    case "resets": {
      const f = forecastLine(s);
      return { short: resetsLine(s), full: `${resetsLine(s)}${f ? ` ${f}.` : ""} ${bestTime(s)}`, mood: "happy" };
    }
    case "code": return { short: codeLine(s), full: `${codeLine(s)} ${finishedLine(s, "detailed", start)}`, mood: "happy" };
    case "home": return { short: homeLine(s.home), full: homeLine(s.home, true), mood: s.home?.up ? "happy" : "sorry" };
    case "running": return { short: runningLine(s), full: `${runningLine(s)} ${finishedLine(s, "short", start)}`, mood: "happy" };
    case "spent": return { short: moneyLine(s.money), full: `${moneyLine(s.money)} ${savedLine(s.money)}`, mood: "happy" };
    case "finished": {
      const t = finishedLine(s, set.summaries, start);
      return { short: t, full: t, mood: "happy" };
    }
    case "best": return { short: bestAiLine(s.router), full: bestAiLine(s.router), mood: "surprised" };
    case "saved": return { short: savedLine(s.money), full: savedLine(s.money), mood: "excited" };
    case "bigjob": {
      const f = forecastLine(s);
      return { short: bestTime(s), full: `${bestTime(s)}${f ? ` ${f}.` : ""}`, mood: "happy" };
    }
    case "recap": return { short: recapLine(s, start), full: recapLine(s, start), mood: "happy" };
    default: {
      const t = `${usageShort(s)} ${runningLine(s)}`;
      return { short: t, full: t, mood: "happy" };
    }
  }
}

export async function run1c(op: string, arg: string, _ctx?: RunCtx): Promise<RunResult> {
  const set = await loadCompanion();
  switch (op) {
    case "status": return status(arg, set);
    case "jobs": return jobs(arg);
    case "switchacct": return switchAsk(arg);
    case "statusask": {
      const a = live.ask;
      live.ask = null;
      await refreshFollow().catch(() => {});
      if (!a) return answer("");
      if (arg !== "yes") return answer(a.kind === "details" || /^(mem|lesson)/.test(a.op) ? "Okay." : "Okay, I left it as it is.", ["play", "happy"]);
      return onYes(a.op, a.arg, set);
    }
    case "limitpick": {
      const a = live.ask;
      live.ask = null;
      await refreshFollow().catch(() => {});
      if (arg === "switch") return switchAsk(a?.arg ?? "claude-cli");
      if (arg === "pause") return jobs("pause");
      return answer("Okay, I'll keep going. I'll tell you if it runs out.", ["play", "happy"]);
    }
    default: return answer("");
  }
}

async function status(arg: string, set: CompanionSettings): Promise<RunResult> {
  const [topic, sub = "", mode = ""] = arg.split("|");
  const s = await gather(CARD.has(topic) ? [...new Set([...(PARTS[topic] ?? []), "plans", "jobs", "money"] as Part[])] : PARTS[topic] ?? ["plans"]);
  if (CARD.has(topic)) showCard(s);
  const l = lines(topic, sub, s, set);
  const full = mode === "full" || set.statusDetail === "full";
  if (full || l.full === l.short) return answer(full ? l.full : l.short, ["play", l.mood]);
  await waitFor("details", "status", `${topic}|${sub}|full`);
  return answer(`${l.short} Want details?`, ["play", l.mood]);
}

async function onYes(op: string, arg: string, set: CompanionSettings): Promise<RunResult> {
  switch (op) {
    case "status": return status(arg, set);
    // Memory of you and lessons ask yes / no too: forget everything, your usual music, a due review quiz.
    case "memwipe": return (await import("./memory/memOps")).memVoice("memwipeyes", "");
    case "memmusic": return { ...(await (await import("./memory/memOps")).memVoice("memmusic", arg)), quiet: true };
    case "lessonreview": return (await import("./lessons/lessonOps")).lessonVoice("lessonreview", arg);
    case "memstretch": return (await import("./lessons/lessonOps")).lessonVoice("lessonshow", "stretch");
    case "doswitch": return doSwitch(arg);
    case "dostop": return doStop(arg);
    case "handoff":
      await invoke("app_show_main", { page: "usage" }).catch(() => {});
      return answer("Opened Usage & Stats. Write HANDOFF_NOW.md (and its PDF) with exactly where you are, commit, then switch to the other account and have it read HANDOFF_NOW first.", ["play", "happy"]);
    default: return answer("");
  }
}

/** The daily recap ("good night" with the recap on "night"; "I'm back" with check-ins on "when I come back"). */
export async function recapNow(kind: "recap" | "back" = "recap"): Promise<string> {
  const s = await gather(kind === "recap" ? ["plans", "jobs", "money"] : ["plans", "jobs"]);
  return kind === "recap" ? recapLine(s, dayStart(s.at)) : `${usageShort(s)} ${runningLine(s)}`;
}

// ---------- jobs ----------

const act = (id: string, action: string) => invoke("task_action", { id, action }).catch(() => null);

export async function jobs(what: string): Promise<RunResult> {
  const s = await gather(["jobs"]);
  const tasks = s.jobs.filter((j) => j.kind === "task");
  switch (what) {
    case "pause": {
      await invoke("automation_set", { enabled: false, dryRun: null }).catch(() => {});
      const imp = s.jobs.find((j) => j.kind === "improve");
      if (imp) {
        await invoke("improve_stop").catch(() => {});
        pausedImprove = true;
      }
      const code = s.jobs.some((j) => j.kind === "code" && j.state === "run");
      return answer(`Paused: the queue won't start anything new${imp ? " and Improve stopped" : ""}.${code ? " Code sessions keep going; say “stop the job” to stop one." : ""}`, ["play", "happy"]);
    }
    case "resume": {
      await invoke("automation_set", { enabled: true, dryRun: null }).catch(() => {});
      for (const t of tasks.filter((j) => j.state === "paused")) await act(t.id, "resume");
      if (pausedImprove) await invoke("improve_resume").catch(() => {});
      pausedImprove = false;
      return answer("Resumed. The queue is running again.", ["play", "excited"]);
    }
    case "retry": {
      const failed = tasks.filter((j) => j.state === "fail").slice(0, 5);
      if (!failed.length) return answer(s.jobs.some((j) => j.state === "fail") ? "The failed one is a code session: open it on the Code page to carry on." : "Nothing has failed. Nice!", ["play", "happy"]);
      for (const t of failed) await act(t.id, "retry");
      return answer(failed.length === 1 ? `Retrying “${failed[0].title.slice(0, 50)}”.` : `Retrying ${failed.length} failed tasks.`, ["play", "happy"]);
    }
    case "next": {
      if (!s.automationOn) {
        await invoke("automation_set", { enabled: true, dryRun: null }).catch(() => {});
        return answer("Starting the queue.", ["play", "excited"]);
      }
      const paused = tasks.find((j) => j.state === "paused");
      if (paused) {
        await act(paused.id, "resume");
        return answer(`Started “${paused.title.slice(0, 50)}”.`, ["play", "excited"]);
      }
      const q = tasks.find((j) => j.state === "queued");
      return answer(q ? `“${q.title.slice(0, 50)}” is next. It starts as soon as a slot is free.` : "The queue is empty.", ["play", "happy"]);
    }
    case "stop": {
      const plan = stopPlan(s.jobs);
      if (!plan) return answer("Nothing is running that I can stop.", ["play", "surprised"]);
      await waitFor("confirm", "dostop", plan.ref);
      return answer(plan.question, ["play", "worried"]);
    }
    default: return answer("");
  }
}

async function doStop(ref: string): Promise<RunResult> {
  const [kind, id] = [ref.slice(0, ref.indexOf(":")), ref.slice(ref.indexOf(":") + 1)];
  if (kind === "code") await invoke("code_call", { action: { type: "stop", id } }).catch(() => {});
  else if (kind === "task") await act(id, "cancel");
  else if (kind === "improve") await invoke("improve_stop").catch(() => {});
  return answer("Stopped.", ["play", "sorry"]);
}

// ---------- accounts ----------

/** "Switch to my other Claude account": picks the signed-in account with the most room and asks first. */
export async function switchAsk(provider: string): Promise<RunResult> {
  const plan = switchPlan((await gather(["plans"])).accounts, provider);
  if ("none" in plan) return answer(plan.none, ["play", "sorry"]);
  await waitFor("confirm", "doswitch", plan.arg);
  return answer(plan.question, ["play", "surprised"]);
}

async function doSwitch(arg: string): Promise<RunResult> {
  const [provider, id, name] = arg.split("|");
  selfSwitchAt = Date.now();
  try {
    await switchAiAccount(provider, id || null, name?.split(" · ")[1]);
  } catch {
    return answer("That switch didn't work. Try it on the Accounts page.", ["play", "sorry"]);
  }
  const s = await gather(["plans", "jobs", "money"]);
  showCard(s);
  return answer(`Done. ${brand(provider)} now uses ${name?.split(" · ")[1] ?? "the other account"}.`, ["cheer"]);
}

// ---------- the card's buttons (companion window → here) ----------

export async function cardAction(a: string): Promise<void> {
  const [what, x = "", y = "", z = ""] = a.split("|");
  if (what === "refresh") return showCard(await gather(["plans", "jobs", "money"]), true);
  if (what === "usage") return void invoke("app_show_main", { page: "usage" }).catch(() => {});
  if (what === "open") return openJob(x);
  // The card asked "Switch to …?" and the Yes button was clicked: that is the go-ahead.
  if (what === "switch") return say((await doSwitch(`${x}|${y}|${z}`)).say);
  if (what === "pause" || what === "resume" || what === "retry") return say((await jobs(what)).say);
  if (what === "alert") return alertAction(x, y);
}

/** The card's alert buttons (Retry, Open it, Switch / Pause / Keep going, Open Usage). */
async function alertAction(op: string, arg: string): Promise<void> {
  if (op === "retry") {
    await act(arg.slice(arg.indexOf(":") + 1), "retry");
    return void bubble("Retrying it.");
  }
  if (op === "open") return openJob(arg);
  if (op === "usage") return void invoke("app_show_main", { page: "usage" }).catch(() => {});
  if (op === "limitpick") return say((await run1c("limitpick", arg)).say);
}

/** Opens a job where it lives: a code session, the Inbox (outside sessions), Automation, Improve, Build itself. */
export async function openJob(ref: string) {
  const kind = ref.slice(0, ref.indexOf(":"));
  const id = ref.slice(ref.indexOf(":") + 1);
  const page = kind === "code" ? null : kind === "agent" ? "inbox" : kind === "task" ? "automation" : kind === "improve" ? "improve" : kind === "build" ? "selfbuild" : "usage";
  await invoke("app_show_main", { page }).catch(() => {});
  // Same as code.ts openCodeSession (not imported, so this chunk stays small).
  if (kind === "code") {
    window.dispatchEvent(new CustomEvent("omnex:navigate", { detail: "code" }));
    window.setTimeout(() => window.dispatchEvent(new CustomEvent("omnex:open-code-session", { detail: id })), 80);
  }
}

/** Says a line (bubble + voice). */
export async function say(text: string, speak = true) {
  const t = scrub(text);
  bubble(t);
  if (speak) await (await voiceCtl()).speak(t).catch(() => {});
}
