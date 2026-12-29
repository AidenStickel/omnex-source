// Voice page sheets about what voice control knows and did: Memory, Activity and Test my voice.
// Today's real parts: your routines (custom commands), this session's activity with Undo, the last
// command's speed and "listen now". The rest arrives with Voice control 3 (see adapters.tsx).
import type { VoiceUi } from "../../lib/voice/controller";
import { VOICE_LISTEN } from "../../lib/voice/events";
import type { Macro } from "../../lib/voice/smart";
import { parseTimes } from "../../lib/voicePage";
import { Coming, READY, VoiceControl3 } from "./adapters";
import { TeachCard } from "./TeachCard";
import { lazy, Suspense } from "react";

/** Voice extras: the brain view and the self-improve autopilot switch (loaded when Memory opens). */
const BrainView = lazy(() => import("./extras/BrainView"));
const AutopilotCard = lazy(() => import("./extras/AutopilotCard"));

export function MemorySheet(props: { macros: Macro[] }) {
  return (
    <div className="vp-sheet-cols">
      <div className="vp-stack">
        <div className="card">
          <h4>Routines</h4>
          {props.macros.length ? (
            <ul className="small">
              {props.macros.map((m) => <li key={m.phrase}>“{m.phrase}” <span className="muted">→ {m.commands.join(", then ")}</span></li>)}
            </ul>
          ) : (
            <p className="muted small">None yet. Say “when I say game time, open Godot and open Discord”.</p>
          )}
        </div>
      </div>
      <div className="vp-stack">
        {!READY.voiceControl3 && <Coming title="Facts and favorites" from="voiceControl3">Things you tell Omnex to remember (“my main project is RovePlay”) and your usual app for each kind of thing.</Coming>}
        {!READY.voiceControl3 && <Coming title="Corrections" from="voiceControl3">When Omnex hears a word wrong and you fix it, it remembers the fix.</Coming>}
        {READY.voiceControl3 && <Suspense fallback={null}><AutopilotCard /></Suspense>}
        {READY.voiceControl3 && <TeachCard />}
        {READY.voiceControl3 && <Suspense fallback={null}><BrainView /></Suspense>}
        {READY.voiceControl3 && <VoiceControl3 parts={["learned"]} />}
      </div>
    </div>
  );
}

export function ActivitySheet(props: { ui: VoiceUi; onUndo?: (id: number) => void }) {
  const t = parseTimes(props.ui.times);
  return (
    <div className="vp-sheet-cols">
      <div className="vp-stack">
        <div className="card">
          <h4>This session</h4>
          {props.ui.log.length ? (
            <ul className="vp-log small">
              {props.ui.log.map((e) => (
                <li key={e.id}>
                  <span className="grow">{e.text}</span>
                  {e.undo && props.onUndo && <button className="link-btn" onClick={() => props.onUndo?.(e.id)}>Undo</button>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">Nothing yet. What voice control does on this computer and in Omnex shows up here, newest first.</p>
          )}
        </div>
        <div className="card">
          <h4>Last command's speed</h4>
          {props.ui.times ? (
            <p className="small">Heard {t.heard ?? "—"} ms · understood {t.understood ?? "—"} ms · done {t.done ?? "—"} ms</p>
          ) : (
            <p className="muted small">No command yet.</p>
          )}
        </div>
      </div>
      <div className="vp-stack">
        {!READY.voiceControl3 && <Coming title="History" from="voiceControl3">Every command with what was heard, what Omnex did and how long it took.</Coming>}
        {!READY.voiceControl3 && <Coming title="Mistake log" from="voiceControl3">Commands that failed or were misheard, with a Teach button.</Coming>}
        {!READY.voiceControl3 && <Coming title="Speed and accuracy" from="voiceControl3">The last 7 days: fastest, slowest and how often Omnex got it right.</Coming>}
        {READY.voiceControl3 && <VoiceControl3 parts={["history", "speed"]} />}
      </div>
    </div>
  );
}

export function TestSheet(props: { enabled: boolean }) {
  return (
    <div className="vp-stack vp-narrow">
      {!READY.voiceControl3 && (
        <Coming title="The 2-minute voice test" from="voiceControl3">
          Read a short list of commands in your own voice; Omnex scores how well it heard and understood each one and suggests fixes.
        </Coming>
      )}
      {READY.voiceControl3 && <VoiceControl3 parts={["test"]} />}
      <div className="card">
        <h4>Try one command now</h4>
        <p className="muted small">Speak one command and watch the voice panel show what was heard and how long each step took.</p>
        <button className="btn btn-primary btn-sm" disabled={!props.enabled} onClick={() => window.dispatchEvent(new Event(VOICE_LISTEN))}>🎙 Listen now</button>
        {!props.enabled && <p className="muted small">Turn on voice control under Listening first.</p>}
      </div>
    </div>
  );
}
