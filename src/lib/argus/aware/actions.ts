// Argus awareness: what the owner asks or says yes to (loaded on first use). The day log questions (answered from
// Rust's sums, plain code), "what's wrong?" / "take a look" after a screen line (the local vision model looks only
// now, or Mind's PC diagnosis for a crash), show and act ("What's this?" with something held up; the action runs
// only on a yes or the card's button), and pausing or deleting the day log.
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { api } from "../../api";
import { TELL_EVENT } from "../../companion/events";
import type { RunCtx, RunResult } from "../../voice/registry";
import { showPanel } from "../talk/panels";
import { talk } from "../talk/state";
import { speakText } from "../talk/talkAnswer";
import { dayAnswer, dayKey, lastAnswer, parseDayAsk, rangeAnswer, type Last, type Summary } from "./dayLog";
import { addr } from "./rules";
import { lookQuestion } from "./screen";
import { AWARE_DEFAULTS, DAYLOG_KEY, decodeAware, daylogOn } from "./settings";
import { addToReading, parseShowAct, READING_TITLE, searchUrl, SHOW_ACT_PROMPT, suggest, type ActDo, type GameRef } from "./showAct";
import { awareLive, lookWaiting, offerWaiting } from "./state";

const to = () => addr(talk.s.address, talk.s.callName || talk.userName);
const answersOn = () => talk.argus && talk.s.panels && talk.s.cardsAnswers;
const card = (title: string, sub: string, body: string, buttons?: { label: string; action: string }[]) =>
  answersOn() && showPanel({ id: "answer", kind: "answer", title, sub, body, lines: [], ttlMs: buttons ? 60_000 : 20_000, ...(buttons ? { buttons } : {}) });

// ---------------------------------------------------------------- the day log

export async function dayQuestion(text: string): Promise<string> {
  const now = Date.now();
  const ask = parseDayAsk(text, now);
  if (!ask) return "Ask me something like “what did I work on Tuesday?” or “when did I last play Valorant?”.";
  const raw = await api.settingsAll().catch(() => ({}) as Record<string, string>);
  const paused = !daylogOn(raw) ? " Your day log is paused right now." : "";
  let say: string;
  if (ask.kind === "last") {
    const l = await invoke<Last | null>("argus_daylog_last", { query: ask.what, kind: ask.as ?? null });
    say = lastAnswer(l, ask.what, now, to());
  } else {
    const sum = await invoke<Summary>("argus_daylog_summary", { from: ask.from, to: ask.to });
    if (ask.kind === "day") {
      const turns = await import("../mind/api").then((m) => m.mindApi.memDays()).then((ds) => ds.find((d) => d.day === ask.from)?.count ?? 0).catch(() => 0);
      say = dayAnswer(sum, ask.label, Math.ceil(turns / 2), to());
    } else say = rangeAnswer(sum, ask, to());
  }
  card("Day log", text, say + paused);
  return say + paused;
}

export async function setDayLog(on: boolean): Promise<string> {
  await api.settingsSet(DAYLOG_KEY, on ? "1" : "0");
  return on ? "Your day log is on again. It stays on this PC." : "Day log paused. Nothing is logged until you say “resume my day log”.";
}

export async function forgetToday(): Promise<string> {
  const n = await invoke<number>("argus_daylog_delete_day", { day: dayKey(Date.now()) }).catch(() => 0);
  return n ? "Today is gone from your day log." : "There was nothing logged today.";
}

export async function forgetAll(confirmed: boolean): Promise<string> {
  if (!confirmed) return "Say yes to delete your whole day log.";
  await invoke("argus_daylog_clear");
  return "Your whole day log is deleted.";
}

// ---------------------------------------------------------------- "what's wrong?"

/** The local vision model looks at the screen now (or Mind diagnoses a crash from Windows' logs). */
export async function lookNow(): Promise<string> {
  const sig = lookWaiting() ? awareLive.signal : null;
  if (!sig) return "I haven't noticed anything wrong in the last few minutes.";
  awareLive.signal = null;
  let say: string;
  if (sig.source === "crash") {
    const r = await (await import("../mind/buildOps")).diagnose(`${sig.what} ${sig.kind === "hang" ? "stopped responding" : "crashed"}`).catch((e) => ({ say: String(e?.message ?? e) }));
    say = r.say;
  } else {
    const r = await invoke<{ answer: string }>("companion_screen_look", { question: lookQuestion(sig) }).catch((e) => ({ answer: String(e?.message ?? e) }));
    say = r.answer.trim() || "I couldn't make it out. Bring the error to the front and ask again.";
  }
  card("What went wrong", sig.line, say);
  return say;
}

