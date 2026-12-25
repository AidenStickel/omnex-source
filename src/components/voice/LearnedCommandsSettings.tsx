// Settings → Voice control: the commands Omnex made for this computer (any number: search, switch the shown
// ones on or off, remove, export and import as a JSON file), the code folders to scan and the never-scan list.
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api, errorText } from "../../lib/api";
import { askYes } from "../../lib/ask";
import { VOICE_PREFS_CHANGED } from "../../lib/voice/engines";
import { describeLearnedStep, linesOf, parseScanPrefs, SCAN_KEY, VOICE_UPDATE_COMMANDS, type LearnedStore } from "../../lib/voice/learned";
import { exportLearned, importLearned, loadLearned, removeLearnedMany, setLearnedOnMany } from "../../lib/voice/learnedDb";
import { VirtualRows } from "./VirtualRows";

export function LearnedCommandsSettings() {
  const [store, setStore] = useState<LearnedStore | null>(null);
  const [roots, setRoots] = useState("");
  const [exclude, setExclude] = useState("");
  const [found, setFound] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => {
    void loadLearned().then(setStore).catch((e) => setErr(errorText(e)));
    void api
      .settingsAll()
      .then((raw) => {
        const p = parseScanPrefs(raw[SCAN_KEY]);
        setRoots(p.roots.join("\n"));
        setExclude(p.exclude.join("\n"));
      })
      .catch(() => {});
  };
  useEffect(() => {
    load();
    void invoke<string[]>("voice_scan_default_roots").then(setFound).catch(() => {});
    window.addEventListener(VOICE_PREFS_CHANGED, load);
    return () => window.removeEventListener(VOICE_PREFS_CHANGED, load);
  }, []);
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!store) return [];
    return words.length ? store.commands.filter((c) => words.every((w) => `${c.phrase} ${c.steps.map((s) => describeLearnedStep(s, store.targets)).join(" ")}`.toLowerCase().includes(w))) : store.commands;
  }, [store, q]);
  if (!store) return err ? <p className="small tone-warn">{err}</p> : null;

  const onCount = store.commands.filter((c) => c.on).length;
  const changed = () => window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
  const setOn = async (phrases: string[], on: boolean) => {
    const set = new Set(phrases);
    setStore({ ...store, commands: store.commands.map((c) => (set.has(c.phrase) ? { ...c, on } : c)) });
    await setLearnedOnMany(phrases, on).then(changed).catch((e) => setErr(errorText(e)));
  };
  const remove = async (phrases: string[]) => {
    if (phrases.length > 1 && !(await askYes(`Remove the ${phrases.length} commands shown? This can't be undone (a new scan can suggest them again).`))) return;
    const set = new Set(phrases);
    setStore({ ...store, commands: store.commands.filter((c) => !set.has(c.phrase)) });
    await removeLearnedMany(phrases).then(changed).catch((e) => setErr(errorText(e)));
  };
  const doExport = async () => {
    setErr(null);
    try {
      const path = await exportLearned();
      if (path) setMsg(`Saved ${store.commands.length} commands to ${path}.`);
    } catch (e) {
      setErr(errorText(e));
    }
  };
  const doImport = async () => {
    setErr(null);
    try {
      const r = await importLearned(store);
      if (!r) return;
      setStore(r.store);
      setMsg(r.added ? `Added ${r.added} command${r.added === 1 ? "" : "s"}, switched off. Turn on the ones you want.` : "Nothing new in that file.");
      if (r.added) changed();
    } catch (e) {
      setErr(errorText(e));
    }
  };
  const savePrefs = () => void api.settingsSet(SCAN_KEY, JSON.stringify({ roots: linesOf(roots), exclude: linesOf(exclude) })).catch((e) => setErr(errorText(e)));
  const phrases = shown.map((c) => c.phrase);

  return (
    <>
      <h4>Commands Omnex made for this computer</h4>
      <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button className="btn btn-sm" onClick={() => window.dispatchEvent(new CustomEvent(VOICE_UPDATE_COMMANDS))}>Update voice commands</button>
        <button className="btn btn-sm" disabled={!store.commands.length} onClick={() => void doExport()}>Export</button>
        <button className="btn btn-sm" onClick={() => void doImport()}>Import</button>
        <span className="muted small">Or say or type “update voice commands”. Free and private: plain code plus your local AI.</span>
      </div>
      <p className="small">
        <strong>{store.commands.length.toLocaleString()}</strong> command{store.commands.length === 1 ? "" : "s"} · {onCount.toLocaleString()} on · no limit
      </p>
      {store.commands.length ? (
        <>
          <div className="row" style={{ gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <input className="input" style={{ flex: "1 1 180px" }} placeholder="Search your commands…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search learned commands" />
            <span className="muted small">{shown.length.toLocaleString()} shown</span>
            <button className="btn btn-sm" disabled={!shown.length} onClick={() => void setOn(phrases, true)}>Turn shown on</button>
            <button className="btn btn-sm" disabled={!shown.length} onClick={() => void setOn(phrases, false)}>Turn shown off</button>
            <button className="btn btn-sm" disabled={!shown.length} onClick={() => void remove(phrases)}>Remove shown</button>
          </div>
          <VirtualRows
            count={shown.length}
            rowHeight={30}
            height={300}
            label="Learned voice commands"
            render={(i) => {
              const c = shown[i];
              const what = c.steps.map((s) => describeLearnedStep(s, store.targets)).join(", then ");
              return (
                <div className="row small" role="listitem" style={{ gap: 8, alignItems: "center", height: "100%" }}>
                  <label style={{ whiteSpace: "nowrap" }}>
                    <input type="checkbox" checked={c.on} onChange={(e) => void setOn([c.phrase], e.target.checked)} /> “{c.phrase}”
                  </label>
                  <span className="muted grow" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={what}>→ {what}</span>
                  <button className="link-btn" onClick={() => void remove([c.phrase])}>Remove</button>
                </div>
              );
            }}
          />
        </>
      ) : (
        <p className="muted small">None yet.</p>
      )}
      {msg && <p className="small">{msg}</p>}
      <details>
        <summary className="small">What to scan</summary>
        <label className="small">
          Code folders (one per line; empty = found automatically{found.length ? `: ${found.join(", ")}` : ""})
          <textarea className="input" rows={3} value={roots} onChange={(e) => setRoots(e.target.value)} onBlur={savePrefs} />
        </label>
        <label className="small">
          Never scan (one per line, any part of a name or path; EverBetter is always skipped)
          <textarea className="input" rows={3} value={exclude} onChange={(e) => setExclude(e.target.value)} onBlur={savePrefs} />
        </label>
      </details>
      {err && <p className="small tone-warn">{err}</p>}
    </>
  );
}
