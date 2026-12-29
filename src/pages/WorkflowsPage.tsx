// 5.6 Workflows: build an AI team as a node graph. Drag steps around, drag
// from a step's right dot to another step's left dot to connect them, click a
// connection to select it (Delete removes it). Each step has a role (preset or
// one of your personas), instructions and an optional model. Save it, run it
// now, schedule it, or run it from the phone.
import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ModelPicker } from "../components/ModelPicker";
import { errorText, NAVIGATE, workspaces, type Project } from "../lib/api";
import { multi, type Persona } from "../lib/multi";
import { askYes } from "../lib/ask";
import { HubActions } from "../components/pills/PillShell";

interface WfNode {
  id: string;
  title: string;
  instructions: string;
  model: string;
  x: number;
  y: number;
}
interface Graph {
  name: string;
  nodes: WfNode[];
  edges: [string, string][];
}
interface Def {
  id: string;
  graph: Graph;
  input: string;
  model: string;
  projectId: string;
  scheduleTime: string;
  scheduleDays: string;
  scheduleDevice?: string;
  lastScheduledRun?: string;
}

export const ROLE_PRESETS: { name: string; instructions: string }[] = [
  { name: "Researcher", instructions: "Find the key facts, sources and open questions. List sources with links when you have them." },
  { name: "Writer", instructions: "Write a clear, well-structured result from the earlier steps' material." },
  { name: "Coder", instructions: "Implement what's needed. Show complete code for each changed file." },
  { name: "Reviewer", instructions: "Check the earlier work for mistakes, gaps and unclear parts; give the corrected final version." },
];

const NODE_W = 190;
const NODE_H = 74;
const blank = (): Def => ({
  id: "",
  graph: { name: "New workflow", nodes: [{ id: "s1", title: "Researcher", instructions: ROLE_PRESETS[0].instructions, model: "", x: 60, y: 120 }], edges: [] },
  input: "",
  model: "",
  projectId: "default",
  scheduleTime: "",
  scheduleDays: "daily",
});

