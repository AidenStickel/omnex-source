// "Update voice commands": scan this computer, review what Omnex suggests, turn on what you want.
// Opened by saying or typing "update voice commands" (voice panel or a chat) or from Settings → Voice control.
// Every new thing gets a plain "open" command at once; the local AI then suggests more in the background
// (pause, resume, stop). The review is kept if the window closes or saving fails, so a long scan is never lost.
// Rust: src-tauri/src/voice_scan/; rules: lib/voice/learned.ts; loading and saving: lib/voice/learnedDb.ts.
import { useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api, errorText } from "../lib/api";
import { askYes } from "../lib/ask";
import { VOICE_PREFS_CHANGED } from "../lib/voice/engines";
import {
  addCandidates, applyReview, buildReview, cleanPhrase, diffScan, SCAN_FOUND, SCAN_PROGRESS,
  type Candidate, type LearnedStore, type ReviewItem, type ScanJob, type ScanReport, type ScanTarget,
} from "../lib/voice/learned";
import {
  bar, discardPending, etaText, getPending, jobActive, jobControl, jobResults, jobStatus, loadLearned, putPending, saveLearned, scanNow, type PendingReview,
} from "../lib/voice/learnedDb";
import { parseMacros, type Macro } from "../lib/voice/smart";
import { ReviewList } from "./voice/ReviewList";

const STATUS: Record<string, string> = { running: "Your local AI is suggesting more commands", paused: "Paused", stopped: "Stopped (suggestions so far are kept)", done: "Your local AI is done" };

