// 5.9: "Let the AI do it" in the built-in browser (the owner's Claude in Chrome, without an extension).
// The AI reads the page, picks one step (click, type, go, scroll...), Omnex runs it, and repeats.
// Risky steps (send, buy, delete, sign in, settings) wait for your OK; passwords and card numbers are
// never typed by the AI (browser_agent.rs refuses them as well).
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../lib/api";
import { useChatShared } from "../lib/chatShared";
import { api } from "../lib/api";
import { ModelPicker } from "./ModelPicker";
import { isRemovedKey } from "../lib/smartPickKey";

interface Step { thought?: string; action: string; id?: number; text?: string; risky?: boolean }
const MAX_STEPS = 30;
const RISKY_WORDS = /\b(buy|purchase|pay|checkout|order|place order|send|post|publish|submit|delete|remove|sign in|log in|sign out|log out|subscribe|book|confirm|accept|transfer|reply|save|continue|yes|share|upload|apply|agree)\b/i;

interface PageEl { id: number; label: string; tag: string; type: string; href?: string }
const hostOf = (u: string, base?: string) => { try { return new URL(u, base).host.toLowerCase(); } catch { return ""; } };

/** 5.12: steps that ask first no matter what the AI says: opening another site (directly or through a
 * link), submitting a form, the risky words, and Enter. A page can't steer the AI into leaking what it
 * read through an address without you seeing it. */
export function needsApproval(step: Step, el: PageEl | undefined, pageUrl: string): boolean {
  if (step.risky || step.action === "enter") return true;
  const here = hostOf(pageUrl);
  if (step.action === "go") return !here || hostOf(step.text ?? "", pageUrl) !== here;
  if (step.action === "click") {
    if (RISKY_WORDS.test(el?.label ?? "")) return true;
    if (el?.href && hostOf(el.href, pageUrl) !== here) return true;
    if ((el?.tag === "input" && ["submit", "image"].includes(el.type)) || (el?.tag === "button" && el.type === "submit")) return true;
  }
  return false;
}

/** Pulls the JSON step out of an AI reply (it may wrap it in a code fence or add words). */
export function parseStep(reply: string): Step | null {
  const m = /\{[\s\S]*\}/.exec(reply);
  if (!m) return null;
  try {
    const s = JSON.parse(m[0]) as Step;
    return typeof s.action === "string" ? s : null;
  } catch {
    return null;
  }
}

