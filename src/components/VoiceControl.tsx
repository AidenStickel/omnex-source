// Voice control ("like a Jarvis"): the always-visible microphone indicator, the mic button and the panel
// with what was heard and what Omnex will do. The work happens in lib/voice/controller.ts.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { api } from "../lib/api";
import { useSettings } from "../lib/settings";
import { ACTIONS } from "../lib/voice/commands";
import { VoiceController, type VoiceUi } from "../lib/voice/controller";
import { decodePrefs, hotkeyMatches, parseHotkey, VOICE_PREFS_CHANGED, type VoicePrefs } from "../lib/voice/engines";
import { VOICE_LISTEN } from "../lib/voice/events";
import { rememberEditable } from "../lib/voice/registry";

export interface VoiceStatus {
  offline: boolean;
  localHearing: boolean;
  localUrl: string;
  openaiKey: boolean;
  elevenlabsKey: boolean;
}

/** One controller per window (the main window only mounts this). */
let shared: VoiceController | null = null;
export const voiceController = () => (shared ??= new VoiceController());

export function VoiceControl(props: { page: string }) {
  const { settings, set } = useSettings();
  const ctl = voiceController();
  const [ui, setUi] = useState<VoiceUi>(ctl.ui);
  const [prefs, setPrefs] = useState<VoicePrefs | null>(null);
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  const [typed, setTyped] = useState("");
  ctl.host = { page: props.page, settings, setSetting: set };

  useEffect(() => ctl.subscribe(setUi), [ctl]);
  useEffect(() => () => ctl.shutdown(), [ctl]);

  // Settings: on start, after the Settings card saves, and after sync.
  useEffect(() => {
    const load = () => void api.settingsAll().then((raw) => setPrefs(decodePrefs(raw))).catch(() => {});
    load();
    window.addEventListener(VOICE_PREFS_CHANGED, load);
    const un = listen("omnex://settings-changed", load);
    return () => {
      window.removeEventListener(VOICE_PREFS_CHANGED, load);
      void un.then((f) => f());
    };
  }, []);

  // What this computer has (speech server running, keys saved), checked again every 20 s while on.
  const enabled = !!prefs?.enabled;
  useEffect(() => {
    if (!enabled) return;
    const load = () => void invoke<VoiceStatus>("voice_status").then(setStatus).catch(() => {});
    load();
    ctl.onLocalHearingLost = load;
    const t = window.setInterval(load, 20000);
    return () => {
      window.clearInterval(t);
      ctl.onLocalHearingLost = null;
    };
  }, [enabled, ctl]);

  useEffect(() => {
    if (!prefs) return;
    if (prefs.enabled && !status) return;
    ctl.configure(prefs, { offline: settings.offlineEnabled, localHearing: !!status?.localHearing, openaiKey: !!status?.openaiKey, elevenlabsKey: !!status?.elevenlabsKey });
  }, [prefs, status, settings.offlineEnabled, ctl]);

  // The hotkey, Esc, "Listen now" from the palette or Settings, and the last text box clicked (for "type ...").
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const p = prefsRef.current;
      if (!p?.enabled) return;
      if (hotkeyMatches(parseHotkey(p.hotkey), e)) {
        e.preventDefault();
        e.stopPropagation();
        ctl.hotkey();
      } else if (e.key === "Escape" && (ctl.ui.panel || ["command", "working", "confirm", "speaking"].includes(ctl.ui.phase))) ctl.escape();
    };
    const focus = (e: FocusEvent) => rememberEditable(e.target);
    const go = () => (prefsRef.current?.enabled ? void ctl.listen() : window.dispatchEvent(new CustomEvent("omnex:navigate", { detail: "settings" })));
    window.addEventListener("keydown", key, true);
    window.addEventListener("focusin", focus);
    window.addEventListener(VOICE_LISTEN, go);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("focusin", focus);
      window.removeEventListener(VOICE_LISTEN, go);
    };
  }, [ctl]);

  // The panel tidies itself away a while after a finished command (never while asking for a confirm).
  useEffect(() => {
    if (!ui.panel || ui.help || ui.error || !(ui.phase === "wake" || ui.phase === "asleep")) return;
    const t = window.setTimeout(() => ctl.hidePanel(), 12000);
    return () => window.clearTimeout(t);
  }, [ui.panel, ui.help, ui.error, ui.phase, ui.reply, ctl]);

  if (!prefs?.enabled && !ui.micOn && !ui.panel) return null;
  const send = (e: FormEvent) => {
    e.preventDefault();
    const t = typed.trim();
    if (!t) return;
    setTyped("");
    void ctl.handleTyped(t);
  };
  const hot = prefs?.hotkey ?? "";
  return (
    <div className="vc-root" data-voice-ui>
      {ui.micOn ? (
        // Shown whenever the microphone is on; it has no close button on purpose.
        <div className={"vc-pill vc-" + ui.phase} role="status" aria-live="polite">
          <span className="vc-dot" style={{ ["--lvl" as string]: String(ui.level) }} aria-hidden />
          <span className="vc-pill-text">
            <b>Mic on</b> · {ui.status || "Listening"}
          </span>
          <button className="btn btn-sm btn-ghost" onClick={() => ctl.pauseWake()} title="Turn the microphone off (the hotkey or the mic button turns it on again)">
            Mic off
          </button>
        </div>
      ) : (
        prefs?.enabled && (
          <div className="vc-fab-wrap">
            {ui.wakePaused && ctl.engines.wake && (
              <button className="btn btn-sm" onClick={() => ctl.resumeWake()}>
                Listen for “{prefs.wakePhrase}”
              </button>
            )}
            <button className="vc-fab" onClick={() => void ctl.listen()} title={`Voice control: click and speak a command (or press ${hot})`} aria-label="Speak a command">
              🎙
            </button>
          </div>
        )
      )}
      {ui.panel && (
        <div className="vc-panel" role="dialog" aria-label="Voice control">
          <div className="row vc-head">
            <b className="grow">Voice control</b>
            <span className="muted small">{ui.status}</span>
            <button className="icon-btn" onClick={() => ctl.hidePanel()} aria-label="Hide the voice panel">
              ✕
            </button>
          </div>
          {ui.heard && (
            <p className="vc-heard">
              <span className="muted small">You said</span> “{ui.heard}”
            </p>
          )}
          {ui.plan.length > 0 && (
            <div className="vc-plan">
              <span className="muted small">{ui.phase === "confirm" ? "Omnex will, after you confirm:" : "Omnex will:"}</span>
              <ul>
                {ui.plan.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </div>
          )}
          {ui.phase === "confirm" && (
            <div className="row vc-confirm">
              <button className="btn btn-primary btn-sm" onClick={() => void ctl.confirm()}>
                Confirm
              </button>
              <button className="btn btn-sm" onClick={() => void ctl.cancelPending()}>
                Cancel
              </button>
              <span className="muted small">or say “confirm” / “cancel”</span>
            </div>
          )}
          {ui.reply && <p className="vc-reply">{ui.reply}</p>}
          {ui.error && <p className="small tone-warn vc-error">{ui.error}</p>}
          {ui.error && ui.notes.map((n, i) => <p key={i} className="small muted">{n}</p>)}
          {ui.help && (
            <div className="vc-help small">
              <p className="muted">Say “{prefs?.wakePhrase}” (if the wake phrase is on) or press {hot}, then for example:</p>
              <ul>
                {ACTIONS.map((a) => (
                  <li key={a.id}>
                    “{a.examples[0]}” <span className="muted">· {a.describe}</span>
                  </li>
                ))}
              </ul>
              <p className="muted">Anything else goes to the AI you picked in Settings → General → Voice control. Sending, deleting, publishing, spending, approving, security changes and Code agent instructions always ask you to confirm.</p>
            </div>
          )}
          <form className="row vc-type" onSubmit={send}>
            <input className="input grow" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Or type a command…" aria-label="Type a voice command" />
            <button className="btn btn-sm" type="submit" disabled={!typed.trim()}>
              Go
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
