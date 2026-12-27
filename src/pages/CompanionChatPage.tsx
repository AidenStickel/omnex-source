// Companion Part 1d: the companion's own chat page. It looks like AI Chat (the same pane: thread, composer, model
// picker, rich answers, artifacts, images, tables, attachments, history) with the companion beside it: its live
// sprite and mood, name and light personality, which AI works and how fast, Stop, Talk, Use my screen, Private,
// Compare with Claude, background jobs, offline knowledge, saved /commands and the settings. Spoken requests, the
// desktop companion's box and the Companion page's "Ask … anything" line share this one thread (lib/companion/chat/hub.ts).
import { useEffect, useState } from "react";
import { ChatPane, DEFAULT_MODEL } from "../components/ChatPane";
import { Knowledge, Options, Prompts } from "../components/companion/chat/ChatOptions";
import { Side } from "../components/companion/chat/Side";
import { useCompanionChat } from "../components/companion/chat/useCompanionChat";
import { charName } from "../lib/companion/characters";
import { compareWithClaude, cloudKeys, dropCompare, keepCompare, type Compare } from "../lib/companion/chat/compare";
import { chips, chipText } from "../lib/companion/chat/talk";
import { jobs } from "../lib/companion/chat/jobs";
import { msgLine } from "../lib/companion/chat/line";
import { parsePrompts } from "../lib/companion/chat/prompts";
import "../companion.css";
import "../companionChat.css";

const NEON: Record<string, string> = { crt: "#ffa53c", vio: "#9b7bff", axolotl: "#ff7fb0", cube: "#5fe3ff", hologram: "#2fe6ff" };

