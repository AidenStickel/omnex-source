// Settings → General: where the Voice control card used to be. Everything voice lives on the Voice page now.
import type { Page } from "../Sidebar";

export function VoiceMovedCard(props: { onNavigate: (p: Page) => void }) {
  return (
    <div className="card" id="voice-control">
      <h3>Voice control</h3>
      <p className="muted small">Voice settings moved to the Voice page: listening, voices, your commands, memory, activity and the voice test, all in one place.</p>
      <button className="btn btn-sm" onClick={() => props.onNavigate("voicecontrol")}>🎤 Open the Voice page</button>
    </div>
  );
}
