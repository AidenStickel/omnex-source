// Workspaces (4.2): project profiles, memory, snapshots, export/restore and
// conversation import.

import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { ModelPicker } from "../components/ModelPicker";
import { liveKey } from "../lib/smartPickKey";
import {
  api,
  errorText,
  NAVIGATE,
  notifyConversationsChanged,
  notifyProjectsChanged,
  onProjectsChanged,
  workspaces,
  type Memory,
  type MemoryAccess,
  type MemoryKind,
  type Project,
  type Snapshot,
} from "../lib/api";
import { useSettings } from "../lib/settings";
import { MemoryPanel } from "../components/MemoryPanel";
import { KnowledgePanel } from "../components/KnowledgePanel";
import { isPillTheme } from "../lib/themes";
import { HubActions } from "../components/pills/PillShell";
import { LibraryHome } from "../components/libai/LibraryHome";
import "../pills-libai.css";

type Tab = "profile" | "memory" | "knowledge" | "kit" | "snapshots" | "import";
// N198: the tool kit tab loads only when opened.
const KitPanel = lazy(() => import("../components/KitPanel"));
const GLOBAL = "__global__";

export const KIND_LABELS: Record<MemoryKind, string> = {
  decision: "Decision",
  requirement: "Requirement",
  progress: "Progress",
  note: "Note",
  fact: "Fact",
};
export const ACCESS_LABELS: Record<MemoryAccess, string> = {
  all: "Any model",
  local: "Local models only",
  off: "Never sent",
};
export type { Memory };

function ProfileTab({ p, onSaved }: { p: Project; onSaved: (p: Project) => void }) {
  const [form, setForm] = useState(p);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => setForm(p), [p]);
  const dirty = JSON.stringify(form) !== JSON.stringify(p);
  async function save() {
    try {
      const saved = await workspaces.projectUpdate(p.id, {
        name: form.name,
        description: form.description,
        instructions: form.instructions,
        defaultModel: form.defaultModel,
        offlineOnly: form.offlineOnly,
        docsCloudAllowed: form.docsCloudAllowed,
      });
      onSaved(saved);
      setMsg("Saved.");
      void notifyProjectsChanged();
    } catch (e) {
      setMsg(errorText(e));
    }
  }
  return (
    <div className="card">
      <label className="field">
        <span>Name</span>
        <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      </label>
      <label className="field">
        <span>Description</span>
        <input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      </label>
      <label className="field">
        <span>Instructions (sent to every model in this project)</span>
        <textarea
          className="input"
          rows={5}
          value={form.instructions}
          placeholder="e.g. You are helping build Omnex, a Tauri 2 + React desktop app. Prefer TypeScript and Rust examples."
          onChange={(e) => setForm({ ...form, instructions: e.target.value })}
        />
      </label>
      <div className="field">
        <span>Default model for new chats</span>
        <div className="row">
          <ModelPicker smart value={liveKey(form.defaultModel)} onChange={(v) => setForm({ ...form, defaultModel: v })} />
          {form.defaultModel && (
            <button className="btn btn-sm btn-ghost" onClick={() => setForm({ ...form, defaultModel: null })}>
              Clear
            </button>
          )}
        </div>
      </div>
      <label className="row toggle">
        <input type="checkbox" checked={form.offlineOnly} onChange={(e) => setForm({ ...form, offlineOnly: e.target.checked })} />
        Offline project: chats here may only use local models
      </label>
      <label className="row toggle">
        <input type="checkbox" checked={form.docsCloudAllowed} onChange={(e) => setForm({ ...form, docsCloudAllowed: e.target.checked })} />
        Allow knowledge-base excerpts to be sent to cloud models
      </label>
      <div className="row">
        <button className="btn btn-primary" disabled={!dirty} onClick={() => void save()}>
          Save project
        </button>
        {msg && <span className="muted small">{msg}</span>}
      </div>
    </div>
  );
}

