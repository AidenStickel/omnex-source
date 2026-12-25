// "Update voice commands": scan this computer, review what Omnex suggests, turn on what you want.
// Opened by saying or typing "update voice commands" (voice panel or a chat) or from Settings → Voice control.
// The scan and the local-AI suggestions run in src-tauri/src/voice_scan.rs; the rules are in lib/voice/learned.ts.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { api, errorText } from "../lib/api";
import { VOICE_PREFS_CHANGED } from "../lib/voice/engines";
import {
  applyReview, buildReview, describeLearnedStep, diffScan, LEARNED_KEY, linesOf, parseLearned, parseScanPrefs, removeLearned, SCAN_KEY, SCAN_PROGRESS,
  setLearnedOn, VOICE_UPDATE_COMMANDS, type LearnedStore, type ReviewItem, type ScanDiff, type ScanReport, type ScanTarget,
} from "../lib/voice/learned";
import { parseMacros } from "../lib/voice/smart";

const GROUPS: [string, string][] = [["app", "Apps"], ["project", "Projects"], ["folder", "Folders"], ["omnex", "Omnex"], ["group", "Groups of apps"]];

const bar = (done: number, total: number, width = 20) => {
  const n = total > 0 ? Math.round((done / total) * width) : 0;
  return `${"█".repeat(n)}${"░".repeat(width - n)}`;
};

/** Listens for "update voice commands" and shows the review. Mounted once in App. */
export function VoiceCommandsReviewHost() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener(VOICE_UPDATE_COMMANDS, on);
    return () => window.removeEventListener(VOICE_UPDATE_COMMANDS, on);
  }, []);
  return open ? <VoiceCommandsReview onClose={() => setOpen(false)} /> : null;
}

