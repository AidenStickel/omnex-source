// Make or edit one of your own skills: a form with a SKILL.md template, "draft it from a description" and
// "save what we just did as a skill" (from a chat). The local AI only drafts; you save.
import { useEffect, useState } from "react";
import { errorText } from "../../lib/api";
import { ls } from "../../lib/localSkills";

export type Draft = { name: string; description: string; body: string; tags: string; editing: boolean };

export function SkillEditor(props: { start: Draft; model: { providerId: string; model: string } | null; conversationId?: string | null; onSaved: (name: string) => void; onCancel: () => void }) {
  const [d, setD] = useState<Draft>(props.start);
  const [idea, setIdea] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (props.conversationId && !props.start.body && props.model) void draft(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!props.start.body) void ls.template().then((t) => setD((x) => (x.body ? x : { ...x, body: t }))).catch(() => {});
  }, [props.start.body]);
  const draft = async (fromChat: boolean) => {
    if (!props.model) return setError("Pick a local model at the top of the page first.");
    setBusy(true);
    setError(null);
    try {
      const r = await ls.draft(idea, fromChat ? props.conversationId ?? null : null, props.model.providerId, props.model.model);
      setD((x) => ({ ...x, name: x.editing ? x.name : r.name, description: r.description, body: r.body }));
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(false);
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const tags = d.tags.split(",").map((t) => t.trim()).filter(Boolean);
      const r = await ls.save(d.name, d.description, d.body, tags, d.editing);
      props.onSaved(r.name);
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(false);
  };
  return (
    <section className="card lsk-editor">
      <div className="row"><strong className="grow">{d.editing ? `Edit ${d.name}` : "New skill"}</strong><button className="btn btn-sm btn-ghost" onClick={props.onCancel}>Close</button></div>
      {!d.editing && (
        <form className="row" onSubmit={(e) => { e.preventDefault(); void draft(false); }}>
          <input className="input grow" value={idea} onChange={(e) => setIdea(e.target.value)} placeholder="Make a skill that … (the local AI drafts it, you edit it)" aria-label="What the skill should do" />
          <button className="btn btn-sm" disabled={busy || !idea.trim()}>Draft it</button>
          {props.conversationId && <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void draft(true)} title="Turn what happened in this chat into a skill">Save what we just did</button>}
        </form>
      )}
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <div className="row">
        <input className="input" value={d.name} disabled={d.editing} onChange={(e) => setD({ ...d, name: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })} placeholder="name-with-dashes" aria-label="Skill name" />
        <input className="input grow" value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} placeholder="What it does and when to use it (the local AI sees this line)" aria-label="Description" />
      </div>
      <input className="input" value={d.tags} onChange={(e) => setD({ ...d, tags: e.target.value })} placeholder="Tags, comma separated (optional)" aria-label="Tags" />
      <textarea className="input" value={d.body} onChange={(e) => setD({ ...d, body: e.target.value })} aria-label="Instructions (SKILL.md body)" />
      <p className="muted small">Short numbered steps work best on small models. Skills stay in the language you write them in.</p>
      <div className="row"><span className="grow" /><button className="btn btn-primary" disabled={busy || !d.name || !d.description.trim() || !d.body.trim()} onClick={() => void save()}>{busy ? "Working…" : "Save skill"}</button></div>
    </section>
  );
}
