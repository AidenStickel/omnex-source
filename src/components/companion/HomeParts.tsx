// The Companion page's Home tab settings (Look 1 "Live Stage"): small panels and controls. Every control saves
// a `companion.*` setting at once; the desktop companion follows live.
import type { ReactNode } from "react";
import { charName, charWakeNames } from "../../lib/companion/characters";
import { modeStatus } from "../../lib/companion/modes";
import type { CompanionSettings } from "../../lib/companion/settings";

export type SetFn = <K extends keyof CompanionSettings>(k: K, v: CompanionSettings[K]) => void;

export function Panel(props: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="cp-panel" aria-label={props.title}>
      <div className="cp-ph">
        <span>{props.title}</span>
        {props.right && <span className="r">{props.right}</span>}
      </div>
      <div className="cp-pb">{props.children}</div>
    </section>
  );
}

export function Options<T extends string>(props: { value: T; options: [T, string, string?][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="cp-opts" role="radiogroup" aria-label={props.label}>
      {props.options.map(([v, t, sub]) => (
        <button key={v} role="radio" aria-checked={props.value === v} className={"cp-opt" + (props.value === v ? " on" : "")} onClick={() => props.onChange(v)}>
          <i className="dot" />
          <span className="t">
            <b>{t}</b>
            {sub && <small>{sub}</small>}
          </span>
        </button>
      ))}
    </div>
  );
}

export function Check(props: { on: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <label className={"cp-check" + (props.on ? " on" : "")}>
      <input type="checkbox" checked={props.on} onChange={(e) => props.onChange(e.target.checked)} /> {props.label}
    </label>
  );
}

export function Seg<T extends string | number>(props: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <span className="cp-seg" role="group" aria-label={props.label}>
      {props.options.map(([v, t]) => (
        <button key={String(v)} className={props.value === v ? "on" : ""} aria-pressed={props.value === v} onClick={() => props.onChange(v)}>
          {t}
        </button>
      ))}
    </span>
  );
}

export function Row(props: { label: string; sub?: string; children: ReactNode }) {
  return (
    <div className="cp-r">
      <span className="t">
        <b>{props.label}</b>
        {props.sub && <small>{props.sub}</small>}
      </span>
      <span className="c">{props.children}</span>
    </div>
  );
}

export function Toggle(props: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button className={"cp-tog" + (props.on ? " on" : "")} role="switch" aria-checked={props.on} aria-label={props.label} onClick={() => props.onChange(!props.on)}><i /></button>;
}

export function WhereLives(props: { s: CompanionSettings; set: SetFn }) {
  return (
    <Options
      label="Where it lives"
      value={props.s.roam}
      onChange={(v) => props.set("roam", v)}
      options={[
        ["wander", "Wander the screen", "Floats or walks around by itself"],
        ["edges", "Sit on window edges", "Perches on windows and the taskbar"],
        ["follow", "Follow the mouse", "Stays near your pointer"],
        ["stay", "Stay put", "Stays where you drop it"],
      ]}
    />
  );
}

export function WhenShows(props: { s: CompanionSettings; set: SetFn }) {
  return (
    <Options
      label="When it shows"
      value={props.s.show}
      onChange={(v) => props.set("show", v)}
      options={[
        ["hideGames", "Always, hide in games", "Hides while a full-screen app runs"],
        ["voiceOn", "Only while voice is on"],
        ["afterWake", "Only after the wake word", "Hides 30 s after you stop talking"],
        ["always", "Always"],
      ]}
    />
  );
}

export function HowToCall(props: { s: CompanionSettings; set: SetFn }) {
  const { s, set } = props;
  const names = charWakeNames(s.character).map((n) => `“Hey ${n}”`).join(" or ");
  return (
    <div className="cp-col">
      <Check on={s.callWake} label={`Wake word: “Hey Omnex” or ${names}`} onChange={(v) => set("callWake", v)} />
      <Check on={s.callPtt} label="Push-to-talk key (the voice hotkey)" onChange={(v) => set("callPtt", v)} />
      <Check on={s.callClick} label="Click on it" onChange={(v) => set("callClick", v)} />
      <Check on={s.callType} label="Type to it (double-click it)" onChange={(v) => set("callType", v)} />
    </div>
  );
}