export function VoiceCommandsReview(props: { onClose: () => void }) {
  const [prev, setPrev] = useState<LearnedStore | null>(null);
  const [report, setReport] = useState<ScanReport | null>(null);
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [diff, setDiff] = useState<ScanDiff | null>(null);
  const [removeGone, setRemoveGone] = useState(true);
  const [progress, setProgress] = useState<{ stage: string; done: number; total: number }>({ stage: "scan", done: 0, total: 1 });
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const started = useRef(Date.now());
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", esc);
    const un = listen<{ stage: string; done: number; total: number }>(SCAN_PROGRESS, (e) => setProgress(e.payload));
    const tick = window.setInterval(() => setNow(Date.now()), 500);
    void api
      .settingsAll()
      .then(async (raw) => {
        const p = parseLearned(raw[LEARNED_KEY]);
        setPrev(p);
        const r = await invoke<ScanReport>("voice_commands_scan", { known: Object.keys(p.targets), useAi: true });
        setReport(r);
        setDiff(diffScan(p, r.targets));
        setItems(buildReview(r, p, parseMacros(raw["device.voice.macros"])));
      })
      .catch((e) => setErr(errorText(e)))
      .finally(() => window.clearInterval(tick));
    return () => {
      window.removeEventListener("keydown", esc);
      window.clearInterval(tick);
      void un.then((f) => f());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const patch = (key: string, p: Partial<ReviewItem>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...p } : i)));
  const usable = items.filter((i) => !i.deleted && !i.conflict);
  const onCount = usable.filter((i) => i.on).length;
  const gone = diff ? diff.removed.filter((t) => prev?.commands.some((c) => c.targets.includes(t.id))) : [];
  const targets: Record<string, ScanTarget> = Object.fromEntries((report?.targets ?? []).map((t) => [t.id, t]));

  const save = async () => {
    if (!prev || !report) return;
    setErr(null);
    try {
      const next = applyReview(prev, report, items, { removeGone });
      await api.settingsSet(LEARNED_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
      setSaved(true);
    } catch (e) {
      setErr(errorText(e));
    }
  };

  // Rough time left: the scan takes seconds; each AI batch about as long as the ones before it.
  const elapsed = Math.round((now - started.current) / 1000);
  const eta = progress.stage === "ai" && progress.done > 0 ? Math.max(1, Math.round((elapsed / progress.done) * (progress.total - progress.done))) : null;

  return (
    <div className="modal-backdrop ho-backdrop" role="dialog" aria-modal="true" aria-label="Update voice commands" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="ho-dialog" style={{ maxWidth: 760, width: "92vw", maxHeight: "86vh", display: "flex", flexDirection: "column" }}>
        <div className="row ho-head">
          <div className="grow">
            <h2>Update voice commands</h2>
            <p className="muted small">Omnex lists your apps, projects and folders (names only, never what's inside files) and your local AI suggests commands. Nothing is used until you turn it on.</p>
          </div>
          <button className="btn btn-ghost" onClick={props.onClose} aria-label="Close">✕</button>
        </div>

        {err && <p className="small tone-warn">{err}</p>}

        {!report && !err && (
          <div className="small" style={{ padding: "12px 0" }}>
            <div style={{ fontFamily: "monospace" }}>
              {bar(progress.stage === "ai" ? progress.done : 0, progress.stage === "ai" ? progress.total : 1)}{" "}
              {progress.stage === "ai" ? `${progress.done}/${progress.total} batches` : ""}
            </div>
            <p className="muted">
              {progress.stage === "ai" ? "Your local AI is suggesting commands…" : "Scanning apps, projects and folders…"} {elapsed}s
              {eta !== null ? ` · about ${eta}s left` : ""}
            </p>
          </div>
        )}

        {report && saved && (
          <div style={{ padding: "12px 0" }}>
            <p>Saved. {onCount ? `${onCount} new command${onCount === 1 ? " is" : "s are"} ready to use.` : "Nothing new was turned on."} Say “help” to see them.</p>
            <button className="btn btn-primary" onClick={props.onClose}>Done</button>
          </div>
        )}

        {report && !saved && (
          <>
            <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <strong className="grow">{usable.length ? `Found ${usable.length} new command${usable.length === 1 ? "" : "s"}` : "No new commands. Everything is up to date."}</strong>
              {usable.length > 0 && (
                <>
                  <button className="btn btn-sm" onClick={() => setItems((l) => l.map((i) => (i.conflict || i.deleted ? i : { ...i, on: true })))}>Turn all on</button>
                  <button className="btn btn-sm" onClick={() => setItems((l) => l.map((i) => ({ ...i, on: false })))}>Turn all off</button>
                </>
              )}
            </div>
            <p className="muted small">
              {report.ai ? `Suggestions by ${report.ai} (on this computer).` : ""} Scanned {report.targets.length} things in {Math.round(report.tookMs / 100) / 10}s.
              {report.roots.length ? ` Code folders: ${report.roots.join(", ")}.` : " No code folders found; add them in Settings → Voice control."}
            </p>
            {report.note && <p className="small tone-warn">{report.note}</p>}
            {diff && diff.renamed.length > 0 && <p className="small muted">Renamed: {diff.renamed.map((r) => `${r.from.name} → ${r.to.name}`).join(", ")}</p>}

            <div style={{ overflowY: "auto", flex: 1, minHeight: 120 }}>
              {GROUPS.map(([kind, label]) => {
                const list = items.filter((i) => !i.deleted && i.kind === kind);
                if (!list.length) return null;
                return (
                  <section key={kind}>
                    <h4>{label} ({list.length})</h4>
                    {list.map((i) => (
                      <div key={i.key} className="row small" style={{ gap: 8, alignItems: "center", padding: "3px 0" }}>
                        <input type="checkbox" checked={i.on} disabled={!!i.conflict} onChange={(e) => patch(i.key, { on: e.target.checked })} aria-label={`Use “${i.phrase}”`} />
                        <input className="input" style={{ width: 220 }} value={i.phrase} onChange={(e) => patch(i.key, { phrase: e.target.value })} aria-label="Phrase" disabled={!!i.conflict} />
                        <span className="grow muted" title={i.steps.map((s) => describeLearnedStep(s, targets)).join(", then ")}>
                          {i.steps.map((s) => describeLearnedStep(s, targets)).join(", then ")}
                          {i.source === "ai" ? " · AI" : ""}
                          {i.renamedFrom ? ` · was ${i.renamedFrom}` : ""}
                          {i.conflict ? <span className="tone-warn"> · {i.conflict}</span> : null}
                        </span>
                        <button className="link-btn" onClick={() => patch(i.key, { deleted: true, on: false })} aria-label={`Delete “${i.phrase}”`}>Delete</button>
                      </div>
                    ))}
                  </section>
                );
              })}
              {gone.length > 0 && (
                <section>
                  <h4>Gone from this computer ({gone.length})</h4>
                  <p className="small muted">{gone.map((t) => t.name).join(", ")}</p>
                  <label className="row toggle small">
                    <input type="checkbox" checked={removeGone} onChange={(e) => setRemoveGone(e.target.checked)} />
                    <span>Remove their commands</span>
                  </label>
                </section>
              )}
            </div>

            <div className="row" style={{ gap: 8, marginTop: 10 }}>
              <button className="btn btn-primary" onClick={() => void save()}>{onCount ? `Save and turn on ${onCount}` : "Save"}</button>
              <button className="btn" onClick={props.onClose}>Cancel</button>
              <span className="muted small grow">Turned-off commands are kept (off) so they aren't suggested again. Deleted ones aren't saved.</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Settings → Voice control: the commands Omnex made, the code folders to scan and the never-scan list. */
export function LearnedCommandsSettings() {
  const [store, setStore] = useState<LearnedStore | null>(null);
  const [roots, setRoots] = useState("");
  const [exclude, setExclude] = useState("");
  const [found, setFound] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const load = () =>
    void api.settingsAll().then((raw) => {
      setStore(parseLearned(raw[LEARNED_KEY]));
      const p = parseScanPrefs(raw[SCAN_KEY]);
      setRoots(p.roots.join("\n"));
      setExclude(p.exclude.join("\n"));
    }).catch((e) => setErr(errorText(e)));
  useEffect(() => {
    load();
    void invoke<string[]>("voice_scan_default_roots").then(setFound).catch(() => {});
    window.addEventListener(VOICE_PREFS_CHANGED, load);
    return () => window.removeEventListener(VOICE_PREFS_CHANGED, load);
  }, []);
  if (!store) return null;

  const put = async (next: LearnedStore) => {
    setStore(next);
    await api.settingsSet(LEARNED_KEY, JSON.stringify(next)).catch((e) => setErr(errorText(e)));
    window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
  };
  const savePrefs = () => void api.settingsSet(SCAN_KEY, JSON.stringify({ roots: linesOf(roots), exclude: linesOf(exclude) })).catch((e) => setErr(errorText(e)));

  return (
    <>
      <h4>Commands Omnex made for this computer</h4>
      <div className="row" style={{ gap: 8, alignItems: "center" }}>
        <button className="btn btn-sm" onClick={() => window.dispatchEvent(new CustomEvent(VOICE_UPDATE_COMMANDS))}>Update voice commands</button>
        <span className="muted small">Or say or type “update voice commands”. Free and private: plain code plus your local AI.</span>
      </div>
      {store.commands.length ? (
        <ul className="small">
          {store.commands.map((c) => (
            <li key={c.phrase}>
              <label>
                <input type="checkbox" checked={c.on} onChange={(e) => void put(setLearnedOn(store, c.phrase, e.target.checked))} /> “{c.phrase}”
              </label>{" "}
              <span className="muted">→ {c.steps.map((s) => describeLearnedStep(s, store.targets)).join(", then ")}</span>{" "}
              <button className="link-btn" onClick={() => void put(removeLearned(store, c.phrase))}>Remove</button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">None yet.</p>
      )}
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
