// Companion window: the mic button beside the companion (owner, 2026-12-28). It always shows whether the microphone
// is on or muted; one click mutes, one click brings the wake phrase back. The main window does it (mainBridge.ts,
// voice/v3/mute.ts). `cw-solid` lets it take clicks in the click-through window. Hidden while voice control is off.
import { useEffect, useState } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { CMD_EVENT, VOICE_EVENT, type VoicePayload } from "../lib/companion/events";
import "./micButton.css";

export type MicVoice = Pick<VoicePayload, "muted" | "voiceOn">;

export function MicButton(props: { voice: MicVoice | null; x: number; y: number; send: (op: "mute" | "unmute") => void }) {
  const { voice, x, y, send } = props;
  if (!voice?.voiceOn) return null;
  const off = voice.muted;
  return (
    <button
      type="button"
      className={"cw-mic cw-solid" + (off ? " cw-mic-off" : "")}
      style={{ left: x, top: y }}
      aria-pressed={off}
      aria-label={off ? "Unmute the microphone" : "Mute the microphone"}
      title={off ? "The microphone is muted. Click to turn it on" : "The microphone is on. Click to mute"}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => send(off ? "unmute" : "mute")}
    >
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
        {off && <path d="M4 3l16 18" />}
      </svg>
      {off && <span>Muted</span>}
    </button>
  );
}

/** Where the button's middle goes: the lower right of the companion, inside the window. */
export function micSpot(d: { w: number; h: number; stage: number; size: number; holo: boolean }): { x: number; y: number } {
  const cx = d.w / 2;
  const cy = d.h - d.stage / 2;
  const r = (d.holo ? d.size : d.stage) / 2;
  return { x: Math.round(Math.min(d.w - 40, cx + r * 0.74)), y: Math.round(Math.min(d.h - 18, cy + r * 0.74)) };
}

export function MicDock(props: { w: number; h: number; stage: number; size: number; holo: boolean }) {
  const [voice, setVoice] = useState<MicVoice | null>(null);
  useEffect(() => {
    const un = listen<VoicePayload>(VOICE_EVENT, (e) => {
      const { muted, voiceOn } = e.payload;
      setVoice((v) => (v && v.muted === !!muted && v.voiceOn === !!voiceOn ? v : { muted: !!muted, voiceOn: !!voiceOn }));
    });
    // Ask for the state now: nothing changes while it is muted, so no event would come.
    void un.then(() => emit(CMD_EVENT, { op: "hello" })).catch(() => {});
    return () => void un.then((f) => f()).catch(() => {});
  }, []);
  const { x, y } = micSpot(props);
  return <MicButton voice={voice} x={x} y={y} send={(op) => void emit(CMD_EVENT, { op }).catch(() => {})} />;
}
