// Companion chat: the column beside the thread. The character (live mini sprite, name, mood, a light line of its
// own), which AI is working and how fast, Stop / Talk / Use my screen / Private / Compare with Claude, and the
// background job list.
import { useEffect, useState } from "react";
import { character } from "../../../lib/companion/characters";
import { openCodeSession } from "../../../lib/code";
import { jobRow, type Job } from "../../../lib/companion/chat/jobs";
import { aiLabel, speed } from "../../../lib/companion/chat/line";
import { jobs } from "../../../lib/companion/chat/jobs";
import { hello, MOOD_LINE, MOOD_STATE } from "../../../lib/companion/chat/talk";
import { voiceCtl } from "../../../lib/companion/chat/say";
import { MiniSprite } from "./MiniSprite";
import type { ChatCtl } from "./useCompanionChat";

export function Side(props: { c: ChatCtl; onCompare: () => void; comparing: boolean }) {
  const { c } = props;
  const name = c.comp.name || character(c.comp.character).name;
  const [provider, model] = (c.key || c.cs.last || c.home || "").split("::");
  const last = c.lastDone;
  const tps = last ? speed(last, c.times[last.id]?.ms ?? null) : null;
  const working = c.mood !== "idle";
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!c.jobList.length) return;
    const t = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(t);
  }, [c.jobList.length]);
  return (
    <aside className="cc-side" aria-label={`${name} beside the chat`}>
      <section className="cc-card cc-who">
        <MiniSprite character={c.comp.character} state={MOOD_STATE[c.mood]} />
        <div className="cc-name">
          <b>{name}</b>
          <span className={"cc-mood m-" + c.mood}>{MOOD_LINE[c.mood]}</span>
        </div>
        <p className="cc-hello">{hello(c.comp.personality, c.comp.userName)}</p>
        <div className="cc-ai" title="The AI that answers here (change it in the picker under the message box)">
          {provider ? aiLabel(provider, model ?? null) : "No AI picked yet"}
          {tps ? ` · ${tps} tok/s` : ""}
          {c.cs.private && <span className="cc-badge">Private · this PC only</span>}
        </div>
        <div className="cc-btns">
          <button className="sc-btn" disabled={!working} onClick={c.stop} title="Stop the answer, the plan and voice control">■ Stop</button>
          <button className="sc-btn ghost" onClick={() => void voiceCtl().then((v) => v.listen()).catch(() => {})} title="Say a request: it lands in this chat">🎙 Talk</button>
          <button className="sc-btn ghost" onClick={() => void c.lookAtScreen()} title="Attach what's on your screen to the next message (local vision)">🖥 Use my screen</button>
          <button className={"sc-btn ghost" + (c.cs.private ? " on" : "")} aria-pressed={c.cs.private} onClick={() => void c.setChat("private", !c.cs.private)} title="Private: only the home AI, nothing goes to the cloud, the chat isn't kept or synced">
            🔒 {c.cs.private ? "Private on" : "Private"}
          </button>
          <button className="sc-btn ghost" disabled={c.cs.private || !c.thread || props.comparing || c.waiting} onClick={props.onCompare} title="Ask Claude the same question and see both answers side by side">
            ⇄ Compare with Claude
          </button>
        </div>
        {c.screen && (
          <div className="cc-screen">
            🖥 Screen attached to the next message <button className="sc-link" onClick={() => c.setScreen(null)}>Remove</button>
          </div>
        )}
      </section>
      <Jobs list={c.jobList} now={now} />
    </aside>
  );
}

function Jobs(props: { list: Job[]; now: number }) {
  if (!props.list.length) return null;
  const open = (j: Job) => {
    if (j.kind === "code" && j.ref) openCodeSession(j.ref);
  };
  return (
    <section className="cc-card" aria-label="Background jobs">
      <div className="sc-head">
        <b>Jobs</b>
        <span className="grow" />
        <button className="sc-ico" onClick={() => jobs.clearDone()}>Clear finished</button>
      </div>
      <div className="sc-jobs">
        {props.list.slice(0, 8).map((j) => (
          <button key={j.id} className={"sc-job s-" + (j.status === "failed" ? "fail" : j.status === "needs" ? "need" : j.status)} onClick={() => open(j)} title={j.line || j.title}>
            <span className="sc-jt">{jobRow(j, props.now)}</span>
            {j.line && <span className="sc-js">{j.line.slice(0, 60)}</span>}
          </button>
        ))}
      </div>
    </section>
  );
}
