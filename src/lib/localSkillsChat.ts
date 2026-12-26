// Local AI skills in AI Chat (local models only). Before a message goes out: `/skill-name`, a clear match
// (auto + ask: "Using skill: X" with Stop; fully automatic: a note) or a chain ("X then Y") runs the skill
// runner instead of a plain answer. After an answer: `USE SKILL: name` (the model picked one from the
// names-and-descriptions list in its system prompt) runs it. Results land in the chat as messages.
import { api, notifyConversationsChanged } from "./api";
import { askYes } from "./ask";
import { isLocal, ls, newRunId, SKILL_CHOICE, SKILL_RUN, type LocalSkill, type SkillChoiceDetail, type SkillRunDetail } from "./localSkills";
import { afterPick, bestMatch, chatSkills, decide, offerAllowed, parseVoiceSkill, picked, SK, splitChain, suggestKnown, type Trigger } from "./localSkillsLogic";

export type ChatCtx = {
  text: string;
  providerId: string;
  model: string;
  conversationId: string | null;
  /** Makes the chat when it doesn't exist yet and selects it; returns its id. */
  ensureConversation: () => Promise<string>;
  reload: (conversationId: string) => Promise<void>;
  setNotice: (s: string | null) => void;
  setInput: (s: string) => void;
  source?: string;
};

let cache: { at: number; list: LocalSkill[] } | null = null;
export async function skillsCached(fresh = false): Promise<LocalSkill[]> {
  if (!fresh && cache && Date.now() - cache.at < 30_000) return cache.list;
  const list = await ls.list().catch(() => [] as LocalSkill[]);
  cache = { at: Date.now(), list };
  return list;
}

const fire = <T,>(name: string, detail: T) => window.dispatchEvent(new CustomEvent(name, { detail }));

/** Runs before a message is sent. True = a skill took the message (don't send it as a plain chat). */
export async function intercept(x: ChatCtx): Promise<boolean> {
  if (!isLocal(x.providerId) || !x.text.trim()) return false;
  const s = await api.settingsAll().catch(() => ({}) as Record<string, string>);
  if (s[SK.on] === "0") return false;
  const mode = (s[SK.trigger] || "auto") as Trigger;
  const usable = chatSkills(await skillsCached(), x.conversationId ? s[SK.chat(x.conversationId)] : undefined);
  if (!usable.length) return false;
  const chain = x.text.trim().startsWith("/") || mode === "ask" ? null : splitChain(x.text, usable);
  if (chain && (await askYes(`Plan: ${chain.join(" → ")}. Run these skills one after another on your local model?`))) {
    await runInChat(x, chain[0], x.text.trim(), { canStop: true, chain: chain.slice(1) });
    return true;
  }
  // "use the make pdf skill on my notes" (typed, or said to the companion): say what happens, ask once.
  const said = parseVoiceSkill(x.text, usable.map((k) => k.name));
  if (said) {
    if (!(await askYes(`I'll use the ${said.name} skill${said.task ? ` on “${said.task}”` : ""} with ${x.model}. Go ahead?`))) return false;
    await runInChat(x, said.name, said.task || x.text, { canStop: true });
    return true;
  }
  const d = decide(mode, x.text, usable);
  if (d.kind === "none") {
    if (s[SK.offers] !== "0") offer(x, usable);
    return false;
  }
  await runInChat(x, d.skill, d.task, { canStop: d.canStop });
  return true;
}

/** Waits until a streamed answer is finished (at most 5 minutes) and returns its text. */
async function finished(conversationId: string, messageId: string): Promise<string> {
  for (let i = 0; i < 430; i++) {
    const m = (await api.messages(conversationId).catch(() => [])).find((x) => x.id === messageId);
    if (!m) return "";
    if (m.status !== "streaming") return m.content;
    await new Promise((r) => setTimeout(r, 700));
  }
  return "";
}

