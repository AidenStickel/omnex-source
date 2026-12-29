// Settings → Voice control: every voice command made for this computer (by the scan, by you, by Omnex), any
// number of them: groups, search, switch, remove, test, export and import as a JSON file; making your own
// command; Omnex making commands by itself; the code folders to scan and the never-scan list.
// Self-contained so the Voice page can host it later.
import { lazy, Suspense, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api, errorText } from "../../lib/api";
import { VOICE_PREFS_CHANGED } from "../../lib/voice/engines";
import { linesOf, parseScanPrefs, SCAN_KEY, VOICE_UPDATE_COMMANDS, type LearnedCommand, type LearnedStore } from "../../lib/voice/learned";
import { exportLearned, importLearned, loadLearned } from "../../lib/voice/learnedDb";
import { parseMacros, type Macro } from "../../lib/voice/smart";
import { AutoCommandsSettings } from "./AutoCommandsSettings";
import { CommandsList } from "./CommandsList";

const CustomCommandEditor = lazy(() => import("./CustomCommandEditor").then((m) => ({ default: m.CustomCommandEditor })));

export function LearnedCommandsSettings() {
  const [store, setStore] = useState<LearnedStore | null>(null);
  const [macros, setMacros] = useState<Macro[]>([]);
  const [roots, setRoots] = useState("");
  const [exclude, setExclude] = useState("");
  const [found, setFound] = useState<string[]>([]);
  const [editing, setEditing] = useState<LearnedCommand | "new" | null>(null);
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
        setMacros(parseMacros(raw["device.voice.macros"]));
      })
      .catch(() => {});
  };
  useEffect(() => {
    load();
    void invoke<string[]>("voice_scan_default_roots").then(setFound).catch(() => {});
    window.addEventListener(VOICE_PREFS_CHANGED, load);
    return () => window.removeEventListener(VOICE_PREFS_CHANGED, load);
  }, []);
  if (!store) return err ? <p className="small tone-warn">{err}</p> : null;

  const onCount = store.commands.filter((c) => c.on).length;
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
      if (r.added) window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
    } catch (e) {
      setErr(errorText(e));
    }
  };
  const savePrefs = () => void api.settingsSet(SCAN_KEY, JSON.stringify({ roots: linesOf(roots), exclude: linesOf(exclude) })).catch((e) => setErr(errorText(e)));

  return (
    <>
      <h4>Voice commands for this computer</h4>
      <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button className="btn btn-sm btn-primary" onClick={() => setEditing("new")}>New command</button>
        <button className="btn btn-sm" onClick={() => window.dispatchEvent(new CustomEvent(VOICE_UPDATE_COMMANDS))}>Update voice commands</button>
        <button className="btn btn-sm" disabled={!store.commands.length} onClick={() => void doExport()}>Export</button>
        <button className="btn btn-sm" onClick={() => void doImport()}>Import</button>
        <span className="muted small">Or say “update voice commands”. Free and private: plain code plus your home AI. This PC only.</span>
      </div>
      <p className="small">
        <strong>{store.commands.length.toLocaleString()}</strong> command{store.commands.length === 1 ? "" : "s"} · {onCount.toLocaleString()} on · no limit
      </p>
      {editing && (
        <Suspense fallback={<p className="muted small">Loading…</p>}>
          <CustomCommandEditor store={store} macros={macros} editing={editing === "new" ? null : editing} onSaved={(s) => { setStore(s); setMsg("Saved."); }} onClose={() => setEditing(null)} />
        </Suspense>
      )}
      {store.commands.length ? <CommandsList store={store} setStore={setStore} onEdit={(c) => setEditing(c)} /> : <p className="muted small">None yet. Press “New command”, or “Update voice commands” to find your apps and projects.</p>}
      {msg && <p className="small">{msg}</p>}
      <AutoCommandsSettings />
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