export function VoiceCommandsReview(props: { onClose: () => void }) {
  const [prev, setPrev] = useState<LearnedStore | null>(null);
  const [report, setReport] = useState<ScanReport | null>(null);
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [job, setJob] = useState<ScanJob | null>(null);
  const [offer, setOffer] = useState<PendingReview | null>(null);
  const [scanning, setScanning] = useState(false);
  const [removeGone, setRemoveGone] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const started = useRef(Date.now());
  const at = useRef(Date.now());
  const macros = useRef<Macro[]>([]);
  const live = useRef({ report, prev, job });
  live.current = { report, prev, job };
  /** False once the review is saved and finished or thrown away: nothing more to keep. */
  const keep = useRef(true);

  const mergeFound = (found: Candidate[]) => {
    const { report: r, prev: p } = live.current;
    if (r && p && found.length) setItems((l) => addCandidates(l, found, r, p, macros.current));
  };

  const startScan = async (p: LearnedStore, more: boolean) => {
    setOffer(null);
    setReport(null);
    setErr(null);
    setScanning(true);
    started.current = Date.now();
    try {
      const r = await scanNow(Object.keys(p.targets), more);
      at.current = Date.now();
      keep.current = true;
      setReport(r);
      setJob(r.job ?? null);
      const first = buildReview(r, p, macros.current);
      live.current = { report: r, prev: p, job: r.job ?? null };
      setItems(r.job ? addCandidates(first, await jobResults().catch(() => []), r, p, macros.current) : first);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setScanning(false);
    }
  };

  const continueReview = async (pending: PendingReview, p: LearnedStore) => {
    setOffer(null);
    at.current = pending.at;
    setReport(pending.report);
    live.current = { report: pending.report, prev: p, job: null };
    const [j, found] = await Promise.all([jobStatus().catch(() => null), jobResults().catch(() => [])]);
    setJob(j);
    setItems(addCandidates(pending.items, found, pending.report, p, macros.current));
  };

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", esc);
    const unProgress = listen<ScanJob>(SCAN_PROGRESS, (e) => e.payload.stage === "ai" && setJob(e.payload));
    const unFound = listen<{ jobId: string; candidates: Candidate[] }>(SCAN_FOUND, (e) => {
      if (!live.current.job || live.current.job.id === e.payload.jobId) mergeFound(e.payload.candidates);
    });
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    void (async () => {
      try {
        const raw = await api.settingsAll().catch(() => ({}) as Record<string, string>);
        macros.current = parseMacros(raw["device.voice.macros"]);
        const p = await loadLearned();
        setPrev(p);
        const [pending, j] = await Promise.all([getPending().catch(() => null), jobStatus().catch(() => null)]);
        if (pending && (pending.items.some((i) => !i.deleted && !i.conflict) || jobActive(j))) setOffer(pending);
        else await startScan(p, false);
      } catch (e) {
        setErr(errorText(e));
      }
    })();
    return () => {
      window.removeEventListener("keydown", esc);
      window.clearInterval(tick);
      void unProgress.then((f) => f());
      void unFound.then((f) => f());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the review (and every change to it) so a closed window or a failed save loses nothing.
  useEffect(() => {
    if (!report || !keep.current) return;
    const t = window.setTimeout(() => void putPending({ v: 1, report, items, at: at.current }).catch(() => {}), 400);
    return () => window.clearTimeout(t);
  }, [report, items]);

  const usable = items.filter((i) => !i.deleted && !i.conflict);
  const last = useRef({ usable: 0, job, items });
  last.current = { usable: usable.length, job, items };
  // On close: keep the latest edits, or, with nothing left to review and the AI finished, forget the scan.
  useEffect(
    () => () => {
      const r = live.current.report;
      if (!keep.current || !r) return;
      if (!last.current.usable && !jobActive(last.current.job)) void discardPending(true).catch(() => {});
      else void putPending({ v: 1, report: r, items: last.current.items, at: at.current }).catch(() => {});
    },
    [],
  );
  const onCount = usable.filter((i) => i.on).length;
  const diff = useMemo(() => (prev && report ? diffScan(prev, report.targets) : null), [prev, report]);
  const gone = diff ? diff.removed.filter((t) => prev?.commands.some((c) => c.targets.includes(t.id))) : [];
  const targets = useMemo<Record<string, ScanTarget>>(() => Object.fromEntries((report?.targets ?? []).map((t) => [t.id, t])), [report]);

  const save = async () => {
    if (!prev || !report) return;
    setErr(null);
    try {
      const next = applyReview(prev, report, items, { removeGone });
      await saveLearned(next);
      window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
      const have = new Set(next.commands.map((c) => c.phrase));
      setPrev(next);
      live.current = { ...live.current, prev: next };
      setItems((l) => l.filter((i) => i.deleted || i.conflict || !have.has(cleanPhrase(i.phrase))));
      setSaved(onCount);
      if (!jobActive(job)) {
        keep.current = false;
        await discardPending(true).catch(() => {});
      }
    } catch (e) {
      setErr(`Couldn't save: ${errorText(e)}. Your review is kept; try again.`);
    }
  };

  const discard = async () => {
    if (!(await askYes("Forget this scan's suggestions? Commands you already saved stay."))) return;
    keep.current = false;
    await discardPending(true).catch(() => {});
    props.onClose();
  };

  const control = async (action: "pause" | "resume" | "stop") => {
    try {
      const j = await jobControl(action);
      if (j) setJob(j);
    } catch (e) {
      setErr(errorText(e));
    }
  };

  const rescan = async (more: boolean) => {
    if (!prev) return;
    if (usable.some((i) => i.on) && !(await askYes("Scan again? The suggestions you haven't saved are replaced."))) return;
    await startScan(prev, more);
  };

  const elapsed = Math.round((now - started.current) / 1000);
  const aiLine = job && (
    <div className="small" style={{ margin: "6px 0" }}>
      <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ fontFamily: "monospace" }}>{bar(job.done, job.total)}</span>
        <span className="grow">
          {STATUS[job.status] ?? job.status}: {job.done}/{job.total} batches ({job.things} things) · {job.found} suggestions{job.status === "running" && etaText(job.etaMs) ? ` · ${etaText(job.etaMs)}` : ""}
        </span>
        {job.status === "running" && <button className="btn btn-sm" onClick={() => void control("pause")}>Pause</button>}
        {job.status === "paused" && <button className="btn btn-sm" onClick={() => void control("resume")}>Resume</button>}
        {jobActive(job) && <button className="btn btn-sm" onClick={() => void control("stop")}>Stop</button>}
      </div>
      {job.note && <p className="small tone-warn">{job.note}</p>}
    </div>
  );

  return (
    <div className="modal-backdrop ho-backdrop" role="dialog" aria-modal="true" aria-label="Update voice commands" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="ho-dialog" style={{ maxWidth: 820, width: "94vw", maxHeight: "90vh", display: "flex", flexDirection: "column" }}>
        <div className="row ho-head">
          <div className="grow">
            <h2>Update voice commands</h2>
            <p className="muted small">Omnex lists your apps, projects and folders (names only, never what's inside files) and your local AI suggests commands. Nothing is used until you turn it on.</p>
          </div>
          <button className="btn btn-ghost" onClick={props.onClose} aria-label="Close">✕</button>
        </div>

        {err && <p className="small tone-warn">{err}</p>}

        {offer && prev && (
          <div style={{ padding: "12px 0" }}>
            <p>You have a review from {new Date(offer.at).toLocaleString()} with {offer.items.filter((i) => !i.deleted).length} suggestions that aren't saved yet.</p>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn btn-primary" onClick={() => void continueReview(offer, prev)}>Continue that review</button>
              <button className="btn" onClick={() => void startScan(prev, false)}>Scan again</button>
            </div>
          </div>
        )}

        {scanning && (
          <div className="small" style={{ padding: "12px 0" }}>
            <div style={{ fontFamily: "monospace" }}>{bar(Math.min(elapsed, 20), 20)}</div>
            <p className="muted">Scanning apps, projects and folders… {elapsed}s</p>
          </div>
        )}

        {report && !scanning && (
          <>
            {saved !== null && (
              <div className="row small" style={{ gap: 8, alignItems: "center", padding: "6px 0" }}>
                <span className="grow">Saved. {saved ? `${saved} new command${saved === 1 ? " is" : "s are"} ready to use.` : "Nothing new was turned on."} Say “help” to see them.{jobActive(job) ? " New suggestions keep showing up here." : ""}</span>
                {!jobActive(job) && !usable.length && <button className="btn btn-primary" onClick={props.onClose}>Done</button>}
              </div>
            )}
            <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <strong className="grow">{usable.length ? `${usable.length} suggested command${usable.length === 1 ? "" : "s"} to review` : jobActive(job) ? "Waiting for suggestions…" : "No new commands. Everything is up to date."}</strong>
              <button className="btn btn-sm" onClick={() => void rescan(false)}>Scan again</button>
              {report.outOfBudget && <button className="btn btn-sm" onClick={() => void rescan(true)}>Include more</button>}
            </div>
            <p className="muted small">
              {report.ai ? `Suggestions by ${report.ai} (on this computer).` : ""} Scanned {report.targets.length} things in {Math.round(report.tookMs / 100) / 10}s.
              {report.roots.length ? ` Code folders: ${report.roots.join(", ")}.` : " No code folders found; add them in Settings → Voice control."}
            </p>
            {report.note && <p className="small tone-warn">{report.note}</p>}
            {aiLine}
            {diff && diff.renamed.length > 0 && <p className="small muted">Renamed: {diff.renamed.map((r) => `${r.from.name} → ${r.to.name}`).join(", ")}</p>}

            {items.some((i) => !i.deleted) && <ReviewList items={items} setItems={setItems} targets={targets} />}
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

            <div className="row" style={{ gap: 8, marginTop: 10, alignItems: "center" }}>
              <button className="btn btn-primary" disabled={!usable.length && !gone.length} onClick={() => void save()}>{onCount ? `Save and turn on ${onCount}` : "Save"}</button>
              <button className="btn" onClick={props.onClose}>Close (keep for later)</button>
              <button className="btn btn-ghost" onClick={() => void discard()}>Discard</button>
              <span className="muted small grow">Turned-off commands are kept (off) so they aren't suggested again. Deleted ones aren't saved.</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