const OFFERS_KEY = "omnex.localSkills.offers";
/** Gentle offers (a few a day): a liked skill (a favorite) that roughly fits, or a known store skill you don't have. */
function offer(x: ChatCtx, usable: LocalSkill[]) {
  const shown = JSON.parse(localStorage.getItem(OFFERS_KEY) ?? "[]") as { at: number; skill: string; declined?: boolean }[];
  const liked = bestMatch(x.text, usable.filter((k) => k.favorite), 2);
  const known = liked ? null : suggestKnown(x.text, usable.map((k) => k.name));
  const name = liked?.name ?? known?.name;
  if (!name || !offerAllowed(shown, name, Date.now())) return;
  localStorage.setItem(OFFERS_KEY, JSON.stringify([...shown.slice(-20), { at: Date.now(), skill: name }]));
  if (liked) fire<SkillChoiceDetail>(SKILL_CHOICE, { kind: "offer", skill: liked.name, conversationId: x.conversationId, retry: () => void runInChat(x, liked.name, x.text, { canStop: true, answerOnly: true }) });
  else if (known) fire<SkillChoiceDetail>(SKILL_CHOICE, { kind: "suggest", name: known.name, url: known.url, conversationId: x.conversationId });
  void import("./companion/chat/say").then((m) => m.bubble(liked ? `Tip: your ${liked.name} skill could do that.` : `There's a skill for that: ${known!.name}.`));
}

/** Runs after an answer: the model replied `USE SKILL: name`. */
export async function afterAnswer(x: ChatCtx, messageId: string): Promise<void> {
  if (!isLocal(x.providerId) || !x.conversationId) return;
  const s0 = await api.settingsAll().catch(() => ({}) as Record<string, string>);
  if (s0[SK.on] === "0" || s0[SK.trigger] === "ask") return;
  const name = picked(await finished(x.conversationId, messageId));
  if (!name) return;
  const s = await api.settingsAll().catch(() => ({}) as Record<string, string>);
  const mode = (s[SK.trigger] || "auto") as Trigger;
  const usable = chatSkills(await skillsCached(), s[SK.chat(x.conversationId)]);
  const p = afterPick(mode, name, usable.map((k) => k.name));
  if (p.run) await runInChat(x, name, x.text, { canStop: p.canStop, answerOnly: true });
}

type RunOpts = { canStop: boolean; chain?: string[]; answerOnly?: boolean; force?: boolean; model?: { providerId: string; model: string } };

/** Runs a skill for a chat and puts the result in it; heavy skills and missing programs ask first. */
export async function runInChat(x: ChatCtx, skill: string, task: string, o: RunOpts): Promise<void> {
  const cid = x.conversationId ?? (await x.ensureConversation());
  const runId = newRunId();
  const providerId = o.model?.providerId ?? x.providerId;
  const model = o.model?.model ?? x.model;
  x.setInput("");
  fire<SkillRunDetail>(SKILL_RUN, { runId, skill, canStop: o.canStop, conversationId: cid, source: x.source ?? "chat", plan: [skill, ...(o.chain ?? [])] });
  x.setNotice(`Using skill: ${skill}`);
  try {
    const r = await ls.run({ id: runId, skill, task, providerId, model, source: x.source ?? "chat", conversationId: cid, answerOnly: o.answerOnly, chain: o.chain, force: o.force });
    const again = { ...x, conversationId: cid };
    if (r.status === "heavy") {
      const s = await api.settingsAll().catch(() => ({}) as Record<string, string>);
      fire<SkillChoiceDetail>(SKILL_CHOICE, { kind: "heavy", skill, reason: r.reason, conversationId: cid, handOff: s[SK.cloud] === "1" ? task : "", retry: (force, m) => void runInChat(again, skill, task, { ...o, force, model: m }) });
      x.setNotice(null);
      return;
    }
    if (r.status === "missing") {
      fire<SkillChoiceDetail>(SKILL_CHOICE, { kind: "missing", skill, programs: r.programs, conversationId: cid, retry: (force) => void runInChat(again, skill, task, { ...o, force }) });
      x.setNotice(null);
      return;
    }
    x.setNotice(r.status === "done" ? `Skill ${skill} finished in ${(r.ms / 1000).toFixed(1)} s.` : `Skill ${skill} stopped: ${r.error ?? "unknown error"}`);
  } catch (e) {
    x.setNotice(`Skill ${skill}: ${e instanceof Error ? e.message : String(e)}`);
  }
  cache = null;
  await x.reload(cid);
  void notifyConversationsChanged();
}