export function Behavior(props: { s: CompanionSettings; set: SetFn }) {
  const { s, set } = props;
  return (
    <div className="cp-col">
      <Check on={s.reactions} label="Reacts by itself" onChange={(v) => set("reactions", v)} />
      <Check on={s.reactEvents} label="To Omnex events (downloads, errors)" onChange={(v) => set("reactEvents", v)} />
      <Check on={s.reactContext} label="To what I'm doing (typing, coding, video, music)" onChange={(v) => set("reactContext", v)} />
      <Check on={s.reactTime} label="To the time of day" onChange={(v) => set("reactTime", v)} />
      <Check on={s.reactPlay} label="To petting and play" onChange={(v) => set("reactPlay", v)} />
      <Row label="Liveliness" sub="Calm ↔ lively">
        <input type="range" min={0} max={1} step={0.05} value={s.liveliness} onChange={(e) => set("liveliness", Number(e.target.value))} aria-label="Liveliness" />
      </Row>
      <Row label="What it learned" sub={learnedLine(s.likes)}>
        <button className="btn btn-sm" onClick={() => set("likes", "")}>Reset what it learned</button>
      </Row>
    </div>
  );
}

export function learnedLine(raw: string): string {
  try {
    const v = JSON.parse(raw || "{}") as Record<string, { l: number; d: number }>;
    const liked = Object.entries(v).filter(([, c]) => c.l > c.d).map(([k]) => k);
    const disliked = Object.entries(v).filter(([, c]) => c.d > c.l).map(([k]) => k);
    if (!liked.length && !disliked.length) return "Nothing yet: pet it after a move you like";
    return [liked.length ? `likes ${liked.join(", ")}` : "", disliked.length ? `avoids ${disliked.join(", ")}` : ""].filter(Boolean).join(" · ");
  } catch {
    return "Nothing yet";
  }
}

/** Part 1b: how commands confirm, follow-up listening, the What's New tour, the mode, names and answer length. */
export function Commands(props: { s: CompanionSettings; set: SetFn }) {
  const { s, set } = props;
  return (
    <div className="cp-col">
      <Row label="Confirms commands with">
        <select className="input cp-in" value={s.confirm} onChange={(e) => set("confirm", e.target.value as CompanionSettings["confirm"])} aria-label="Confirms commands with">
          <option value="short">A short word + animation</option>
          <option value="sentence">A full sentence</option>
          <option value="animation">Only an animation</option>
          <option value="sound">Only a sound</option>
        </select>
      </Row>
      <Row label="Always listen for my wake word" sub={s.alwaysListen ? "Mic stays on; only Mic off or \u201cstop listening\u201d pauses it" : "Pauses (a mic error, \u201cI'm leaving\u201d) wait for you"}>
        <input type="checkbox" checked={s.alwaysListen} onChange={(e) => set("alwaysListen", e.target.checked)} aria-label="Always listen for my wake word" />
      </Row>
      <Row label="Keep listening after it answers" sub={s.followUpSecs ? `${s.followUpSecs} s without the wake word` : "Off: the Voice page's follow-up applies"}>
        <input type="range" min={0} max={30} step={5} value={s.followUpSecs} onChange={(e) => set("followUpSecs", Number(e.target.value))} aria-label="Follow-up listening seconds" />
      </Row>
      <Row label="After an Omnex update" sub="Replaces the What's New tab while it's on">
        <select className="input cp-in" value={s.whatsNew} onChange={(e) => set("whatsNew", e.target.value as CompanionSettings["whatsNew"])} aria-label="After an Omnex update">
          <option value="ask">Ask “Want me to show you what's new?”</option>
          <option value="auto">Start the tour by itself</option>
          <option value="never">Never (open the What's New tab)</option>
        </select>
      </Row>
      <Row label="Mode" sub={modeStatus(s.mode)}>
        {s.mode ? <button className="btn btn-sm" onClick={() => set("mode", "")}>End {s.mode} mode</button> : <span className="muted small">Say “focus mode”, “game mode”, “party mode” or “night mode”</span>}
      </Row>
      <Row label="Answers"><Seg label="Answer length" value={s.replyLen} onChange={(v) => set("replyLen", v)} options={[["short", "Short"], ["normal", "Normal"], ["long", "Long"]]} /></Row>
      <Row label="Its name" sub="Also a wake word; empty = the character's name"><input className="input cp-in" value={s.name} onChange={(e) => set("name", e.target.value.slice(0, 24))} aria-label="Its name" placeholder={charName(s.character)} /></Row>
      <Row label="It calls you"><input className="input cp-in" value={s.userName} onChange={(e) => set("userName", e.target.value.slice(0, 30))} aria-label="It calls you" placeholder="Your name" /></Row>
    </div>
  );
}
