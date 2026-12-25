// Improve page: abilities voice control drafted because you asked for them three times and no command could do
// them (lib/voice/v3/propose.ts). A custom command draft is saved as your command on Approve; an idea goes to
// Build itself, which still asks before keeping any code. Dismiss: never proposed again.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../../lib/api";
import { describeStep } from "../../lib/voice/commands";
import { makeCustom, putCustom } from "../../lib/voice/customStore";
import { VOICE_PREFS_CHANGED } from "../../lib/voice/engines";
import { loadLearned, saveLearned } from "../../lib/voice/learnedDb";
import { approveDraft, dismissDraft, storeBox, type Draft } from "../../lib/voice/v3/propose";

export function VoiceDrafts() {
  const [list, setList] = useState<Draft[]>([]);
  const [err, setErr] = useState("");
  const reload = () => void storeBox.load().then(setList).catch(() => {});
  useEffect(reload, []);
  const waiting = list.filter((d) => d.state === "waiting");
  if (!waiting.length) return null;
  const act = {
    saveCommand: async (phrase: string, steps: Draft["steps"] & object) => {
      await saveLearned(putCustom(await loadLearned(), makeCustom(phrase, steps, "mine")));
      window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
    },
    addIdea: (text: string) => invoke<void>("selfbuild_idea_add", { text }),
  };
  const run = (f: () => Promise<unknown>) => void f().then(reload, (e) => setErr(errorText(e)));
  return (
    <div className="card">
      <h3>Voice ideas waiting for you</h3>
      <p className="muted small">You asked for these by voice three times and no command could do them. Nothing changes until you approve.</p>
      {waiting.map((d) => (
        <div key={d.id} className="row" style={{ padding: "6px 0", borderTop: "1px solid var(--border)", gap: 8 }}>
          <span className="grow small">
            “{d.said}” <span className="muted">· asked {d.n} times · {d.kind === "command" ? `a custom command: ${(d.steps ?? []).map(describeStep).join(", then ")}` : "an idea for Build itself"}</span>
          </span>
          <button className="btn btn-sm btn-primary" onClick={() => run(() => approveDraft(d, act, storeBox))}>Approve</button>
          <button className="btn btn-sm" onClick={() => run(() => dismissDraft(d, storeBox))}>Dismiss</button>
        </div>
      ))}
      {err && <p className="small tone-warn">{err}</p>}
    </div>
  );
}
