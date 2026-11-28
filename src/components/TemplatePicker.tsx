// Prompt Templates (17): pick a template, fill its {{variables}}, insert.

import { useEffect, useState } from "react";
import { center, errorText, type PromptTemplate } from "../lib/api";

export function fillTemplate(body: string, values: Record<string, string>) {
  return body.replace(/\{\{\s*([A-Za-z0-9_ -]{1,40})\s*\}\}/g, (_, k: string) => values[k.trim()] ?? `{{${k.trim()}}}`);
}

export function TemplatePicker({ onInsert, current }: { onInsert: (text: string) => void; current?: string }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<PromptTemplate[]>([]);
  const [sel, setSel] = useState<PromptTemplate | null>(null);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => center.templates().then(setList).catch((e) => setMsg(errorText(e)));
  useEffect(() => {
    if (open) void load();
  }, [open]);

  async function saveCurrent() {
    const text = (current ?? "").trim();
    if (!text) return setMsg("Type a prompt first, then save it as a template. Use {{name}} for blanks.");
    const name = window.prompt("Template name?", text.slice(0, 40));
    if (!name) return;
    try {
      await center.templateSave(null, name, text);
      setMsg("Saved.");
      void load();
    } catch (e) {
      setMsg(errorText(e));
    }
  }

  return (
    <span className="template-picker">
      <button type="button" className="btn btn-ghost" onClick={() => setOpen(!open)} title="Prompt templates" aria-expanded={open}>
        ☰
      </button>
      {open && (
        <div className="popover" role="dialog" aria-label="Prompt templates">
          <div className="row">
            <strong className="grow">Templates</strong>
            <button className="btn btn-sm" onClick={() => void saveCurrent()}>
              Save current as template
            </button>
          </div>
          {list.length === 0 && <p className="muted small">No templates yet.</p>}
          {!sel &&
            list.map((t) => (
              <div key={t.id} className="cp-row">
                <button
                  className="link-btn grow"
                  style={{ textAlign: "left" }}
                  onClick={() => {
                    if (t.variables.length === 0) {
                      onInsert(t.body);
                      setOpen(false);
                    } else {
                      setSel(t);
                      setVals({});
                    }
                  }}
                >
                  {t.name} {t.variables.length > 0 && <small className="muted">({t.variables.join(", ")})</small>}
                </button>
                <button className="link-btn danger-text" onClick={() => void center.templateDelete(t.id).then(load)} aria-label={`Delete ${t.name}`}>
                  ✕
                </button>
              </div>
            ))}
          {sel && (
            <div>
              <p className="small">
                Fill in <strong>{sel.name}</strong>:
              </p>
              {sel.variables.map((v) => (
                <label key={v} className="field">
                  <span>{v}</span>
                  <input className="input" value={vals[v] ?? ""} onChange={(e) => setVals({ ...vals, [v]: e.target.value })} />
                </label>
              ))}
              <div className="row">
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    onInsert(fillTemplate(sel.body, vals));
                    setSel(null);
                    setOpen(false);
                  }}
                >
                  Insert
                </button>
                <button className="btn btn-sm btn-ghost" onClick={() => setSel(null)}>
                  Back
                </button>
              </div>
            </div>
          )}
          {msg && <p className="muted small">{msg}</p>}
        </div>
      )}
    </span>
  );
}
