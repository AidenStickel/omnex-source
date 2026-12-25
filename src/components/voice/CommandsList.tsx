// Every voice command made for this computer, in groups (Apps, Projects, Folders, Websites, Routines, Omnex,
// Made by me, Made by Omnex), with search, times used and last run, a Test per command, and the ones Omnex
// made that wait for the owner's OK. Draws only the rows in view, so any number of commands stays smooth.
import { useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../../lib/api";
import { askYes } from "../../lib/ask";
import { GROUPS, groupsOf, hasSlots, isRisky, scheduleText } from "../../lib/voice/custom";
import { targetsOf } from "../../lib/voice/customStore";
import { VOICE_PREFS_CHANGED } from "../../lib/voice/engines";
import { describeLearnedStep, type LearnedCommand, type LearnedStore } from "../../lib/voice/learned";
import { removeLearnedMany, saveLearned, setLearnedOnMany } from "../../lib/voice/learnedDb";
import { VOICE_RUN } from "../../lib/voice/triggers";
import { VirtualRows } from "./VirtualRows";

const when = (ms?: number) => (ms ? new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");

/** The commands the filters let through. */
export function filterCommands(store: LearnedStore, q: string, group: string): LearnedCommand[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return store.commands.filter((c) => {
    if (group === "Suggested" ? c.status !== "suggested" : group === "Off" ? c.on : group !== "All" && !groupsOf(c).includes(group)) return false;
    if (!words.length) return true;
    const text = `${c.phrase} ${(c.alts ?? []).join(" ")} ${c.steps.map((s) => describeLearnedStep(s, store.targets)).join(" ")}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

export function CommandsList(props: { store: LearnedStore; setStore: (s: LearnedStore) => void; onEdit: (c: LearnedCommand) => void }) {
  const { store } = props;
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("All");
  const [tested, setTested] = useState<{ phrase: string; lines: string[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const shown = useMemo(() => filterCommands(store, q, group), [store, q, group]);
  const counts = useMemo(() => {
    const m: Record<string, number> = { All: store.commands.length, Suggested: 0, Off: 0 };
    for (const c of store.commands) {
      for (const g of groupsOf(c)) m[g] = (m[g] ?? 0) + 1;
      if (c.status === "suggested") m.Suggested++;
      if (!c.on) m.Off++;
    }
    return m;
  }, [store]);
  const changed = () => window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));

  const setOn = async (list: LearnedCommand[], on: boolean) => {
    if (on && list.some((c) => c.status === "suggested" && isRisky(c.steps))) {
      const risky = list.filter((c) => c.status === "suggested" && isRisky(c.steps));
      if (!(await askYes(`Turn on ${risky.length === 1 ? `“${risky[0].phrase}”` : `${risky.length} commands Omnex suggested`}? ${risky.length === 1 ? "It changes or sends something" : "They change or send something"}; voice control still asks before those steps.`))) return;
    }
    const set = new Set(list.map((c) => c.phrase));
    const approving = list.some((c) => c.status === "suggested");
    const next = { ...store, commands: store.commands.map((c) => (set.has(c.phrase) ? { ...c, on, ...(on ? { status: undefined } : {}) } : c)) };
    props.setStore(next);
    // Approving clears "suggested" (kept with the command), so the whole list is saved; a plain switch is one update.
    await (approving && on ? saveLearned(next) : setLearnedOnMany([...set], on)).then(changed).catch((e) => setErr(errorText(e)));
  };
  const remove = async (list: LearnedCommand[]) => {
    if (list.length > 1 && !(await askYes(`Remove the ${list.length} commands shown? This can't be undone (a new scan can suggest them again).`))) return;
    const set = new Set(list.map((c) => c.phrase));
    props.setStore({ ...store, commands: store.commands.filter((c) => !set.has(c.phrase)) });
    await removeLearnedMany([...set]).then(changed).catch((e) => setErr(errorText(e)));
  };
  const test = async (c: LearnedCommand) => {
    const lines = c.steps.map((s, i) => `${i + 1}. ${describeLearnedStep(s, store.targets)}`);
    const ids = targetsOf(c.steps);
    const gone = ids.length ? await invoke<string[]>("voice_targets_check", { ids }).catch(() => []) : [];
    lines.push(gone.length ? `Not on this computer any more: ${gone.map((g) => store.targets[g]?.name ?? g).join(", ")}.` : "Everything it opens is on this computer.");
    if (isRisky(c.steps)) lines.push("Voice control asks before the steps that change or send something.");
    if (!c.on) lines.push("It's switched off, so saying it does nothing yet.");
    setTested({ phrase: c.phrase, lines });
  };
  const run = (c: LearnedCommand) => window.dispatchEvent(new CustomEvent(VOICE_RUN, { detail: { text: c.phrase } }));

  return (
    <>
      <div className="row" style={{ gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        <input className="input" style={{ flex: "1 1 180px" }} placeholder="Search your commands…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search learned commands" />
        <select className="input" value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Group">
          {["All", ...GROUPS, "Suggested", "Off"].filter((g) => g === "All" || counts[g]).map((g) => <option key={g} value={g}>{g === "Suggested" ? "Suggested by Omnex" : g} ({counts[g] ?? 0})</option>)}
        </select>
        <span className="muted small">{shown.length.toLocaleString()} shown</span>
        <button className="btn btn-sm" disabled={!shown.length} onClick={() => void setOn(shown, true)}>Turn shown on</button>
        <button className="btn btn-sm" disabled={!shown.length} onClick={() => void setOn(shown, false)}>Turn shown off</button>
        <button className="btn btn-sm" disabled={!shown.length} onClick={() => void remove(shown.map((c) => c))}>Remove shown</button>
      </div>
      {tested && (
        <div className="card small" style={{ padding: 8, margin: "6px 0" }} aria-label="Test result">
          <strong>Test: “{tested.phrase}”</strong> <button className="link-btn" onClick={() => setTested(null)}>Close</button>
          <ul>{tested.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </div>
      )}
      <VirtualRows
        count={shown.length}
        rowHeight={34}
        height={320}
        label="Learned voice commands"
        render={(i) => {
          const c = shown[i];
          const what = c.steps.map((s) => describeLearnedStep(s, store.targets)).join(", then ");
          const extra = [c.alts?.length ? `+${c.alts.length} phrasings` : "", c.hotkey ?? "", scheduleText(c.schedule), c.uses ? `used ${c.uses}×${c.lastUsed ? `, last ${when(c.lastUsed)}` : ""}` : "", c.note ?? ""].filter(Boolean).join(" · ");
          return (
            <div className="row small" role="listitem" style={{ gap: 8, alignItems: "center", height: "100%" }}>
              <label style={{ whiteSpace: "nowrap" }}>
                <input type="checkbox" checked={c.on} onChange={(e) => void setOn([c], e.target.checked)} aria-label={`Use “${c.phrase}”`} /> “{c.phrase}”
              </label>
              <span className="badge">{c.status === "suggested" ? "Suggested" : groupsOf(c)[0]}</span>
              <span className="muted grow" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={`${what}${extra ? ` — ${extra}` : ""}`}>
                → {what}{extra ? ` · ${extra}` : ""}
              </span>
              <button className="link-btn" onClick={() => void test(c)}>Test</button>
              {c.on && !hasSlots(c.phrase) && <button className="link-btn" onClick={() => run(c)}>Run</button>}
              {(c.origin === "mine" || c.origin === "auto") && <button className="link-btn" onClick={() => props.onEdit(c)}>Edit</button>}
              <button className="link-btn" onClick={() => void remove([c])}>Remove</button>
            </div>
          );
        }}
      />
      {err && <p className="small tone-warn">{err}</p>}
    </>
  );
}