function edgePath(a: WfNode, b: WfNode) {
  const x1 = a.x + NODE_W,
    y1 = a.y + NODE_H / 2,
    x2 = b.x,
    y2 = b.y + NODE_H / 2;
  const dx = Math.max(40, Math.abs(x2 - x1) / 2);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export function WorkflowsPage() {
  const [defs, setDefs] = useState<Def[]>([]);
  const [templates, setTemplates] = useState<Graph[]>([]);
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [d, setD] = useState<Def>(blank);
  const [sel, setSel] = useState<string | null>("s1");
  const [selEdge, setSelEdge] = useState<number | null>(null);
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  const [mouse, setMouse] = useState<{ x: number; y: number } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [autonomy, setAutonomy] = useState("limits");
  const canvas = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);

  const loadDefs = () => void invoke<Def[]>("workflow_list").then(setDefs).catch(() => {});
  useEffect(() => {
    loadDefs();
    void invoke<Graph[]>("workflow_templates").then(setTemplates).catch(() => {});
    void multi.personas().then(setPersonas).catch(() => {});
    void workspaces.projects().then(setProjects).catch(() => {});
    void invoke<Record<string, string>>("settings_get_all").then((s) => setAutonomy(s["automation.autonomy"] === "ask" ? "ask" : "limits")).catch(() => {});
  }, []);

  const g = d.graph;
  const byId = useMemo(() => Object.fromEntries(g.nodes.map((n) => [n.id, n])), [g.nodes]);
  const node = sel ? byId[sel] : undefined;
  const setGraph = (fn: (g: Graph) => Graph) => setD((x) => ({ ...x, graph: fn(x.graph) }));
  const patchNode = (id: string, p: Partial<WfNode>) => setGraph((gr) => ({ ...gr, nodes: gr.nodes.map((n) => (n.id === id ? { ...n, ...p } : n)) }));

  const point = (e: React.MouseEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left + canvas.current!.scrollLeft, y: e.clientY - r.top + canvas.current!.scrollTop };
  };
  const onMove = (e: React.MouseEvent) => {
    const p = point(e);
    if (drag.current) patchNode(drag.current.id, { x: Math.max(0, p.x - drag.current.dx), y: Math.max(0, p.y - drag.current.dy) });
    if (linkFrom) setMouse(p);
  };
  const endDrag = () => {
    drag.current = null;
    setLinkFrom(null);
    setMouse(null);
  };
  const connect = (to: string) => {
    if (!linkFrom || linkFrom === to || g.edges.some(([a, b]) => a === linkFrom && b === to)) return endDrag();
    setGraph((gr) => ({ ...gr, edges: [...gr.edges, [linkFrom, to]] }));
    endDrag();
  };
  const addStep = (preset = ROLE_PRESETS[1]) => {
    const id = `s${Date.now().toString(36)}`;
    const last = g.nodes[g.nodes.length - 1];
    setGraph((gr) => ({ ...gr, nodes: [...gr.nodes, { id, title: preset.name, instructions: preset.instructions, model: "", x: (last?.x ?? 0) + 230, y: last?.y ?? 120 }], edges: last ? [...gr.edges, [last.id, id]] : gr.edges }));
    setSel(id);
  };
  const removeStep = (id: string) => {
    setGraph((gr) => ({ ...gr, nodes: gr.nodes.filter((n) => n.id !== id), edges: gr.edges.filter(([a, b]) => a !== id && b !== id) }));
    setSel(null);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.key === "Delete" || e.key === "Backspace") && selEdge !== null && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        setGraph((gr) => ({ ...gr, edges: gr.edges.filter((_, i) => i !== selEdge) }));
        setSelEdge(null);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [selEdge]);

  const save = async () => {
    try {
      const saved = await invoke<Def>("workflow_save", { def: d });
      setD(saved);
      setMsg(`Saved "${saved.graph.name}".${saved.scheduleTime ? ` Runs ${saved.scheduleDays === "weekdays" ? "on weekdays" : "every day"} at ${saved.scheduleTime} on this computer.` : ""}`);
      loadDefs();
    } catch (e) {
      setMsg(errorText(e));
    }
  };
  const run = async () => {
    try {
      const r = await invoke<{ tasks: string[] }>("workflow_run", { input: { graph: g, input: d.input, projectId: d.projectId, model: d.model, dryRun: false } });
      setMsg(`Queued ${r.tasks.length} steps. They run in order in Automation (make sure Automation is on).`);
    } catch (e) {
      setMsg(errorText(e));
    }
  };
  const del = async () => {
    if (!d.id || !(await askYes(`Delete "${g.name}"?`))) return;
    await invoke("workflow_delete", { id: d.id });
    setD(blank());
    loadDefs();
  };
  const setAuto = (v: string) => {
    setAutonomy(v);
    void invoke("settings_set", { key: "automation.autonomy", value: v });
  };

  const w = Math.max(900, ...g.nodes.map((n) => n.x + NODE_W + 80));
  const h = Math.max(420, ...g.nodes.map((n) => n.y + NODE_H + 80));

  return (
    <div className="page wf-page pc-page">
      <div className="row">
        <h1 className="grow">Workflows</h1>
        <HubActions>
          <label className="small pc-inline">
            Autonomy{" "}
            <select className="select" value={autonomy} onChange={(e) => setAuto(e.target.value)} aria-label="Autonomy">
              <option value="ask">Ask before each step</option>
              <option value="limits">Automatic within limits</option>
            </select>
          </label>
        </HubActions>
      </div>
      <p className="muted small">
        An AI team: each box is a step with a role. Drag a box to move it; drag from its right dot to another box's left dot to connect them (that step then builds on
        the first one's answer). Click a connection and press Delete to remove it. Steps run in order through Automation, with its usage-limit waiting and retries.
      </p>
      <div className="wf-layout">
        <aside className="card wf-side">
          <div className="row">
            <b className="grow">Saved</b>
            <button className="btn btn-sm" onClick={() => { setD(blank()); setSel("s1"); setMsg(null); }}>
              ＋ New
            </button>
          </div>
          {defs.length === 0 && <p className="muted small">None yet.</p>}
          {defs.map((x) => (
            <button key={x.id} className={"wf-item" + (x.id === d.id ? " on" : "")} onClick={() => { setD(x); setSel(x.graph.nodes[0]?.id ?? null); setMsg(null); }}>
              {x.graph.name}
              {x.scheduleTime && <span className="muted small"> · {x.scheduleTime}</span>}
            </button>
          ))}
          <b className="wf-side-title">Team templates</b>
          {templates.map((t) => (
            <button key={t.name} className="wf-item" onClick={() => { setD({ ...blank(), graph: JSON.parse(JSON.stringify(t)) }); setSel(t.nodes[0]?.id ?? null); setMsg(null); }}>
              {t.name} <span className="muted small">· {t.nodes.length} steps</span>
            </button>
          ))}
        </aside>

        <div className="wf-main">
          <div className="row wf-bar">
            <input className="input grow" value={g.name} onChange={(e) => setGraph((gr) => ({ ...gr, name: e.target.value }))} aria-label="Workflow name" />
            <button className="btn btn-sm" onClick={() => addStep()}>
              ＋ Step
            </button>
            <button className="btn btn-sm" onClick={() => void save()}>
              Save
            </button>
            {d.id && (
              <button className="btn btn-sm btn-ghost" onClick={() => void del()}>
                Delete
              </button>
            )}
          </div>
          <div
            className="wf-canvas"
            ref={canvas}
            onMouseMove={onMove}
            onMouseUp={endDrag}
            onMouseLeave={endDrag}
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setSel(null);
                setSelEdge(null);
              }
            }}
          >
            <svg className="wf-wires" width={w} height={h}>
              {g.edges.map(([a, b], i) =>
                byId[a] && byId[b] ? (
                  <path
                    key={`${a}-${b}`}
                    d={edgePath(byId[a], byId[b])}
                    className={"wf-wire" + (selEdge === i ? " on" : "")}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelEdge(i);
                      setSel(null);
                    }}
                  />
                ) : null,
              )}
              {linkFrom && mouse && byId[linkFrom] && <path d={edgePath(byId[linkFrom], { ...byId[linkFrom], x: mouse.x, y: mouse.y - NODE_H / 2 })} className="wf-wire drawing" />}
            </svg>
            <div style={{ width: w, height: h, position: "relative" }}>
              {g.nodes.map((n) => (
                <div
                  key={n.id}
                  className={"wf-node" + (sel === n.id ? " on" : "")}
                  style={{ left: n.x, top: n.y, width: NODE_W, height: NODE_H }}
                  onMouseDown={(e) => {
                    if ((e.target as HTMLElement).classList.contains("wf-port")) return;
                    const p = point(e);
                    drag.current = { id: n.id, dx: p.x - n.x, dy: p.y - n.y };
                    setSel(n.id);
                    setSelEdge(null);
                  }}
                  onMouseUp={() => linkFrom && connect(n.id)}
                >
                  <span className="wf-port in" title="Input: connect another step's output here" />
                  <b>{n.title || "Step"}</b>
                  <span className="muted small wf-node-sub">{n.model ? n.model.split("::")[1] : "default model"}</span>
                  <span
                    className="wf-port out"
                    title="Drag to another step to connect"
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      setLinkFrom(n.id);
                      setMouse(point(e));
                    }}
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="card wf-run">
            <div className="row">
              <label className="small grow">
                What should the team work on?
                <textarea className="input" rows={2} value={d.input} onChange={(e) => setD({ ...d, input: e.target.value })} />
              </label>
            </div>
            <div className="row wrap">
              <span className="small">Default model</span>
              <ModelPicker value={d.model} onChange={(v) => setD({ ...d, model: v })} emptyLabel="Choose a model…" />
              <select className="select" value={d.projectId} onChange={(e) => setD({ ...d, projectId: e.target.value })} aria-label="Project">
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <span className="small">Schedule</span>
              <input className="input" type="time" value={d.scheduleTime} onChange={(e) => setD({ ...d, scheduleTime: e.target.value })} aria-label="Schedule time" style={{ width: 110 }} />
              <select className="select" value={d.scheduleDays} onChange={(e) => setD({ ...d, scheduleDays: e.target.value })} aria-label="Schedule days" disabled={!d.scheduleTime}>
                <option value="daily">Every day</option>
                <option value="weekdays">Weekdays</option>
              </select>
              {d.scheduleTime && (
                <button className="btn btn-sm btn-ghost" onClick={() => setD({ ...d, scheduleTime: "" })}>
                  No schedule
                </button>
              )}
              <span className="grow" />
              <button className="btn btn-primary" onClick={() => void run()} disabled={!d.input.trim() || !d.model}>
                ▶ Run now
              </button>
            </div>
            <p className="muted small">
              Save to keep it, to schedule it (runs on this computer), or to start it from the phone (Omnex Mobile → PC → Workflows).{" "}
              <button className="link-btn small" onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "automation" }))}>
                See the queue →
              </button>
            </p>
            {msg && (
              <p className="small" role="status">
                {msg}
              </p>
            )}
          </div>
        </div>

        <aside className="card wf-side">
          {node ? (
            <>
              <b>Step</b>
              <label className="small">
                Role
                <select
                  className="select"
                  value=""
                  onChange={(e) => {
                    const v = e.target.value;
                    const preset = ROLE_PRESETS.find((r) => r.name === v);
                    const persona = personas.find((p) => p.id === v);
                    if (preset) patchNode(node.id, { title: preset.name, instructions: preset.instructions });
                    if (persona) patchNode(node.id, { title: persona.name, instructions: persona.prompt });
                  }}
                >
                  <option value="">Pick a role…</option>
                  <optgroup label="Team roles">
                    {ROLE_PRESETS.map((r) => (
                      <option key={r.name} value={r.name}>
                        {r.name}
                      </option>
                    ))}
                  </optgroup>
                  {personas.length > 0 && (
                    <optgroup label="Your roles (personas)">
                      {personas.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>
              <label className="small">
                Name
                <input className="input" value={node.title} onChange={(e) => patchNode(node.id, { title: e.target.value })} />
              </label>
              <label className="small">
                Instructions
                <textarea className="input" rows={7} value={node.instructions} onChange={(e) => patchNode(node.id, { instructions: e.target.value })} />
              </label>
              <label className="small">
                Model (empty = the workflow's default)
                <ModelPicker value={node.model} onChange={(v) => patchNode(node.id, { model: v })} emptyLabel="Workflow default" />
              </label>
              <div className="row wrap">
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    void multi
                      .personaSave(null, node.title, node.instructions)
                      .then((p) => {
                        setPersonas((ps) => [...ps, p]);
                        setMsg(`Saved "${p.name}" as one of your roles.`);
                      })
                      .catch((e) => setMsg(errorText(e)))
                  }
                >
                  Save as my role
                </button>
                <button className="btn btn-sm btn-ghost" onClick={() => removeStep(node.id)} disabled={g.nodes.length <= 1}>
                  Remove step
                </button>
              </div>
            </>
          ) : selEdge !== null ? (
            <>
              <b>Connection</b>
              <p className="small muted">The second step builds on the first one's answer.</p>
              <button className="btn btn-sm" onClick={() => { setGraph((gr) => ({ ...gr, edges: gr.edges.filter((_, i) => i !== selEdge) })); setSelEdge(null); }}>
                Remove connection
              </button>
            </>
          ) : (
            <p className="muted small">Click a step to edit its role, instructions and model.</p>
          )}
        </aside>
      </div>
    </div>
  );
}
