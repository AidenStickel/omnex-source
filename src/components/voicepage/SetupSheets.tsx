// Voice page sheets for setting voice control up: Create (your commands, the scanner, self-creating),
// Listening, Voices and Settings. The working parts are the existing voice settings card, shown in parts.
import { NAVIGATE } from "../../lib/api";
import { VOICE_UPDATE_COMMANDS } from "../../lib/voice/learned";
import { askFirstActions } from "../../lib/voicePage";
import { VoiceControlSettings } from "../VoiceControlSettings";
import { Coming, READY } from "./adapters";

export function CreateSheet() {
  return (
    <div className="vp-sheet-cols">
      <div className="vp-stack">
        {READY.customCommands ? null : (
          <Coming title="New command" from="customCommands">
            Fill in what you say (with {"{blanks}"} like “search youtube for {"{thing}"}”), what it does step by step (apps, windows, files, media, websites,
            Omnex actions, typing and keys), other ways to say it, a keyboard shortcut, a schedule or a trigger, then Test and Save.
          </Coming>
        )}
        <div className="card">
          <h4>Teach one by voice</h4>
          <p className="muted small">Say: “when I say work mode, open VS Code and open Chrome”. Each step still asks first if it would on its own.</p>
        </div>
        <div className="card">
          <h4>Update voice commands</h4>
          <p className="muted small">Scans this computer for apps, projects and folders and suggests commands for them. Free and private: plain code plus your local AI.</p>
          <button className="btn btn-primary btn-sm" onClick={() => window.dispatchEvent(new CustomEvent(VOICE_UPDATE_COMMANDS))}>⟳ Update voice commands</button>
        </div>
        {READY.customCommands ? null : (
          <Coming title="Omnex makes commands by itself" from="customCommands">
            From what you do often, what you say that fails, new apps and projects and your chats; on at once with a quiet note and a spoken mention; how often and with which AI are options.
          </Coming>
        )}
      </div>
      <div className="vp-stack">
        <VoiceControlSettings parts={["commands"]} />
      </div>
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
      </div>
      <div className="vp-stack">
        <VoiceControlSettings parts={["privacy"]} />
        <div className="card">
          <h4>Devices</h4>
          <p className="muted small">Voice settings and your commands stay on this PC. They don't sync to your other computers or your phone.</p>
        </div>
        {!READY.customCommands && <Coming title="Notifications and limits" from="customCommands">How Omnex tells you about new commands, and how many it may make.</Coming>}
      </div>
    </div>
  );
}