export function CompanionChatPage() {
  const c = useCompanionChat();
  const [cmp, setCmp] = useState<Compare | null>(null);
  const name = c.comp.name || charName(c.comp.character);
  const compare = async () => {
    const key = (await cloudKeys()).claude;
    if (!key) return c.setNotice("Claude isn't set up in Omnex yet (AI & Setup).");
    if (!c.thread) return;
    const id = jobs.add({ title: "Compare with Claude", kind: "compare" });
    await compareWithClaude(c.thread, c.msgs, key, setCmp).catch((e) => c.setNotice(String(e)));
    jobs.finish(id, "done");
  };
  const keepClaude = async () => {
    if (cmp?.cid) await keepCompare(cmp).then(() => c.setChat("thread", cmp.cid!));
    setCmp(null);
  };
  const chipList = chips({ running: c.jobList.filter((j) => j.status === "running").length, lastTask: c.lastTask, hour: new Date().getHours(), screen: c.comp.vision !== "off", prompts: parsePrompts(c.cs.prompts).map((p) => p.name), empty: c.msgs.length === 0 });
  const answers = c.msgs.filter((m) => m.role === "assistant" && m.status !== "streaming");
  // The line under each answer, written into AI Chat's own answer footers.
  useEffect(() => {
    c.foots.forEach((f, i) => {
      const m = answers[i];
      let el = f.querySelector(":scope > .cc-line");
      if (!m) return void el?.remove();
      if (!el) {
        el = document.createElement("span");
        el.className = "msg-usage cc-line";
        f.appendChild(el);
      }
      const t = msgLine(m, c.times[m.id]?.ms ?? null);
      if (el.textContent !== t) el.textContent = t;
    });
  });
  const pct = c.plan ? Math.round((c.plan.left() / Math.max(1, c.cs.planSecs)) * 100) : 0;
  return (
    <div className="cc-page" style={{ ["--neon" as string]: NEON[c.comp.character] ?? "#b9a7ff" }}>
      <p className="cp-sub cc-head">
        <b>Chat with {name}</b> · one chat for everything you type or say to {name} · @claude, @chatgpt, @home, @code, @agent route one message · /commands run saved prompts
      </p>
      {c.notice && <div className="alert cc-notice" role="status" onClick={() => c.setNotice(null)}>{c.notice}</div>}
      <div className={"cc-grid" + (cmp ? " comparing" : "")}>
        <div className="cc-main">
          {(c.steps.length > 0 || c.plan || c.askCode) && (
            <section className="cc-card cc-steps" aria-label="What it's doing" aria-live="polite">
              {c.steps.slice(-4).map((s, i, arr) => <div key={i + s} className="cc-step">{i === arr.length - 1 && c.mood !== "idle" ? "▸ " : "· "}{s}</div>)}
              {c.plan && c.plan.state === "waiting" && (
                <div className="cc-plan">
                  <span className="sc-track"><i style={{ width: `${pct}%` }} /></span>
                  <span>Going in {c.plan.left()} s{c.plan.risky ? " · risky steps still ask first" : ""}</span>
                  <button className="sc-btn" onClick={() => c.plan?.goNow()}>Go now</button>
                  <button className="sc-btn ghost" onClick={() => (c.plan?.change(), c.setPlan(null))}>Change</button>
                </div>
              )}
              {c.askCode && (
                <div className="cc-plan">
                  <span>Which project and tool for “{c.askCode.text.slice(0, 60)}”?</span>
                  {(c.askCode.projects.length ? c.askCode.projects : [c.askCode.project ?? "the last project"]).slice(0, 6).map((p) => (
                    <span key={p} className="sc-row">
                      <button className="sc-btn" onClick={() => void c.code({ text: c.askCode!.text, project: p, tool: "claude" })}>{p} · Claude Code</button>
                      <button className="sc-btn ghost" onClick={() => void c.code({ text: c.askCode!.text, project: p, tool: "codex" })}>Codex</button>
                    </span>
                  ))}
                  <button className="sc-link" onClick={() => c.setAskCode(null)}>Cancel</button>
                </div>
              )}
            </section>
          )}
          {c.loaded && (
            <div className="panes panes-1 cc-pane chat-hub" ref={c.paneEl} onKeyDownCapture={c.onKeyDownCapture} onClickCapture={c.onClickCapture}>
              {/* AI Chat's own pane, unchanged ("Right" keeps it off AI Chat's voice and quick-entry events). */}
              <ChatPane
                label="Right"
                conversationId={c.thread}
                conversations={c.convs}
                defaultModel={c.cs.last || c.home || DEFAULT_MODEL}
                modelKey={c.key || c.cs.last || c.home || undefined}
                onModelKeyChange={c.setKey}
                focused
                onFocus={() => {}}
                onSelect={c.onSelect}
                newConversation={c.newConversation}
                projectName={c.cs.private ? "Private" : "Companion"}
              />
            </div>
          )}
          <div className="cc-chips" aria-label="Suggestions">
            {chipList.map((t) => (
              <button key={t} className="chip" onClick={() => (t === "Summarize my screen" ? void c.lookAtScreen().then(() => c.external("Summarize what's on my screen.", "typed")) : void c.external(chipText(t, c.lastTask), "typed"))}>{t}</button>
            ))}
          </div>
        </div>
        {cmp && (
          <section className="cc-card cc-compare" aria-label="Claude's answer">
            <div className="sc-head"><b>Claude</b><span className="grow" /><small className="sc-muted">{cmp.status === "running" ? "answering…" : cmp.status === "error" ? "couldn't answer" : "same question, same context"}</small></div>
            <div className="cc-cmp-text">{cmp.error || cmp.text || "…"}</div>
            <div className="sc-row">
              <button className="sc-btn" disabled={cmp.status !== "done"} onClick={() => void keepClaude()}>Keep Claude's</button>
              <button className="sc-btn ghost" disabled={cmp.status === "running"} onClick={() => void dropCompare(cmp).then(() => setCmp(null))}>Keep this one</button>
            </div>
          </section>
        )}
        <div className="cc-col">
          <Side c={c} onCompare={() => void compare()} comparing={!!cmp} />
          <Knowledge c={c} />
          <Prompts c={c} onRun={(t) => void c.external(t, "typed")} />
          <Options c={c} />
        </div>
      </div>
    </div>
  );
}
