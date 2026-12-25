// The chat pane's message list: each message with its versions, run panel, follow-ups and buttons.
// Split out of ChatPane.tsx (N200); the code is unchanged.

import { ChatMarkdown, VersionNav, splitFollowups } from "../ChatExtras";
import { ReadAloud } from "../../pages/VoiceStudioPage";
import { formatTokens, formatUsd } from "../../lib/api";
import { RunPanel } from "../RunPanel";
import { LibraryPassages } from "../LibraryPassages";
import { TranslateButton } from "../ChatTools";
import { runBlock } from "../../lib/codeRunner";
import { HexMark } from "../HexMark";
import { GlassRing } from "../GlassRing";
import { OriginTag } from "../LiveSync";
import { SaveAsTest } from "../SaveAsTest";
import { renderInline, kb, actionSummary, ActionCards, Reasoning, AttachThumb, ApiValue } from "./parts";
import type { PaneCtx } from "./types";

export function PaneMessages({ c }: { c: PaneCtx }) {
  const { props, conversationId, synced, messages, setInput, setPending, setNotice, libPassages, runnerOn, versions, verView, setVerView, editing, setEditing, setArtifactKey, setCanvas, actions, loadActions, votes, busyRef, scroller, providerId, model, greeting, busy, setQueued, anchorOf, last, vote, send, regenerate, saveEdit, useVersion, untrustedInput, sendRef } = c;
  return (
    <div className="messages" ref={scroller} aria-live="polite">
      {messages.length === 0 && (
        <div className="empty chat-start">
          <GlassRing size={92} glow animated className="chat-start-logo" />
          <div className="empty-title chat-hello">{greeting}</div>
          <div className="chat-sub">What should we work on today?</div>

        </div>
      )}
      {messages.map((m) =>
        m.role === "system" ? (
          <div key={m.id} className="divider" role="note">
            <span>⇄ {m.content}</span>
          </div>
        ) : (
          <div key={m.id} className={`msg msg-${m.role}`}>
            {m.role === "assistant" && (
              <span className="msg-avatar" aria-hidden>
                <HexMark size={18} />
              </span>
            )}
            <div className="msg-meta">
              {m.role === "user" ? "You" : m.model ?? "Assistant"}
              <OriginTag origin={m.origin} synced={synced} />
              {m.status === "streaming" && <span className="badge badge-live">streaming</span>}
              {m.status === "cancelled" && <span className="badge">stopped</span>}
              {m.status === "error" && <span className="badge badge-error">error</span>}
            </div>
            {m.attachments.length > 0 && (
              <div className="chips">
                {m.attachments.map((a) => a.kind === "image" ? (
                  <AttachThumb key={a.id} id={a.id} big alt={a.name} />
                ) : (
                  <span key={a.id} className="chip" title={`${a.mime}, ${kb(a.sizeBytes)}`}>
                    📄 {a.name}
                  </span>
                ))}
              </div>
            )}
            {(() => {
              const vs = m.role === "assistant" ? versions.filter((v) => v.anchorId === anchorOf[m.id]) : [];
              const vi = verView[m.id] ?? vs.length;
              const split = splitFollowups(vi < vs.length ? vs[vi].content : m.content);
              const shown = m.role === "assistant" ? split.body : m.content;
              if (editing?.id === m.id) {
                return (
                  <div className="msg-edit">
                    <textarea className="input" value={editing.text} rows={Math.min(10, editing.text.split("\n").length + 1)} onChange={(e) => setEditing({ id: m.id, text: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void saveEdit(); } if (e.key === "Escape") setEditing(null); }} autoFocus aria-label="Edit message" />
                    <div className="row"><span className="small muted grow">{last && messages.indexOf(m) < messages.length - 2 ? "Everything after this message is removed (Omnex asks first); its answer is kept as an earlier version. To keep the rest, use ⑂ Branch instead." : "The answer after it is kept as an earlier version."}</span><button className="btn btn-sm" onClick={() => setEditing(null)}>Cancel</button><button className="btn btn-primary btn-sm" disabled={!editing.text.trim() || busy} onClick={() => void saveEdit()}>Save and ask again</button></div>
                  </div>
                );
              }
              return (
                <div className="msg-body">
                  {m.role === "assistant" && m.reasoning && <Reasoning text={m.reasoning} live={m.status === "streaming" && !m.content} />}
                  {m.role === "assistant" ? <ChatMarkdown text={shown} messageId={m.id} onPreview={setArtifactKey} onCanvas={(text, lang) => setCanvas({ text, lang })} /> : renderInline(m.content)}
                  {m.status === "streaming" && <span className="caret" />}
                  {m.role === "assistant" && libPassages[m.id] && <LibraryPassages passages={libPassages[m.id]} />}
                  {m.role === "assistant" && m.status !== "streaming" && (() => {
                    const code = runBlock(shown);
                    if (!code) return null;
                    return (
                      <RunPanel
                        messageId={m.id}
                        code={code}
                        fileIds={messages.flatMap((x) => x.attachments.map((a) => a.id))}
                        autoRun={runnerOn && Date.now() - m.createdAt < 5 * 60_000 && !untrustedInput(m.id)}
                        onAsk={(t) => setInput(t)}
                        onAttach={(a) => setPending((p) => [...p, a])}
                      />
                    );
                  })()}
                  {m.role === "assistant" && last?.id === m.id && !busy && split.followups.length > 0 && (
                    <div className="followups" aria-label="Suggested follow-ups">
                      {split.followups.map((q) => <button key={q} className="chip followup" onClick={() => void send("check", { text: q })} title="Ask this next">{q}</button>)}
                    </div>
                  )}
                  {vs.length > 0 && m.status !== "streaming" && (
                    <VersionNav count={vs.length + 1} index={vi} onIndex={(i) => setVerView((x) => ({ ...x, [m.id]: i }))} onUse={vi < vs.length ? () => void useVersion(vs[vi], m.id) : undefined} />
                  )}
                </div>
              );
            })()}
            {m.error && <div className="msg-error">{m.error}</div>}
            {m.status !== "streaming" && (
              <div className="msg-foot">
                {m.content && (
                  <button className="link-btn" onClick={() => void navigator.clipboard.writeText(m.role === "assistant" ? splitFollowups(m.content).body : m.content).then(() => setNotice("Copied.")).catch(() => {})} title="Copy">
                    ⧉ Copy
                  </button>
                )}
                {m.role === "user" && !busy && conversationId && (
                  <button className="link-btn" onClick={() => setEditing({ id: m.id, text: m.content })} title="Edit this message and ask again">✎ Edit</button>
                )}
                {/* N178: add this question to the graded benchmark. */}
                {m.role === "user" && m.content && <SaveAsTest prompt={m.content} answer={messages[messages.indexOf(m) + 1]?.content} source={conversationId ? `chat:${conversationId}` : "chat"} />}
                {m.role === "assistant" && m.content && (
                  <button className="link-btn" onClick={() => setCanvas({ text: m.content, lang: "markdown" })} title="Open this answer in Canvas and edit it with the AI">▤ Canvas</button>
                )}
                {m.role === "assistant" && last?.id === m.id && !busy && (
                  <button className="link-btn" onClick={() => void regenerate()} title="Ask again">
                    ↻ Retry
                  </button>
                )}
                {m.role === "assistant" && (
                  <>
                    <button
                      className={"link-btn" + (votes[m.id] === 1 ? " vote-on" : "")}
                      onClick={() => void vote(m.id, 1)}
                      title="Good answer (feeds the model leaderboard)"
                      aria-label="Thumbs up"
                      aria-pressed={votes[m.id] === 1}
                    >
                      👍
                    </button>
                    <button
                      className={"link-btn" + (votes[m.id] === -1 ? " vote-on" : "")}
                      onClick={() => void vote(m.id, -1)}
                      title="Bad answer (feeds the model leaderboard)"
                      aria-label="Thumbs down"
                      aria-pressed={votes[m.id] === -1}
                    >
                      👎
                    </button>
                  </>
                )}
                {props.actions?.onBranch && (
                  <button className="link-btn" onClick={() => props.actions!.onBranch!(m.id)} title="Branch from here">
                    ⑂
                  </button>
                )}
                {m.role === "assistant" && m.content && <ReadAloud text={m.content} />}
                {m.role === "assistant" && m.content && <TranslateButton text={m.content} providerId={m.providerId ?? providerId} model={m.model ?? model} conversationId={conversationId} />}
                {props.actions?.onRemember && m.content && (
                  <button className="link-btn" onClick={() => props.actions!.onRemember!(m.content)} title="Remember this">
                    ✚ memory
                  </button>
                )}
                <span className="grow" />
                {m.role === "assistant" && (m.outputTokens !== null || m.costUsd !== null) && (
                <span className="msg-usage" title="Input / output tokens reported by the provider">
                  {formatTokens(m.inputTokens)} in · {formatTokens(m.outputTokens)} out · {formatUsd(m.costUsd)}
                  <ApiValue provider={m.providerId ?? providerId} model={m.model ?? model} input={m.inputTokens} output={m.outputTokens} />
                </span>
              )}
              </div>
            )}
          </div>
        ),
      )}
      <ActionCards
        actions={actions}
        onDecided={(a) => {
          loadActions();
          // Hand the result back to the AI so it can continue.
          if (a.state === "done" || a.state === "failed" || a.state === "denied") {
            const text = a.state === "denied" ? `The user denied this action: ${actionSummary(a)}.` : `Action result (${actionSummary(a)}):\n${a.result ?? ""}`;
            // 5.12 (CHAT-22): this pane sends it (no Send button lookup, which found the other pane's).
            if (busyRef.current) setQueued((q) => [...q, text]);
            else void sendRef.current("check", { text });
          }
        }}
      />

    </div>
  );
}
