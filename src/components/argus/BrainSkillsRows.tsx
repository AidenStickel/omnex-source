// Improve → Advanced → "What Argus taught himself" (JARVIS brain part 1, Task 7): the skills he wrote from plans
// that worked twice, each removable, and the wishes (requests he couldn't do yet) the 24/7 worker picks up. Never
// shown as commands to say. Lazy (loaded with the Improve page). Tests: tests/ui/brainSkills.test.mjs.
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { parseSkills, parseWishes, removeSkill, SKILLS_KEY, WISHES_KEY, type Skill, type Wish } from "../../lib/argus/brain/skills";

export function BrainSkillsRows() {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [wishes, setWishes] = useState<Wish[]>([]);
  useEffect(() => void api.settingsAll().then((r) => (setSkills(parseSkills(r[SKILLS_KEY])), setWishes(parseWishes(r[WISHES_KEY])))).catch(() => {}), []);
  const drop = (id: number) => {
    const next = removeSkill(skills, id);
    setSkills(next);
    void api.settingsSet(SKILLS_KEY, JSON.stringify(next)).catch(() => {});
  };
  const clear = () => {
    setWishes([]);
    void api.settingsSet(WISHES_KEY, "[]").catch(() => {});
  };
  return (
    <details className="card small">
      <summary>Advanced: what Argus taught himself</summary>
      <p className="muted small">Plans that worked twice run at once the next time. You never need to say these exactly.</p>
      {skills.length ? (
        <ul className="small">
          {skills.map((s) => (
            <li key={s.id}>
              “{s.pattern.replace(/\{\d+\}/g, "…")}” → {s.steps.map((x) => x.name.replace(/_/g, " ")).join(", then ")}{" "}
              <button className="link-btn" onClick={() => drop(s.id)}>Remove</button>
            </li>
          ))}
        </ul>
      ) : <p className="muted small">None yet.</p>}
      <h4>Wishes</h4>
      {wishes.length ? (
        <>
          <ul className="small">{wishes.slice(-12).reverse().map((w) => <li key={w.at}>“{w.said}”</li>)}</ul>
          <button className="btn btn-sm btn-ghost" onClick={clear}>Clear wishes</button>
        </>
      ) : <p className="muted small">Nothing he couldn't do yet.</p>}
    </details>
  );
}