// ---------------------------------------------------------------- show and act

let cfg = { at: 0, showAct: AWARE_DEFAULTS.showAct };
/** Show and act is on (and Argus is out). */
export async function showActOn(): Promise<boolean> {
  if (Date.now() - cfg.at > 15_000) cfg = { at: Date.now(), showAct: decodeAware(await api.settingsAll().catch(() => ({}))).showAct };
  return talk.argus && cfg.showAct;
}

/** "What's this?" with something held up: the answer, and one action offered on a card. */
export async function showAndAct(): Promise<string> {
  const ask = await import("../../camera/showAsk");
  const r = await ask.askCamera("custom", { custom: SHOW_ACT_PROMPT });
  if (r.error) return r.error;
  const parsed = parseShowAct(r.answer);
  const games = parsed.kind === "game" ? await invoke<GameRef[]>("argus_games_list", { refresh: false }).catch(() => []) : [];
  const sug = suggest(parsed, games, to());
  awareLive.offer = sug.act ? sug : null;
  awareLive.offerAt = Date.now();
  card(sug.name || "What's this?", parsed.text.slice(0, 90), sug.say, sug.act && sug.label ? [{ label: sug.label, action: "act:do" }, { label: "No thanks", action: "dismiss" }] : undefined);
  return sug.say;
}

async function readingAdd(title: string): Promise<string> {
  const notes = await invoke<{ id: string; title: string; body: string }[]>("notes_list").catch(() => []);
  const note = notes.find((n) => n.title.trim().toLowerCase() === READING_TITLE.toLowerCase());
  const r = addToReading(note?.body ?? "", title, dayKey(Date.now()));
  if (!r.added) return `${title} is already on your reading list.`;
  await invoke("note_save", { note: { id: note?.id ?? null, title: READING_TITLE, body: r.body, items: [], pinned: false } });
  return `Added ${title} to your reading list in Notes.`;
}

/** Runs the waiting suggestion (the owner said yes or pressed the button). `kind` must match when given. */
export async function doOffer(kind?: ActDo): Promise<string> {
  const o = offerWaiting() ? awareLive.offer : null;
  if (!o?.act || (kind && o.act !== kind)) return "There's nothing waiting for that.";
  awareLive.offer = null;
  if (o.act === "game") {
    const g = await invoke<{ name: string }>("argus_games_launch", { id: o.gameId ?? "" }).catch((e) => ({ name: "", err: String(e?.message ?? e) }));
    return "err" in g ? String(g.err) : `Starting ${g.name}.`;
  }
  if (o.act === "search") {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(searchUrl(o.query ?? o.name));
    return `Searching for ${o.name}.`;
  }
  return readingAdd(o.name);
}

/** A card button (cardsRt.ts HUD_ACTION_EVENT "act:<id>"): the answer is shown and said. */
export async function runAct(id: string): Promise<void> {
  const say = id === "look" ? await lookNow() : id === "do" ? await doOffer() : "";
  if (!say) return;
  void emit(TELL_EVENT, { op: "say", arg: say }).catch(() => {});
  void speakText(say).catch(() => {});
}

// ---------------------------------------------------------------- voice

export async function awareVoiceOp(op: string, arg: string, ctx: RunCtx): Promise<RunResult> {
  switch (op) {
    case "day": return { say: await dayQuestion(arg) };
    case "look": return { say: await lookNow() };
    case "do": return { say: await doOffer((arg || undefined) as ActDo | undefined) };
    case "logoff": return { say: await setDayLog(false) };
    case "logon": return { say: await setDayLog(true) };
    case "logtoday": return { say: await forgetToday() };
    case "logclear": return { say: await forgetAll(ctx.confirmed) };
    default: return { say: `Argus doesn't know how to ${op} yet.` };
  }
}