export function BrowserAgent() {
  const shared = useChatShared();
  const [task, setTask] = useState("");
  const [log, setLog] = useState<{ kind: "step" | "note" | "done" | "error"; text: string }[]>([]);
  const [running, setRunning] = useState(false);
  const [approve, setApprove] = useState<{ step: Step; label: string; resolve: (ok: boolean) => void } | null>(null);
  const [open, setOpen] = useState(false);
  const stop = useRef(false);
  // The open chat's AI by default; the picker can change it.
  const [modelKey, setModelKey] = useState("");
  useEffect(() => {
    if (modelKey || !open) return;
    const id = shared.activeConversationId;
    if (!id) return setModelKey(shared.modelKey || "");
    api.conversations().then((cs) => { const c = cs.find((x) => x.id === id); setModelKey(c && !isRemovedKey(`${c.providerId}::`) ? `${c.providerId}::${c.model}` : shared.modelKey || ""); }).catch(() => setModelKey(shared.modelKey || ""));
  }, [open, modelKey, shared.activeConversationId, shared.modelKey]);
  const [provider, model] = (modelKey || "").split("::");
  const add = (kind: "step" | "note" | "done" | "error", text: string) => setLog((l) => [...l.slice(-60), { kind, text }]);

  const run = async () => {
    if (!task.trim() || !provider || !model) return;
    stop.current = false;
    setRunning(true);
    setLog([]);
    const history: string[] = [];
    try {
      for (let i = 0; i < MAX_STEPS && !stop.current; i++) {
        const page = await invoke<{ url: string; title: string; elements: PageEl[] }>("browser_agent_read");
        const reply = await invoke<string>("browser_agent_think", { providerId: provider, model, task: task.trim(), page, history });
        if (stop.current) break;
        const step = parseStep(reply);
        if (!step) { add("error", "The AI's reply wasn't a step I can run. Try again or pick another model."); break; }
        const el = step.id ? page.elements.find((e) => e.id === step.id) : undefined;
        const what = step.action === "type" ? `type "${(step.text ?? "").slice(0, 60)}" into ${el ? `"${el.label}"` : `#${step.id}`}` : step.action === "click" ? `click ${el ? `"${el.label}"` : `#${step.id}`}` : step.action === "go" ? `open ${step.text}` : `${step.action}${step.text ? ` ${step.text}` : ""}`;
        if (step.action === "done") { add("done", step.text || "Done."); break; }
        if (step.action === "ask") { add("note", `The AI needs you: ${step.text ?? ""}`); break; }
        if (needsApproval(step, el, page.url)) {
          const ok = await new Promise<boolean>((resolve) => setApprove({ step, label: what, resolve }));
          setApprove(null);
          if (!ok) { add("note", `You said no to: ${what}. Stopped.`); break; }
        }
        add("step", `${step.thought ? `${step.thought} → ` : ""}${what}`);
        const r = await invoke<{ ok?: boolean; msg?: string; error?: string }>("browser_agent_act", { op: step.action, id: step.id ?? null, text: step.text ?? null }).catch((e): { ok?: boolean; msg?: string; error?: string } => ({ ok: false, msg: errorText(e) }));
        const result = r.ok === false || r.error ? `failed: ${r.msg ?? r.error}` : "ok";
        if (result !== "ok") add("note", result);
        history.push(`${i + 1}. ${what} → ${result}`);
      }
      if (!stop.current && history.length >= MAX_STEPS) add("note", `Stopped after ${MAX_STEPS} steps.`);
    } catch (e) {
      add("error", errorText(e));
    } finally {
      setRunning(false);
    }
  };

  if (!open) {
    return (
      <div className="ba-bar">
        <button className="cw-btn sm" onClick={() => setOpen(true)} title="Tell the AI what to do on the web; it clicks and types here, and asks before risky steps">🤖 Let the AI do it</button>
      </div>
    );
  }
  return (
    <div className="ba-panel">
      <form className="ba-row" onSubmit={(e) => { e.preventDefault(); if (!running) void run(); }}>
        <input value={task} onChange={(e) => setTask(e.target.value)} placeholder="e.g. Find the cheapest 1 TB SSD on this site and add it to the cart" aria-label="Task for the AI" disabled={running} />
        {running ? <button type="button" className="cw-btn sm" onClick={() => { stop.current = true; approve?.resolve(false); }}>■ Stop</button> : <button className="cw-btn sm" disabled={!task.trim() || !model}>▶ Go</button>}
        <button type="button" className="cw-btn sm" onClick={() => setOpen(false)} aria-label="Close" disabled={running}>✕</button>
      </form>
      <div className="ba-row"><ModelPicker value={modelKey} onChange={setModelKey} disabled={running} /></div>
      <p className="ba-note">The AI sees this page's text; it asks before opening another site, submitting a form, sending, buying, deleting or signing in, and never types passwords or card numbers.</p>
      {approve && (
        <div className="ba-approve">
          <span>Allow the AI to <b>{approve.label}</b>?</span>
          <button className="cw-btn sm" onClick={() => approve.resolve(false)}>No, stop</button>
          <button className="cw-btn sm primary" onClick={() => approve.resolve(true)}>Allow</button>
        </div>
      )}
      {log.length > 0 && (
        <ol className="ba-log">
          {log.map((l, i) => <li key={i} className={`ba-${l.kind}`}>{l.text}</li>)}
        </ol>
      )}
    </div>
  );
}
