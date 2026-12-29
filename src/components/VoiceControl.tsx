// Voice control ("like a Jarvis"): the always-visible microphone indicator, the mic button and the panel
// with what was heard and what Omnex will do. The work happens in lib/voice/controller.ts.
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { api, NAVIGATE } from "../lib/api";
import { useSettings } from "../lib/settings";
import { ACTIONS } from "../lib/voice/commands";
import { catalogHelp } from "../lib/voice/catalog";
import { VoiceController, type VoiceUi } from "../lib/voice/controller";
import { decodePrefs, hotkeyMatches, parseHotkey, VOICE_PREFS_CHANGED, type VoicePrefs } from "../lib/voice/engines";
import { VOICE_DRAFT, VOICE_LISTEN, VOICE_PAGE_SHEET_KEY } from "../lib/voice/events";
import { serverChain } from "../lib/voice/library";
import { rememberEditable } from "../lib/voice/registry";
import { startTriggers } from "../lib/voice/triggers";
import { ASK_FIRST_KEY, parseAskRules } from "../lib/voice/v3/askFirst";
import { reopenMics, rerouteMics } from "../lib/voice/v3/mic";
import { applyVoiceSettings, DOWNLOAD_DONE, downloadLine, switchOn } from "../lib/voice/v3/switches";
import { applyLadderSettings } from "../lib/voice/v3/ladderPrefs";
import { applyVoiceProfile } from "../lib/voice/v3/calibrateRun";
import { PROFILE_CHANGED } from "../lib/calibrate/events";
import { WrongMark } from "./voice/WrongMark";
import { dueRecap } from "../lib/voice/v3/proof";
import { BRAIN_CHANGED } from "../lib/voice/v3/brainStore";
import { notifications } from "../lib/notify";
import { COMPANION_SHOWING } from "../lib/companion/events";

/** The quick model switcher (loaded when the panel opens). */
const ModelQuickSwitch = lazy(() => import("./voice/ModelQuickSwitch"));
/** Live view, Repeat, Teach this, Mute, warnings and tips (voice extras; loaded when the panel opens). */
const PanelExtras = lazy(() => import("./voice/PanelExtras"));

export interface VoiceStatus {
  offline: boolean;
  localHearing: boolean;
  localUrl: string;
  openaiKey: boolean;
  elevenlabsKey: boolean;
  /** Filled in by the window: the natural voice's program and voices were found. */
  naturalVoice?: boolean;
  serverVoice?: boolean;
  mainServerUp?: boolean;
  /** Kokoro voice names in speaker-id order. */
  kokoroVoices?: string[];
}

