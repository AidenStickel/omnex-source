// AI Memory Editor (67) with Memory Permissions (69). Used for a project's
// memory (projectId) or for global cross-AI memory (projectId = null).

import { useCallback, useEffect, useState } from "react";
import { errorText, workspaces, type Memory, type MemoryAccess, type MemoryKind } from "../lib/api";

const KINDS: MemoryKind[] = ["decision", "requirement", "progress", "note", "fact"];
const ACCESS: [MemoryAccess, string][] = [
  ["all", "Any model"],
  ["local", "Local models only"],
  ["off", "Never sent"],
];

export function MemoryPanel({ projectId, onChanged }: { projectId: string | null; onChanged?: () => void }) {
  const [items, setItems] = useState<Memory[]>([]);
  const [draft, setDraft] = useState<{ id: string | null; kind: MemoryKind; content: string; access: MemoryAccess }>({
    id: null,
    kind: projectId ? "decision" : "fact",
    content: "",
    access: "all",
  });
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    workspaces
      .memories(projectId, projectId === null)
      .then((all) => setItems(projectId === null ? all.filter((m) => m.projectId === null) : all))
      .catch((e) => setMsg(errorText(e)));
  }, [projectId]);
  useEffect(load, [load]);

  async function save() {
    try {
      await workspaces.memorySave({ id: draft.id, projectId, kind: draft.kind, content: draft.content, access: draft.access });
      setDraft({ ...draft, id: null, content: "" });
      setMsg("Saved.");
      load();
      onChanged?.();
    } catch (e) {
      setMsg(errorText(e));
    }
  }

  async function update(m: Memory, patch: Partial<Memory>) {
    try {
      await workspaces.memorySave({ id: m.id, projectId: m.projectId, kind: patch.kind ?? m.kind, content: patch.content ?? m.content, access: patch.access ?? m.access });
      load();
    } catch (e) {
      setMsg(errorText(e));
    }
  }

  async function remove(m: Memory) {
    try {
      await workspaces.memoryDelete(m.id);
      load();
      onChanged?.();
    } catch (e) {
      setMsg(errorText(e));
    }
  }

  return (
    <div className="card">
      <h3>{projectId ? "Project memory" : "Global memory (shared with every project and model)"}</h3>
      <p className="muted small">
        Memories are added to the context of every chat {projectId ? "in this project" : "in every project"}, subject to their
        access setting. "Local models only" never leaves this PC; "Never sent" keeps a note for you alone.
      </p>
      <div className="memory-form">
        <select className="select" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as MemoryKind })} aria-label="Type">
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
        <textarea
          className="input grow"
          rows={2}
          value={draft.content}
          placeholder={projectId ? "e.g. Decision: store API keys only in Windows Credential Manager." : "e.g. I prefer concise answers in American English."}
          onChange={(e) => setDraft({ ...draft, content: e.target.value })}
        />
        <select className="select" value={draft.access} onChange={(e) => setDraft({ ...draft, access: e.target.value as MemoryAccess })} aria-label="Access">
          {ACCESS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <button className="btn btn-primary" onClick={() => void save()} disabled={!draft.content.trim()}>
          {draft.id ? "Update" : "Add"}
        </button>
        {draft.id && (
          <button className="btn btn-ghost" onClick={() => setDraft({ ...draft, id: null, content: "" })}>
            Cancel
          </button>
        )}
      </div>
      {msg && <p className="muted small">{msg}</p>}
      <table className="table">
        <tbody>
          {items.map((m) => (
            <tr key={m.id} className={m.access === "off" ? "dim" : ""}>
              <td>
                <span className="badge">{m.kind}</span>
                {m.projectId === null && projectId !== null && <span className="badge badge-live">global</span>}
              </td>
              <td className="wrap">{m.content}</td>
              <td>
                <select className="select" value={m.access} onChange={(e) => void update(m, { access: e.target.value as MemoryAccess })} aria-label="Access">
                  {ACCESS.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </td>
              <td className="nowrap">
                <button className="link-btn" onClick={() => setDraft({ id: m.id, kind: m.kind, content: m.content, access: m.access })}>
                  edit
                </button>
                <button className="link-btn danger-text" onClick={() => void remove(m)}>
                  delete
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {items.length === 0 && <p className="muted small">No memories yet. Use "✚ memory" on any chat message to save one.</p>}
    </div>
  );
}
