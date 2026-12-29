// Voice page home (Concept 3): the header with the big mic, the command box, the service chips, the last
// command and what is waiting for your OK. State lives in VoicePage; these only draw it.
import { createPortal } from "react-dom";
import { useTitleSlot } from "../companion/TitleSlot";
import type { FormEvent, ReactNode, RefObject } from "react";
import { CHIP_WORD, parseTimes, sheetTitle, VP_TILES, type Chip, type CommandRow, type SheetId } from "../../lib/voicePage";

export function VoiceHeader(props: { line: string; listening: string; live: boolean; onMic: () => void; action?: ReactNode }) {
  // Pill Tabs: on the Argus hub the title and the Calibrate button sit on the hub's title row.
  const { slot, checked } = useTitleSlot();
  return (
    <header className="ins-head vp-head">
      <button className={`vp-mic ${props.live ? "live" : ""}`} onClick={props.onMic} aria-label="Speak a command" title="Speak a command">🎙</button>
      {checked && !slot && <h1>Voice</h1>}
      {props.action && (slot ? createPortal(props.action, slot) : checked && <span className="vp-head-action">{props.action}</span>)}
      <p className="muted">{props.line}</p>
      <p className="vp-listen">
        <span className={`vp-bars ${props.live ? "on" : ""}`} aria-hidden><i /><i /><i /><i /><i /></span>
        {props.listening}
      </p>
    </header>
  );
}

export function CommandBox(props: { value: string; onChange: (v: string) => void; onRun: (text: string) => void; inputRef: RefObject<HTMLInputElement | null> }) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = props.value.trim();
    if (t) props.onRun(t);
  };
  return (
    <form className="ins-search vp-box" role="search" onSubmit={submit}>
      <span aria-hidden className="ins-search-ico">🔍</span>
      <input
        ref={props.inputRef}
        className="input"
        aria-label="Say or type a command"
        placeholder="Say or type a command, or search voice: “close notepad”, “wake word”, “Luna”…"
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
      />
      <kbd>Ctrl F</kbd>
      <button type="submit" className="btn btn-sm vp-run" disabled={!props.value.trim()}>▶ Run</button>
    </form>
  );
}

/** Under the box while typing: matching sections and commands (click a command to put it in the box). */
export function BoxResults(props: { sections: SheetId[]; rows: CommandRow[]; onSection: (s: SheetId) => void; onPick: (say: string) => void }) {
  if (!props.sections.length && !props.rows.length) return null;
  return (
    <div className="vp-results">
      {props.sections.map((s) => (
        <button key={s} className="chip" onClick={() => props.onSection(s)}>
          <span aria-hidden>{VP_TILES.find((t) => t.id === s)?.icon}</span> {sheetTitle(s)} →
        </button>
      ))}
      {props.rows.map((r) => (
        <button key={r.key} className="vp-result" onClick={() => props.onPick(r.say)}>
          <b>“{r.say}”</b> <span className="muted small">{r.does}</span>
        </button>
      ))}
    </div>
  );
}

export function ServiceChips(props: { chips: Chip[]; onSetup?: () => void }) {
  const down = props.chips.filter((c) => c.state === "down");
  return (
    <div className="vp-chips">
      {props.chips.map((c) => (
        <span key={c.key} className="vp-chip" data-state={c.state} title={`${c.name}: ${CHIP_WORD[c.state]}`}>
          <span className="vp-dot" aria-hidden />
          <b>{c.name}</b> <span className="mono">{c.where}</span>
        </span>
      ))}
      {/* New PC setup: a service that isn't running gets a way to install or start it. */}
      {down.length > 0 && props.onSetup && (
        <button className="link-btn small" onClick={props.onSetup} title={`${down.map((c) => c.name).join(", ")} not running`}>Set up what's missing →</button>
      )}
    </div>
  );
}

export function LastCommand(props: { heard: string; reply: string; times: string; onAgain: () => void }) {
  if (!props.heard) return null;
  const t = parseTimes(props.times);
  const ms = (label: string, v: number | null) => (v === null ? null : <span className="vp-t">{label} <b>{v} ms</b></span>);
  return (
    <section>
      <h3 className="ins-sec ins-center">Last command</h3>
      <div className="vp-card vp-last">
        <span aria-hidden className="vp-acc">🎙</span>
        <b className="vp-said">“{props.heard}”</b>
        {props.reply && <><span aria-hidden className="muted">→</span><span className="muted small vp-ell">{props.reply}</span></>}
        <span className="grow" />
        {ms("Heard", t.heard)}
        {ms("Understood", t.understood)}
        {ms("Done", t.done)}
        <button className="btn btn-sm" onClick={props.onAgain}>⟳ Again</button>
      </div>
    </section>
  );
}

export interface WaitItem { key: string; say: string; why: string; onOk: () => void; onNo: () => void }

export function WaitingList(props: { items: WaitItem[] }) {
  return (
    <section>
      <h3 className="ins-sec ins-center">Waiting for your OK</h3>
      {props.items.length ? (
        <div className="vp-card vp-wait">
          {props.items.map((i) => (
            <div key={i.key} className="vp-wait-row">
              <span aria-hidden className="tone-warn">✧</span>
              <b>{i.say}</b>
              <span className="muted small grow vp-ell">{i.why}</span>
              <button className="btn btn-sm btn-primary" onClick={i.onOk}>OK</button>
              <button className="btn btn-sm btn-ghost" onClick={i.onNo}>No</button>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted small ins-center">Nothing is waiting. Questions from voice control and commands Omnex suggests show up here.</p>
      )}
    </section>
  );
}
