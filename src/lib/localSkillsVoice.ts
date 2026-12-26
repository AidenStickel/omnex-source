// Local AI skills with the companion: "Hey CRT Bot, use the make pdf skill on my notes" says what it will do,
// asks once, runs the skill on the local model in the background like a job (progress on CRT Bot: his working
// animation and the % in his bubble), then reads the result. Questions mid-run are spoken too.
import { askYes } from "./ask";
import { api } from "./api";
import { jobs } from "./companion/chat/jobs";
import { bubble, tell, voiceCtl } from "./companion/chat/say";
import { firstLocalModel } from "./providers";
import { ls, newRunId, onRunEvent, SKILL_RUN, type SkillRunDetail } from "./localSkills";
import { parseVoiceSkill, percent, SK } from "./localSkillsLogic";
import type { RunResult } from "./voice/registry";

const speak = (text: string) => void voiceCtl().then((v) => v.speak(text)).catch(() => {});

/** Shows a run on CRT Bot (working animation, % in his bubble) and in the job list until it ends. */
export function companionProgress(runId: string, title: string, spoken: boolean): void {
  const id = jobs.add({ title, kind: "ai", line: "Starting…" });
  tell("working", "1");
  let last = -1;
  let un: (() => void) | undefined;
  void onRunEvent((e) => {
    if (e.t === "progress") {
      const p = percent(e.done, e.total);
      if (p !== last) { last = p; bubble(`${title}: ${p}%`); jobs.update(id, { line: `${p}%` }); }
    } else if (e.t === "step" && e.kind !== "model") jobs.update(id, { line: e.text.slice(0, 120) });
    else if (e.t === "ask" && spoken) speak(e.text);
    else if (e.t === "speak") speak(e.text);
    else if (e.t === "end") {
      const r = e.result;
      const ok = r.status === "done";
      jobs.finish(id, ok ? "done" : "failed", "answer" in r ? r.answer.slice(0, 160) : "");
      tell("working", "0");
      if (spoken && "answer" in r) speak(ok ? r.answer.slice(0, 600) : `The skill stopped. ${r.error ?? ""}`);
      un?.();
    }
  }, runId).then((u) => (un = u));
}

/** The voice command: `arg` is "<skill words>|<task>". */
export async function runVoiceSkill(arg: string): Promise<RunResult> {
  const [said = "", task = ""] = arg.split("|");
  const s = await api.settingsAll().catch(() => ({}) as Record<string, string>);
  if (s[SK.on] === "0") return { say: "Skills for local models are turned off on the AI skills page." };
  const list = (await ls.list().catch(() => [])).filter((k) => k.enabled && !k.blocked);
  const hit = parseVoiceSkill(`use the ${said} skill ${task}`, list.map((k) => k.name));
  if (!hit) return { say: `I don't have a skill called ${said}. You can add skills on the AI skills page.` };
  const model = await firstLocalModel();
  if (!model) return { say: "Start a local model first, then ask me again." };
  const what = `I'll use the ${hit.name} skill${hit.task ? ` on ${hit.task}` : ""} with ${model.model}.`;
  speak(what);
  if (!(await askYes(`${what} Go ahead?`))) return { say: "Okay, I won't." };
  const runId = newRunId();
  void import("../components/localskills/asks"); // questions nobody's card shows get a dialog
  window.dispatchEvent(new CustomEvent<SkillRunDetail>(SKILL_RUN, { detail: { runId, skill: hit.name, canStop: true, conversationId: null, source: "voice" } }));
  if (s[SK.progress] !== "chat") companionProgress(runId, `Skill ${hit.name}`, true);
  void ls.run({ id: runId, skill: hit.name, task: hit.task || `Use the ${hit.name} skill.`, providerId: model.providerId, model: model.model, source: "voice", force: false }).then((r) => {
    if (r.status === "heavy") speak(`${r.reason} Open the skill in AI Chat to choose what to do.`);
    if (r.status === "missing") speak(`${hit.name} needs ${r.programs.join(" and ")}. You can install ${r.programs.length > 1 ? "them" : "it"} on the Installs page.`);
  }).catch((e) => speak(`The skill didn't start: ${e instanceof Error ? e.message : String(e)}`));
  return { say: `Running the ${hit.name} skill. I'll tell you when it's done.` };
}