function SnapshotsTab({ p }: { p: Project }) {
  const [snaps, setSnaps] = useState<Snapshot[]>([]);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [withFiles, setWithFiles] = useState(true);
  // 5.12 (CHAT-30): a snapshot is deleted only after a confirmation.
  const [confirmSnap, setConfirmSnap] = useState<Snapshot | null>(null);
  const load = useCallback(() => {
    workspaces.snapshots(p.id).then(setSnaps).catch((e) => setMsg(errorText(e)));
  }, [p.id]);
  useEffect(load, [load]);

  const run = async (f: () => Promise<string | void>) => {
    try {
      const r = await f();
      if (typeof r === "string") setMsg(r);
      load();
    } catch (e) {
      setMsg(errorText(e));
    }
  };

  return (
    <>
      <div className="card">
        <h3>Snapshots</h3>
        <p className="muted small">
          A snapshot saves this project's conversations, memory and attachments at a milestone. Restoring creates a separate
          copy, so the current project is never overwritten.
        </p>
        <div className="row">
          <input className="input grow" placeholder="Snapshot name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
          <button
            className="btn btn-primary"
            onClick={() =>
              void run(async () => {
                const s = await workspaces.snapshotCreate(p.id, name);
                setName("");
                return `Saved "${s.name}".`;
              })
            }
          >
            Take snapshot
          </button>
        </div>
        <table className="table">
          <tbody>
            {snaps.map((s) => (
              <tr key={s.id}>
                <td>{s.name}</td>
                <td className="muted small">{new Date(s.createdAt).toLocaleString()}</td>
                <td className="muted small">{Math.max(1, Math.round(s.sizeBytes / 1024))} KB</td>
                <td>
                  <button
                    className="link-btn"
                    onClick={() =>
                      void run(async () => {
                        await workspaces.snapshotRestore(s.id);
                        void notifyProjectsChanged();
                        void notifyConversationsChanged();
                        return "Restored as a new project.";
                      })
                    }
                  >
                    restore as copy
                  </button>
                  <button className="link-btn danger-text" onClick={() => setConfirmSnap(s)}>
                    delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {snaps.length === 0 && <p className="muted small">No snapshots yet.</p>}
        {confirmSnap && (
          <ConfirmDialog
            title="Delete this snapshot?"
            body={`"${confirmSnap.name}" and its saved files are removed for good. The project itself is not changed.`}
            confirmLabel="Delete snapshot"
            danger
            onConfirm={() => { const s = confirmSnap; setConfirmSnap(null); void run(() => workspaces.snapshotDelete(s.id)); }}
            onCancel={() => setConfirmSnap(null)}
          />
        )}
      </div>
      <div className="card">
        <h3>Export and restore</h3>
        <p className="muted small">
          Exports a versioned .omnex.json file with the project settings, memory and conversations. API keys are never
          included. Restoring validates the file first, then adds it as a new project.
        </p>
        <label className="row toggle">
          <input type="checkbox" checked={withFiles} onChange={(e) => setWithFiles(e.target.checked)} />
          Include attachments
        </label>
        <div className="row">
          <button
            className="btn"
            onClick={() => void run(async () => ((await workspaces.projectExport(p.id, withFiles)) ? "Exported." : undefined))}
          >
            ⇩ Export project…
          </button>
          <button
            className="btn"
            onClick={() =>
              void run(async () => {
                const id = await workspaces.projectImport();
                if (!id) return;
                void notifyProjectsChanged();
                void notifyConversationsChanged();
                return "Project restored.";
              })
            }
          >
            ⇧ Restore from file…
          </button>
        </div>
      </div>
      {msg && <div className="alert" onClick={() => setMsg(null)}>{msg}</div>}
    </>
  );
}

function ImportTab({ p }: { p: Project }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await workspaces.importConversations(p.id);
      if (r) {
        setMsg(
          `${r.format}: imported ${r.imported} conversation(s) with ${r.messages} messages` +
            (r.skippedDuplicates ? `; skipped ${r.skippedDuplicates} already imported.` : "."),
        );
        void notifyConversationsChanged();
        void notifyProjectsChanged();
      }
    } catch (e) {
      setMsg(errorText(e));
    }
    setBusy(false);
  }
  return (
    <div className="card">
      <h3>Import conversations</h3>
      <ol className="list bullets">
        <li>
          <strong>ChatGPT:</strong> Settings → Data controls → Export data. Open the emailed .zip (or its conversations.json).
        </li>
        <li>
          <strong>Claude:</strong> Settings → Privacy → Export data. Choose the conversations.json from the download.
        </li>
      </ol>
      <p className="muted small">
        Imported chats go into "{p.name}". They continue on the project's default model, or on the plan that matches the
        source (ChatGPT or Claude). Nothing is sent until you write. Importing the same file twice skips duplicates.
      </p>
      <button className="btn btn-primary" onClick={() => void run()} disabled={busy}>
        {busy ? "Importing…" : "Choose export file…"}
      </button>
      {msg && <p className="muted">{msg}</p>}
    </div>
  );
}

export function ProjectsPage({ onOpenChat }: { onOpenChat: () => void }) {
  const { settings, set } = useSettings();
  const [projects, setProjects] = useState<Project[]>([]);
  const [selected, setSelected] = useState<string>(settings.activeProject || "default");
  const [tab, setTab] = useState<Tab>("profile");
  const [newName, setNewName] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<Project | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    workspaces.projects().then(setProjects).catch((e) => setMsg(errorText(e)));
  }, []);
  useEffect(() => {
    load();
    const un = onProjectsChanged(load);
    return () => {
      void un.then((f) => f());
    };
  }, [load]);

  const p = selected === GLOBAL ? undefined : (projects.find((x) => x.id === selected) ?? projects[0]);

  async function create() {
    try {
      const np = await workspaces.projectCreate(newName);
      setNewName("");
      setSelected(np.id);
      setTab("profile");
      void notifyProjectsChanged();
    } catch (e) {
      setMsg(errorText(e));
    }
  }

  async function remove(proj: Project) {
    try {
      // 5.12 (CHAT-30): its chats go with it, so open chat panes close (and stop their streams).
      const gone = await api.conversations().then((cs) => cs.filter((c) => c.projectId === proj.id).map((c) => c.id)).catch(() => [] as string[]);
      await workspaces.projectDelete(proj.id);
      setConfirmDelete(null);
      setSelected("default");
      if (settings.activeProject === proj.id) await set("activeProject", "default");
      void notifyProjectsChanged();
      void notifyConversationsChanged({ deletedIds: gone });
    } catch (e) {
      setMsg(errorText(e));
    }
  }

  const pills = isPillTheme(settings.theme);
  const show = (id: string, t: Tab = "profile") => {
    setSelected(id);
    setTab(t);
    window.setTimeout(() => document.getElementById("la-projects")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  return (
    <div className="page projects-page">
      <h1>Projects</h1>
      {/* Pill Tabs (P2-D): the Library hub opens with one search over everything, Continue cards and a table. */}
      {pills && (
        <>
          <HubActions>
            <button className="btn btn-primary" onClick={() => { sessionStorage.setItem("omnex.newNote", "1"); window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "notes" })); }}>＋ New note</button>
            {settings.advancedMode && p && <button className="btn" onClick={() => show(p.id, "import")} title="Import ChatGPT or Claude conversations into a project">Import</button>}
          </HubActions>
          <LibraryHome projects={projects} onProject={(id) => show(id)} />
          <h2 id="la-projects">Projects</h2>
        </>
      )}
      {msg && <div className="alert" onClick={() => setMsg(null)}>{msg}</div>}
      <div className="split">
        <aside className="project-list">
          <button className={"project-item" + (selected === GLOBAL ? " active" : "")} onClick={() => setSelected(GLOBAL)}>
            <span className="conv-title">🌐 Global memory</span>
            <span className="conv-sub">Shared with every project and model</span>
          </button>
          {projects.map((x) => (
            <button key={x.id} className={"project-item" + (x.id === p?.id ? " active" : "")} onClick={() => setSelected(x.id)}>
              <span className="conv-title">
                {x.name} {x.id === settings.activeProject && <span className="badge badge-live">active</span>}
              </span>
              <span className="conv-sub">
                {x.conversationCount} chats · {x.memoryCount} memories{x.offlineOnly ? " · offline" : ""}
              </span>
            </button>
          ))}
          <div className="row">
            <input className="input grow" placeholder="New project name" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void create()} />
            <button className="btn btn-sm btn-primary" onClick={() => void create()} disabled={!newName.trim()}>
              Add
            </button>
          </div>
        </aside>
        {selected === GLOBAL && (
          <section className="project-detail">
            <h2>Global memory</h2>
            <p className="muted">Cross-AI memory: facts and preferences every model in every project can use, subject to each item's access setting.</p>
            <MemoryPanel projectId={null} />
          </section>
        )}
        {p && (
          <section className="project-detail">
            <div className="row">
              <h2 className="grow">{p.name}</h2>
              <button
                className="btn btn-sm"
                onClick={() => {
                  void set("activeProject", p.id);
                  onOpenChat();
                }}
              >
                Open in chat
              </button>
              {p.id !== "default" && (
                <button className="btn btn-sm btn-ghost danger-text" onClick={() => setConfirmDelete(p)}>
                  Delete project
                </button>
              )}
            </div>
            <div className="tabs" role="tablist">
              {(
                [
                  ["profile", "Profile"],
                  ["memory", "Memory"],
                  ["knowledge", "Knowledge"],
                  ["kit", "Tool kit"],
                  ["snapshots", "Snapshots & export"],
                  ["import", "Import"],
                ] as [Tab, string][]
              ).map(([id, label]) => (
                <button key={id} role="tab" aria-selected={tab === id} className={"tab" + (tab === id ? " active" : "")} onClick={() => setTab(id)}>
                  {label}
                </button>
              ))}
            </div>
            {tab === "profile" && <ProfileTab p={p} onSaved={() => load()} />}
            {tab === "memory" && <MemoryPanel projectId={p.id} onChanged={load} />}
            {tab === "knowledge" && <KnowledgePanel project={p} />}
            {tab === "kit" && <Suspense fallback={<p className="muted">Loading…</p>}><KitPanel projectId={p.id} /></Suspense>}
            {tab === "snapshots" && <SnapshotsTab p={p} />}
            {tab === "import" && <ImportTab p={p} />}
          </section>
        )}
      </div>
      {confirmDelete && (
        <ConfirmDialog
          title={`Delete "${confirmDelete.name}"?`}
          body={`Its ${confirmDelete.conversationCount} conversations, ${confirmDelete.memoryCount} memories, documents and snapshots will be permanently deleted. Export it first if you may need it. This cannot be undone.`}
          confirmLabel="Delete project"
          danger
          onConfirm={() => void remove(confirmDelete)}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
    </div>
  );
}