/** Every built-in command, grouped and searchable ("help" / "what can I say"). */
export function VoiceHelp(props: { wake: string; hotkey: string; macros: string[]; learned?: string[]; onTry: (text: string) => void }) {
  const [q, setQ] = useState("");
  const rows = [
    ...ACTIONS.map((a) => ({ group: a.group, describe: a.describe, example: a.examples[0], id: a.id })),
    ...catalogHelp().map((c, i) => ({ ...c, id: `c${i}` })),
    ...props.macros.map((m) => ({ group: "Your custom commands", describe: "A command you taught", example: m, id: `m:${m}` })),
    ...(props.learned ?? []).map((m) => ({ group: "Made for this computer", describe: "From “update voice commands”", example: m, id: `l:${m}` })),
  ];
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = rows.filter((r) => words.every((w) => `${r.group} ${r.describe} ${r.example}`.toLowerCase().includes(w)));
  const groups = [...new Set(shown.map((r) => r.group))];
  return (
    <div className="vc-help small">
      <p className="muted">
        {rows.length} commands, no AI needed. Say “{props.wake}” (if the wake phrase is on) or press {props.hotkey}. Click one to try it.
      </p>
      <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search commands…" aria-label="Search voice commands" />
      {groups.map((g) => (
        <div key={g}>
          <b className="vc-help-group">{g}</b>
          <ul>
            {shown.filter((r) => r.group === g).map((r) => (
              <li key={r.id}>
                <button className="link-btn" onClick={() => props.onTry(r.example)}>“{r.example}”</button> <span className="muted">· {r.describe}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <p className="muted">Say several at once (“take a note call mom, then open notes”), follow up (“close it”, “do the same for Godot”), or teach your own (“when I say work mode, open VS Code and open Chrome”). Closing, typing, keys, deleting, sending, approving and power changes ask you first.</p>
    </div>
  );
}

/** Whether the main speech server answers, or else its fallback (the British Assistant's older clone on 8091). */
async function serverReady(p: VoicePrefs): Promise<{ main: boolean; any: boolean }> {
  const info = (url: string) => invoke<{ ready: boolean }>("voice_server_info", { url }).then((r) => r.ready).catch(() => false);
  const chain = serverChain(p);
  const main = await info(chain[0].url);
  if (main || chain.length < 2) return { main, any: main };
  return { main, any: await info(chain[1].url) };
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
  // Push-to-talk: hold the mic button to talk, let go to send (a short click still listens as before).
  const held = useRef(0);
  ctl.host = { page: props.page, settings, setSetting: set };

  useEffect(() => ctl.subscribe(setUi), [ctl]);
  // Phone voice update: "Hey Omnex" from the phone runs here too (phone_voice.rs → phoneBridge.ts).
  // Loaded after start-up (Fast Brain step 1 needed the start-up room).
  useEffect(() => {
    let stop: (() => void) | null = null;
    let gone = false;
    void import("../lib/voice/phoneBridge").then((m) => void (!gone && (stop = m.startPhoneVoice(() => ctl.host, () => ctl.ui.macros)))).catch(() => {});
    return () => void ((gone = true), stop?.());
  }, [ctl]);
  useEffect(() => () => ctl.shutdown(), [ctl]);
  // The Downloads tracker: "LM Studio finished downloading" in your voice (a switch on the Voice page).
  useEffect(() => {
    const done = (e: Event) => {
      if (ctl.prefs.enabled && switchOn("downloadVoice")) void ctl.speak(downloadLine((e as CustomEvent).detail ?? {}));
    };
    window.addEventListener(DOWNLOAD_DONE, done);
    return () => window.removeEventListener(DOWNLOAD_DONE, done);
  }, [ctl]);

  // Settings: on start, after the Settings card saves, and after sync.
  useEffect(() => {
    const load = () =>
      void api.settingsAll().then((raw) => {
        // Every feature's on/off switch, and the microphone and speaker picked on the Voice page.
        const moved = applyVoiceSettings(raw);
        applyLadderSettings(raw);
        // Voice extras: the self-improve autopilot and the practice schedule (loaded only when one is on).
        if (raw["device.voice.autopilot"] === "1" || /"on":true/.test(raw["device.voice.practiceSchedule"] ?? "")) void import("../lib/voice/v3/autopilot").then((m) => m.startAutopilot()).catch(() => {});
        if (moved.micChanged) void reopenMics();
        if (moved.speakerChanged) rerouteMics();
        ctl.restoreMute(raw); // a mute from before Omnex closed still counts, before the mic can open
        setPrefs(decodePrefs(raw));
        ctl.loadMacros(raw["device.voice.macros"]);
        // Voice control 3: wake sensitivity (1 strict … 10 easy) and live words while you speak.
        ctl.v3 = { sensitivity: Number(raw["device.voice.wakeSensitivity"]) || 4, liveWords: raw["device.voice.liveWords"] !== "false", ask: parseAskRules(raw[ASK_FIRST_KEY]) };
        // Calibration: the active person's profile (brain, wake sensitivity, hearing words, wake sound-alikes).
        applyVoiceProfile(ctl, raw);
        // Companion: its voice commands load after start-up (they also open it when it's off).
        void import("../lib/voice/companionCommands").then((m) => m.installCompanion(raw)).catch(() => {});
        void import("../lib/voice/argusHandsCommands").then((m) => m.installArgusHands()).catch(() => {}); // Argus Hands: apps on screen, games
        void import("../lib/voice/autonomyCommands").then((m) => m.installAutonomyCommands()).catch(() => {}); // Autonomy: "Argus, stop all work" / "resume work"
        void import("../lib/argus/control/boot").then((m) => m.startControl(raw)).catch(() => {}); // Argus Control: lights, protocols, performance
        void import("../lib/convo/runtime").then((m) => m.installConvo(ctl, raw)).catch(() => {}); // Conversation: small talk, chat with the local brain
        void import("../lib/voice/v3/clapWake").then((m) => m.installClapWake(ctl, raw)).catch(() => {}); // Clap twice to wake
        void import("../lib/voice/v3/muteWatch").then((m) => m.installMuteWatch(ctl, raw)).catch(() => {}); // Warns when the mic sends pure silence (muted)
        void import("../lib/voice/v3/fastBoot").then((m) => m.startFastBrain(raw, ctl)).catch(() => {}); // Fast Brain: "Hey Argus", "what's new"
        // Companion: forward voice state to the desktop companion while it is on (loaded only then).
        if (raw["companion.on"] === "1") void import("../lib/companion/mainBridge").then((m) => m.startBridge(ctl)).catch(() => {});
      }).catch(() => {});
    // Commands Omnex made for this computer: their own table, any number of them.
    const loadLearned = () => void invoke<string>("voice_learned_get").then((j) => ctl.loadLearned(j)).catch(() => {});
    load();
    loadLearned();
    window.addEventListener(VOICE_PREFS_CHANGED, loadLearned);
    window.addEventListener(VOICE_PREFS_CHANGED, load);
    window.addEventListener(PROFILE_CHANGED, load);
    const un = listen("omnex://settings-changed", load);
    return () => {
      window.removeEventListener(VOICE_PREFS_CHANGED, load);
      window.removeEventListener(PROFILE_CHANGED, load);
      window.removeEventListener(VOICE_PREFS_CHANGED, loadLearned);
      void un.then((f) => f());
    };
  }, []);

  // What this computer has (speech server running, keys saved), checked again every 20 s while on.
  // Commands' shortcuts, schedules and events, Settings' Test button, uses and what was said; and the news
  // when Omnex made new commands by itself (a quiet note here, said once).
  const [news, setNews] = useState("");
  const [newsPage, setNewsPage] = useState("");
  // Meaning ladder: a quiet note when it learns something by itself, and the weekly recap (v3/proof.ts).
  useEffect(() => {
    let seen = Date.now();
    const on = () => {
      const b = ctl.store.brain;
      const fresh = b.teach.learned.filter((n) => n.at > seen);
      if (fresh.length) {
        seen = Math.max(...fresh.map((n) => n.at));
        setNews(`Learned: ${fresh.map((n) => n.text).join("; ")}.`);
      }
      // The weekly recap goes to the Inbox only (voice extras, owner's answer 12).
      const r = dueRecap(b);
      if (r) {
        ctl.store.update((x) => ({ ...x, teach: { ...x.teach, recapAt: r.next } }));
        void notifications.add("info", "Voice control this week", r.text).catch(() => {});
      }
    };
    // "You asked for X 3 times; I drafted it": a note with a link to the Improve page (v3/propose.ts).
    const draft = (e: Event) => {
      setNews((e as CustomEvent<{ note?: string }>).detail?.note ?? "");
      setNewsPage("improve");
    };
    window.addEventListener(BRAIN_CHANGED, on);
    window.addEventListener(VOICE_DRAFT, draft);
    return () => {
      window.removeEventListener(BRAIN_CHANGED, on);
      window.removeEventListener(VOICE_DRAFT, draft);
    };
  }, [ctl]);
  useEffect(() => {
    const t = startTriggers({ run: (text) => void ctl.handleTyped(text), news: (n) => { setNews(n); void ctl.speak(n); } });
    const un = ctl.subscribe(t.watch);
    return () => {
      un();
      t.stop();
    };
  }, [ctl]);

  const enabled = !!prefs?.enabled;
  // Companion: the voice pill shows only while the desktop companion is hidden.
  const [buddy, setBuddy] = useState(false);
  useEffect(() => {
    const on = (e: Event) => setBuddy(!!(e as CustomEvent).detail);
    window.addEventListener(COMPANION_SHOWING, on);
    return () => window.removeEventListener(COMPANION_SHOWING, on);
  }, []);
  // Voice extras: the start-up self-check (mic, hearing, speaking), once, 15 s in; a note only when something is wrong.
  useEffect(() => {
    if (!enabled) return;
    const t = window.setTimeout(() => void import("../lib/voice/v3/health").then((m) => m.startupCheck(ctl)).then((r) => r && !r.ok && setNews(r.text)).catch(() => {}), 15000);
    return () => window.clearTimeout(t);
  }, [enabled, ctl]);
  // Voice control 3: pre-warm fast hearing (Parakeet and live words) as soon as voice control is on.
  useEffect(() => {
    if (enabled) void invoke("hearing_control", { op: "start" }).catch(() => {});
  }, [enabled]);
  useEffect(() => {
    if (!enabled) return;
    const load = () =>
      void Promise.all([
        invoke<VoiceStatus>("voice_status"),
        invoke<{ ready: boolean; models?: { voices: string[] }[] }>("natural_voice_status", { root: null }).catch(() => ({ ready: false, models: [] })),
        prefsRef.current?.speaking === "server" ? serverReady(prefsRef.current) : Promise.resolve({ main: false, any: false }),
      ])
        .then(([s, n, srv]) => setStatus({ ...s, naturalVoice: n.ready, serverVoice: srv.any, mainServerUp: srv.main, kokoroVoices: n.models?.[0]?.voices ?? [] }))
        .catch(() => {});
    load();
    ctl.onLocalHearingLost = load;
    const t = window.setInterval(load, 20000);
    return () => {
      window.clearInterval(t);
      ctl.onLocalHearingLost = null;
    };
  }, [enabled, ctl, prefs?.speaking, prefs?.serverUrl]);

  useEffect(() => {
    if (!prefs) return;
    if (prefs.enabled && !status) return;
    ctl.configure(prefs, { offline: settings.offlineEnabled, localHearing: !!status?.localHearing, openaiKey: !!status?.openaiKey, elevenlabsKey: !!status?.elevenlabsKey, naturalVoice: !!status?.naturalVoice, serverVoice: !!status?.serverVoice, mainServerUp: status?.mainServerUp, kokoroVoices: status?.kokoroVoices ?? [] });
  }, [prefs, status, settings.offlineEnabled, ctl]);

  // The hotkey, Esc, "Listen now" from the palette or Settings, and the last text box clicked (for "type ...").
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const p = prefsRef.current;
      if (!p?.enabled) return;
      if (switchOn("hotkey") && hotkeyMatches(parseHotkey(p.hotkey), e)) {
        e.preventDefault();
        e.stopPropagation();
        ctl.hotkey();
      } else if (e.key === "Escape" && (ctl.ui.panel || ["command", "working", "confirm", "slot", "speaking"].includes(ctl.ui.phase))) ctl.escape();
    };
    const focus = (e: FocusEvent) => rememberEditable(e.target);
    const go = () => {
      if (prefsRef.current?.enabled) return void ctl.talk();
      sessionStorage.setItem(VOICE_PAGE_SHEET_KEY, "listening");
      window.dispatchEvent(new CustomEvent("omnex:navigate", { detail: "voicecontrol" }));
    };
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
      {buddy ? null : ui.micOn ? (
        // Shown whenever the microphone is on; it has no close button on purpose.
        <div className={"vc-pill vc-" + ui.phase} role="status" aria-live="polite">
          <span className="vc-dot" style={{ ["--lvl" as string]: String(ui.level) }} aria-hidden />
          <span className="vc-pill-text">
            <b>Mic on</b> · {ui.partial ? <i className="vc-live">“{ui.partial}”</i> : ui.status || "Listening"}
          </span>
          <button className="btn btn-sm btn-ghost" onClick={() => ctl.mute()} title="Turn the microphone off (the hotkey or the mic button turns it on again)">
            Mic off
          </button>
        </div>
      ) : (
        prefs?.enabled && (
          <div className="vc-fab-wrap">
            {ui.wakePaused && ctl.engines.wake && (
              <button className="btn btn-sm" onClick={() => ctl.unmute()}>
                Listen for “{prefs.wakePhrase}”
              </button>
            )}
            {switchOn("micButton") && (
              <button className="vc-fab" onPointerDown={() => ((held.current = Date.now()), ctl.talk())} onPointerUp={() => Date.now() - held.current > 400 && ctl.release()} onClick={(e) => e.detail === 0 && void ctl.listen()} title={`Voice control: click and speak, or hold to talk (or press ${hot})`} aria-label="Speak a command">
                🎙
              </button>
            )}
          </div>
        )
      )}
      {ui.panel && (
        <div className="vc-panel" role="dialog" aria-label="Voice control">
          <div className="row vc-head">
            <b className="grow">Voice control</b>
            <span className="muted small">{ui.status}</span>
            <Suspense fallback={null}>
              <ModelQuickSwitch />
            </Suspense>
            <button className="icon-btn" onClick={() => ctl.hidePanel()} aria-label="Hide the voice panel">
              ✕
            </button>
          </div>
          {ui.partial && (
            <p className="vc-heard vc-live" aria-live="polite">
              <span className="muted small">Hearing</span> “{ui.partial}”
            </p>
          )}
          {ui.heard && !ui.partial && (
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
              <span className="muted small">{ui.countdown !== null ? `${ui.countdown} s left · say “cancel” to stop` : "or say “confirm” / “cancel”"}</span>
            </div>
          )}
          {ui.reply && <p className="vc-reply">{ui.reply}</p>}
          <Suspense fallback={null}>
            <PanelExtras ctl={ctl} ui={ui} />
          </Suspense>
          {ui.ask && ui.ask.options.length > 0 && (
            <div className="row vc-ask" role="group" aria-label="Answers">
              {ui.ask.options.map((o) => (
                <button key={o.id} className="btn btn-sm" onClick={() => void ctl.answer(o.id)}>
                  {o.label}
                </button>
              ))}
            </div>
          )}
          {news && (
            <p className="small muted vc-news">
              {news}{" "}
              {newsPage && (
                <button className="link-btn" onClick={() => (window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: newsPage })), setNews(""), setNewsPage(""))}>
                  Open
                </button>
              )}{" "}
              <button className="link-btn" onClick={() => (setNews(""), setNewsPage(""))}>OK</button>
            </p>
          )}
          {ui.suggestions.length > 0 && (
            <div className="row vc-sugg" role="group" aria-label="Commands you could say">
              {ui.suggestions.map((s) => (
                <button key={s} className="btn btn-sm" onClick={() => void ctl.handleTyped(s)}>
                  “{s}”
                </button>
              ))}
            </div>
          )}
          {ui.error && <p className="small tone-warn vc-error">{ui.error}</p>}
          {ui.error && ui.notes.map((n, i) => <p key={i} className="small muted">{n}</p>)}
          {ui.times && (
            <p className="small muted vc-times">
              {ui.times} <WrongMark key={ui.times} onFix={(m) => ctl.fixLast(m)} />
            </p>
          )}
          {ui.log.length > 0 && (
            <details className="vc-log">
              <summary className="small muted">What voice control did ({ui.log.length})</summary>
              <ul>
                {ui.log.map((e) => (
                  <li key={e.id} className="small">
                    <span className="grow">{e.text}</span>
                    {e.undo && <button className="link-btn" onClick={() => void ctl.undoEntry(e.id)}>Undo</button>}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {ui.help && <VoiceHelp wake={prefs?.wakePhrase ?? ""} hotkey={hot} macros={ui.macros.map((m) => m.phrase)} learned={ui.learned} onTry={(t) => void ctl.handleTyped(t)} />}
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
