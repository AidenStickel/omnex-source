// Automation: a "run skill" step (the task's prompt starts with /skill-name, so a local model gets that skill's
// instructions for the step) and "schedule a skill" (a repeating Automation task whose results land in a chat).
import { useEffect, useState } from "react";
import { automation, errorText } from "../../lib/api";
import { ls, type LocalSkill } from "../../lib/localSkills";
import { sortAndFilter } from "../../lib/localSkillsLogic";

/** "Run a skill…" next to the Automation prompt. */
export default function SkillStep(props: { prompt: string; onPrompt: (p: string) => void }) {
  const [list, setList] = useState<LocalSkill[]>([]);
  useEffect(() => {
    void ls.list().then((l) => setList(sortAndFilter(l.filter((s) => s.enabled && !s.blocked)))).catch(() => {});
  }, []);
  if (!list.length) return null;
  return (
    <select className="input" value="" aria-label="Run a skill" title="Pick a local AI skill for this step (use a local model)" onChange={(e) => e.target.value && props.onPrompt(`/${e.target.value} ${props.prompt.replace(/^\/[a-z0-9-]+\s*/, "")}`)}>
      <option value="">Run a skill…</option>
      {list.map((s) => <option key={s.name} value={s.name}>{s.favorite ? "★ " : ""}{s.name}</option>)}
    </select>
  );
}

/** The schedule form on a skill's card: what to do, when, and how often. */
export function ScheduleSkill(props: { skill: string; model: { providerId: string; model: string } | null; onDone: (msg: string) => void }) {
  const [task, setTask] = useState("");
  const [at, setAt] = useState("09:00");
  const [rec, setRec] = useState("weekdays");
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (!props.model) return setError("Pick a local model at the top of the page first.");
    const [h, m] = at.split(":").map(Number);
    const first = new Date();
    first.setHours(h || 0, m || 0, 0, 0);
    if (first.getTime() <= Date.now()) first.setDate(first.getDate() + 1);
    try {
      await automation.create({
        idempotencyKey: `skill-${props.skill}-${Date.now()}`, projectId: "default", conversationId: null,
        title: `Skill ${props.skill}${task ? `: ${task.slice(0, 40)}` : ""}`, prompt: `/${props.skill} ${task || `Run the ${props.skill} skill.`}`,
        providerId: props.model.providerId, model: props.model.model, priority: 1, dryRun: false, maxAttempts: 2, maxContinuations: 1,
        verifyContains: null, verifyRegex: null, verifyFiles: null, runAt: first.getTime(), recurrence: rec || null,
      });
      props.onDone(`Scheduled ${props.skill} ${rec || "once"} at ${at}. Results land in a chat; see Automation.`);
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <div className="lsk-editor">
      <input className="input" value={task} onChange={(e) => setTask(e.target.value)} placeholder="What it should do each time (optional)" aria-label="Task" />
      <div className="row">
        <input className="input" type="time" value={at} onChange={(e) => setAt(e.target.value)} aria-label="Time" />
        <select className="input" value={rec} onChange={(e) => setRec(e.target.value)} aria-label="How often">
          <option value="">Once</option><option value="daily">Every day</option><option value="weekdays">Weekdays</option><option value="weekly">Every week</option><option value="hourly">Every hour</option>
        </select>
        <button className="btn btn-sm btn-primary" onClick={() => void save()}>Schedule</button>
      </div>
      {error && <span className="muted small">{error}</span>}
    </div>
  );
}
