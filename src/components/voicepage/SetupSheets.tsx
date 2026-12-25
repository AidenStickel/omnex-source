// Voice page sheets for setting voice control up: Create (the custom-command editor, the scanner, every
// command and self-creating), Listening, Voices and Settings. The voice settings card is shown in parts.
import { QuietHours } from "./extras/QuietHours";
import { lazy, Suspense } from "react";
import { NAVIGATE } from "../../lib/api";
import { openServer } from "../../lib/server";
import { VOICE_UPDATE_COMMANDS, type LearnedCommand, type LearnedStore } from "../../lib/voice/learned";
import type { Macro } from "../../lib/voice/smart";
import { askFirstActions } from "../../lib/voicePage";
import { VoiceControlSettings } from "../VoiceControlSettings";
import { Coming, READY, VoiceControl3 } from "./adapters";

const CustomCommandEditor = lazy(() => import("../voice/CustomCommandEditor").then((m) => ({ default: m.CustomCommandEditor })));

/** The editor (new or editing), how to teach one by voice, the scanner, and every command with Omnex's own settings. */
export function CreateSheet(props: { store: LearnedStore; macros: Macro[]; editing: LearnedCommand | "new" | null; onEdit: (c: LearnedCommand | "new" | null) => void; onSaved: (s: LearnedStore) => void }) {
  return (
    <div className="vp-stack vp-create">
      {props.editing ? (
        <Suspense fallback={<p className="muted small">Loading…</p>}>
          <CustomCommandEditor store={props.store} macros={props.macros} editing={props.editing === "new" ? null : props.editing} onSaved={props.onSaved} onClose={() => props.onEdit(null)} />
        </Suspense>
      ) : (
        <div className="card row vp-create-new">
          <span className="grow small"><b>New command:</b> what you'll say (with {"{blanks}"} like “search youtube for {"{thing}"}”) and what it should do; Omnex turns it into steps you can edit, test and save.</span>
          <button className="btn btn-primary btn-sm" onClick={() => props.onEdit("new")}>＋ New command</button>
        </div>
      )}
      <div className="vp-sheet-cols">
        <div className="card">
          <h4>Teach one by voice</h4>
          <p className="muted small">Say: “when I say work mode, open VS Code and open Chrome”. Each step still asks first if it would on its own.</p>
        </div>
        <div className="card">
          <h4>Update voice commands</h4>
          <p className="muted small">Scans this computer for apps, projects and folders and suggests commands for them. Free and private: plain code plus your home AI.</p>
          <button className="btn btn-sm" onClick={() => window.dispatchEvent(new CustomEvent(VOICE_UPDATE_COMMANDS))}>⟳ Update voice commands</button>
        </div>
      </div>
      <VoiceControlSettings parts={["commands"]} />
    </div>
  );
}

export function ListeningSheet() {
  return (
    <div className="vp-sheet-cols">
      <div className="vp-stack">
        <VoiceControlSettings parts={["listening"]} />
      </div>
      <div className="vp-stack">
        {!READY.voiceControl3 && <Coming title="Speech model" from="voiceControl3">Pick the speech model and where it runs (GPU or CPU).</Coming>}
        {!READY.voiceControl3 && <Coming title="Wake word sensitivity and noise cleanup" from="voiceControl3" />}
        {!READY.voiceControl3 && <Coming title="Learn my voice" from="voiceControl3">Read a few lines so Omnex hears you better.</Coming>}
        {!READY.voiceControl3 && <Coming title="Talk over replies and feedback sounds" from="voiceControl3">Barge-in, follow-up window length and the listening sounds.</Coming>}
        {READY.voiceControl3 && <VoiceControl3 parts={["hearing", "record"]} />}
      </div>
    </div>
  );
}

export function VoicesSheet() {
  const studio = () => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "voice" }));
  return (
    <div className="vp-stack vp-narrow">
      <div className="row vp-studio">
        <span className="muted small grow">Design new voices, clone a voice and voice whole scripts in Voice Studio.</span>
        <button className="btn btn-sm" onClick={studio}>🎙 Open Voice Studio →</button>
      </div>
      <VoiceControlSettings parts={["voices"]} />
    </div>
  );
}

export function SettingsSheet() {
  const risky = askFirstActions();
  return (
    <div className="vp-sheet-cols">
      <div className="vp-stack">
        <div className="card">
          <h4>Asks first</h4>
          <p className="muted small">These built-in commands wait for a spoken or clicked “confirm”: always, or when what they touch is risky.</p>
          <ul className="vp-risky small">
            {risky.map((a) => (
              <li key={a.id}><b>{a.always ? "Always" : "When risky"}</b> <span className="muted">· {a.describe}</span></li>
            ))}
          </ul>
        </div>
        {!READY.voiceControl3 && <Coming title="Your own ask-first list" from="voiceControl3">Add or remove actions that ask first.</Coming>}
        {READY.voiceControl3 && <VoiceControl3 parts={["ask"]} />}
      </div>
      <div className="vp-stack">
        <QuietHours />
        <VoiceControlSettings parts={["privacy"]} />
        <div className="card">
          <h4>Devices</h4>
          <p className="muted small">Voice settings and your commands stay on this PC. They don't sync to your other computers.</p>
          <p className="muted small">Your phone can say “Hey Omnex” and send commands to this PC: pair it with a 6-digit code under Server → Devices.</p>
          <button className="btn btn-sm" onClick={() => openServer("devices")}>📱 Pair a phone →</button>
        </div>
        <div className="card">
          <h4>Commands Omnex makes</h4>
          <p className="muted small">Safe ones turn on with a quiet note in the Inbox and the voice panel, said once; risky ones wait for your OK on this page. How often it looks and which AI it uses: Create → Omnex making commands by itself. There is no limit on how many commands you have.</p>
        </div>
      </div>
    </div>
  );
}
