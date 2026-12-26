// The Companion page's Part 1d settings ("Play"): how it reacts to rough handling and what it does when fed up,
// the toss game, playing with your windows (peek, climb, nap, push), several screens, the laser key, toys and the
// block tower, comments on what you're doing, mic sound reactions, hover games and photo mode. Every control saves a
// `companion.*` setting at once; the desktop companion follows live.
import { dayKey, decodeDay } from "../../lib/companion/rough";
import type { CompanionSettings } from "../../lib/companion/settings";
import { Options, Row, Seg, Toggle, type SetFn } from "./HomeParts";

const COMMENTS = ["Off", "Rarely", "Sometimes", "Often"];
const KEYS: [CompanionSettings["laserKey"], string][] = [["", "Off"], ["f8", "F8"], ["f9", "F9"], ["scroll", "Scroll Lock"], ["rctrl", "Right Ctrl"], ["ralt", "Right Alt"]];

/** Runs a Part 1d command (opens the companion first when it's off). */
const run = (op: string, arg = "") => void import("../../lib/companion/ops1d").then((m) => m.run1d(op, arg)).catch(() => {});

export function PlayPanel(props: { s: CompanionSettings; set: SetFn }) {
  const { s, set } = props;
  const thrown = decodeDay(s.roughDay, dayKey(new Date())).thrown;
  return (
    <div className="cp-col">
      <Row label="Rough handling" sub="How it reacts when thrown, dragged or poked a lot">
        <Seg label="Reacts with" value={s.reactStyle} onChange={(v) => set("reactStyle", v)} options={[["voice", "Voice + bubble"], ["bubble", "Bubble"], ["sound", "Sound"]]} />
      </Row>
      <Row label="When fed up" sub="After 5 rough moves in a row; calms down in about 15 s">
        <Seg label="When fed up" value={s.fedUp} onChange={(v) => set("fedUp", v)} options={[["sulk", "Sulks"], ["storm", "Storms off"], ["pixel", "Throws a pixel"]]} />
      </Row>
      <Row label="Toss game" sub={`Best toss ${s.tossBest ? `${s.tossBest.toLocaleString("en-US")} px` : "none yet"} · thrown ${thrown}× today`}>
        <button className="btn btn-sm" onClick={() => run("toss", "on")}>Play toss</button>
      </Row>
      <Row label="Play with windows" sub="Peeks from behind them and naps in a corner (climbing is under Desktop and screen)">
        <Toggle on={s.winPlay} onChange={(v) => set("winPlay", v)} label="Play with windows" />
      </Row>
      <Row label="Push small windows" sub="A few pixels now and then; never the one you're typing in">
        <Toggle on={s.pushWindows} onChange={(v) => set("pushWindows", v)} label="Push small windows" />
      </Row>
      <Options
        label="Several screens"
        value={s.screens}
        onChange={(v) => set("screens", v)}
        options={[
          ["follow", "Follow me", "Goes to the screen with your mouse or the window you use"],
          ["all", "All screens", "Wanders across every screen"],
          ["stay", "This screen only"],
        ]}
      />
      {s.screens === "stay" && (
        <Row label="Which screen">
          <select className="input cp-in" value={s.screenPick} onChange={(e) => set("screenPick", Number(e.target.value))} aria-label="Which screen">
            <option value={-1}>The one it's on</option>
            {[0, 1, 2, 3].map((i) => <option key={i} value={i}>Screen {i + 1}</option>)}
          </select>
        </Row>
      )}
      <Row label="Laser key" sub="Hold it: your mouse becomes a laser dot it chases">
        <select className="input cp-in" value={s.laserKey} onChange={(e) => set("laserKey", e.target.value as CompanionSettings["laserKey"])} aria-label="Laser key">
          {KEYS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
        </select>
      </Row>
      <Row label="Games">
        <span className="cp-btns">
          <button className="btn btn-sm" onClick={() => run("cursorgame", "tag")}>Tag</button>
          <button className="btn btn-sm" onClick={() => run("cursorgame", "seek")}>Hide &amp; seek</button>
          <button className="btn btn-sm" onClick={() => run("photo")}>Take a photo</button>
        </span>
      </Row>
      <Row label="Toys" sub={`Ball and yarn on its own; block tower on the taskbar (${s.blocks} block${s.blocks === 1 ? "" : "s"})`}>
        <Toggle on={s.toys} onChange={(v) => set("toys", v)} label="Toys" />
      </Row>
      <Row label="Comments" sub={`On what you're doing, local rules only · ${COMMENTS[s.comments]}`}>
        <input type="range" min={0} max={3} step={1} value={s.comments} onChange={(e) => set("comments", Number(e.target.value))} aria-label="Comments" />
      </Row>
      <Row label="Sound reactions" sub="Double clap, laugh, whistle · on this PC, while wake-word listening is on">
        <Toggle on={s.micReact} onChange={(v) => set("micReact", v)} label="Sound reactions" />
      </Row>
      <Row label="Hover games" sub="Shy when you hover long, ticklish, a pose when you hold still">
        <Toggle on={s.hoverPlay} onChange={(v) => set("hoverPlay", v)} label="Hover games" />
      </Row>
    </div>
  );
}
