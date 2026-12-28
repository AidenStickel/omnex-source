// One chat surface. The Chat page shows one or two of these side by side;
// each pane has its own conversation, model and stream.
// N200: the pane's state, actions, effects, message list and composer live in ./chatpane/.

import { VoiceMode } from "./VoiceMode";
import { ArtifactPanel, CanvasPanel, MemorySuggest, splitFollowups } from "./ChatExtras";
import { api, center, errorText, formatTokens, formatUsd, notifyConversationsChanged } from "../lib/api";
import { firstLocalModel } from "../lib/providers";
import { ShareDialog } from "./Share";
import { exportChat } from "./ChatTools";
import { ConversationCost } from "./CostWidgets";
import { invoke } from "@tauri-apps/api/core";
import { PrivacyDialog } from "./PrivacyDialog";
import { ConfirmDialog } from "./ConfirmDialog";
import { SyncedChatBar } from "./LiveSync";
import { aiName } from "../lib/aiColors";
import { SummaryPanel, Lightbox } from "./chatpane/parts";
import type { ChatPaneProps, PaneCtx } from "./chatpane/types";
import { usePaneState } from "./chatpane/usePaneState";
import { paneActions } from "./chatpane/paneActions";
import { usePaneEffects } from "./chatpane/usePaneEffects";
import { PaneMessages } from "./chatpane/PaneMessages";
import { PaneComposer } from "./chatpane/PaneComposer";
import { PaneMore } from "./chatpane/PaneMore";

// Other files import these from ChatPane.
export { DEFAULT_MODEL, isOfflineError, wantsImage, autoRoutesImage } from "./chatpane/parts";
export type { PaneActions } from "./chatpane/parts";
export type { ChatPaneProps } from "./chatpane/types";

export function ChatPane(props: ChatPaneProps) {
  const st = usePaneState(props);
  const act = paneActions({ ...st, props });
  const { sendRef } = usePaneEffects({ ...st, ...act, props });
  const c: PaneCtx = { ...st, ...act, props, sendRef };
  const { conversationId, conv, synced, messages, setInput, setError, setNotice, memOpen, setMemOpen, artifactKey, setArtifactKey, canvas, setCanvas, tempNext, setTempNext, voiceOn, setVoiceOn, sectionRef, consent, setConsent, editConfirm, setEditConfirm, lastPf, showSummary, setShowSummary, sharing, setSharing, exportOpen, setExportOpen, actionsOn, setActionsOn, auto, personas, personaId, artifacts, providerId, model, pickup, busy, ctxPct, pickUp, agoShort, send, changePersona, regenerate, saveEdit } = c;

  return (
    <section ref={sectionRef} className={"pane" + (props.focused ? " focused" : "") + (messages.length === 0 ? " is-empty" : "")} onMouseDown={props.onFocus} aria-label={props.label}>
      {props.label !== "Right" && <Lightbox />}
      <header className="pane-header">
        <div className="pane-title" title={conv?.title}>
          <span className="pane-label">{props.label}</span>
          {conv?.parentId && <span className="badge" title="Branched conversation">⑂ branch</span>}{" "}
          {conv ? conv.title : "New chat"}
        </div>
        <span className="pane-chips">
          {conv?.temporary && <span className="chip static temp-chip" title="Temporary chat: not kept after you leave it, never synced, no memory">◌ Temporary</span>}
          {!conv && (
            <button className={"btn btn-ghost btn-sm temp-btn" + (tempNext ? " btn-active" : "")} aria-pressed={tempNext} onClick={() => setTempNext((v) => !v)} title="Temporary chat: never saved after you leave it, synced or remembered">
              ◌ {tempNext ? "Temporary on" : "Temporary"}
            </button>
          )}
          {!conv && <span className="chip static">{auto ? "⚡ Auto picks the best AI with usage left" : providerId === "smart" ? "★ Smart pick: the quick or smart local model" : "Pick an AI below, or turn on ⚡ Auto"}</span>}
          {conv && props.projectName && <span className="chip static">▤ {props.projectName}</span>}
          {conv && <span className="chip static">✦ {model}</span>}
        </span>
        {conv && personas.length > 0 && (
          <select
            className="select"
            value={personaId}
            onChange={(e) => void changePersona(e.target.value)}
            disabled={busy}
            aria-label="Persona"
            title="Persona: a saved system prompt for this chat (overrides the project's persona)"
          >
            <option value="">Persona: project default</option>
            {personas.map((p) => (
              <option key={p.id} value={p.id}>
                Persona: {p.name}
              </option>
            ))}
          </select>
        )}
        <PaneMore on={!!props.compactHeader && !!conv}>
        {conv && !conv.temporary && messages.length > 1 && (
          <button className="btn btn-ghost" onClick={() => setMemOpen(true)} disabled={busy} title="The AI suggests what to remember from this chat; you choose what to keep">
            ✚ Remember
          </button>
        )}
        {conv && !conv.temporary && (
          <button
            className={"btn btn-ghost" + (conv.aboutOff ? "" : " btn-active")}
            onClick={() => void api.conversationOptions(conv.id, { aboutOff: !conv.aboutOff }).then(() => notifyConversationsChanged()).catch((e) => setError(errorText(e)))}
            title={conv.aboutOff ? "About you is off for this chat" : "About you is sent to the AI in this chat (Settings → About you)"}
          >
            👤 {conv.aboutOff ? "About you off" : "About you"}
          </button>
        )}
        {conv && (
          <button
            className={"btn btn-ghost" + (showSummary ? " btn-active" : "")}
            onClick={() => setShowSummary((s) => !s)}
            disabled={busy}
            title="Conversation summary (used to carry context to other models)"
          >
            ≡ Summary
          </button>
        )}
        {conv && !conv.temporary && messages.length > 0 && (
          <button className="btn btn-ghost" onClick={() => setSharing(true)} disabled={busy} title="Make a read-only link to this chat">
            ↗ Share
          </button>
        )}
        {conv && !conv.temporary && messages.length > 0 && (
          <button className="btn btn-ghost" onClick={() => void invoke("handoff_to_phone", { conversationId: conv.id }).then(() => setNotice("Sent: tap the notice on your phone to continue this chat there.")).catch((e) => setError(errorText(e)))} title="Continue this chat on your phone">
            📱 On phone
          </button>
        )}
        {conv && messages.length > 0 && (
          <span className="tt-wrap">
            <button className={"btn btn-ghost" + (exportOpen ? " btn-active" : "")} aria-haspopup="menu" aria-expanded={exportOpen} onClick={() => setExportOpen((v) => !v)} title="Save this chat as Markdown or PDF">⤓ Export</button>
            {exportOpen && (
              <span className="tt-menu down" role="menu">
                {(["md", "pdf"] as const).map((k) => (
                  <button key={k} role="menuitem" onClick={() => { setExportOpen(false); void exportChat(conv.title, messages, k).then((p) => p && setNotice(`Saved to ${p}`)).catch((e) => setError(errorText(e))); }}>
                    {k === "md" ? "Markdown (.md)" : "PDF (.pdf)"}
                  </button>
                ))}
              </span>
            )}
          </span>
        )}
        {conv && (
          <button
            className={"btn btn-ghost" + (actionsOn ? " btn-active" : "")}
            title="Computer actions: let the AI propose actions on this PC. You approve each one."
            onClick={() => {
              const next = !actionsOn;
              setActionsOn(next);
              void center.actionsSetEnabled(conv.id, next).then(() => notifyConversationsChanged());
            }}
          >
            🖱 {actionsOn ? "Actions on" : "Actions"}
          </button>
        )}
        {conv?.providerId === "claude-cli" && conv.cliSessionId && (
          <button className="btn btn-ghost" title="Open this chat as a Claude Code session in a terminal" onClick={() => void center.openClaudeSession(conv.id).catch((e) => setError(errorText(e)))}>
            ⧉ Claude Code
          </button>
        )}
        </PaneMore>
        <ConversationCost conversationId={conv?.id ?? null} busy={busy} />
        <button className="btn btn-ghost" onClick={() => props.onSelect(null)} disabled={busy} title="New chat">
          + New
        </button>
        {props.headerExtra}
        {props.onClose && (
          <button className="btn btn-ghost" onClick={props.onClose} disabled={busy} aria-label="Close pane" title="Close pane">
            ✕
          </button>
        )}
      </header>

      {showSummary && conversationId && (
        <SummaryPanel conversationId={conversationId} providerId={providerId} model={model} onClose={() => setShowSummary(false)} />
      )}
      {conv && synced && <SyncedChatBar conv={conv} continuesOn={aiName(providerId)} />}
      {messages.length === 0 && <div className="pe-spacer" aria-hidden />}
      <PaneMessages c={c} />

      <PaneComposer c={c} />
      {messages.length === 0 && (
        <div className="chat-after">
          {/* 5.6.10: starter cards and the Your AIs row were removed to give the new chat more room (owner). */}
          {pickup.length > 0 && (
            <div className="chat-pickup">
              <div className="row"><span className="chat-ais-label grow">PICK UP WHERE YOU LEFT OFF</span><button className="link-btn small" onClick={() => window.dispatchEvent(new Event("omnex:open-handoff"))}>See all →</button></div>
              <div className="chat-pickup-grid">
                {pickup.map((p) => (
                  <button key={`${p.source}:${p.id}`} className="chat-pickup-item" onClick={() => pickUp(p)} title={p.source === "omnex" ? "Open this chat" : "Start a new chat with this session's context"}>
                    <span className={"chat-pickup-icon src-" + p.source} aria-hidden>{p.source === "claude-code" ? "⌨" : p.source === "codex" ? "⌘" : "✦"}</span>
                    <span className="grow chat-pickup-text"><strong>{p.title}</strong><span className="muted small">{p.sub} · {agoShort(p.at)}</span></span>
                    <span className="chat-pickup-go" aria-hidden>↺</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      {messages.length === 0 && <div className="pe-spacer" aria-hidden />}
      {lastPf && messages.length > 0 && (
        <div className="context-meter" title="Context Window Monitor: estimated tokens of the last request vs. the model's window">
          <span className={"meter" + (ctxPct! >= 90 ? " meter-bad" : ctxPct! >= 70 ? " meter-warn" : "")}>
            <span style={{ width: `${ctxPct}%` }} />
          </span>
          <span className="muted small">
            {lastPf.kind === "cloud" ? "☁ cloud" : lastPf.kind === "local" ? "⌂ local" : "⚙ test"} · context ~
            {formatTokens(lastPf.estInputTokens)} / {formatTokens(lastPf.context.contextTokens)} ({ctxPct}%) · sent{" "}
            {lastPf.context.messagesSent} msg
            {lastPf.context.messagesDropped > 0 && `, ${lastPf.context.messagesDropped} dropped`}
            {lastPf.context.summaryUsed && " + summary"}
            {(lastPf.context.memories ?? 0) > 0 && ` · ${lastPf.context.memories} memories`}
            {(lastPf.context.docChunks ?? 0) > 0 && ` · ${lastPf.context.docChunks} doc passages`}
            {lastPf.kind === "cloud" && ` · est. ${lastPf.priceKnown ? formatUsd(lastPf.estCostUsd) : "price unknown"}`}
          </span>
        </div>
      )}

      {voiceOn && (
        <VoiceMode
          busy={busy}
          answer={(() => { const a = [...messages].reverse().find((m) => m.role === "assistant" && m.status === "complete"); return a ? { id: a.id, text: splitFollowups(a.content).body } : null; })()}
          onSend={(text) => void send("check", { text })}
          onClose={() => setVoiceOn(false)}
        />
      )}
      {memOpen && conversationId && <MemorySuggest conversationId={conversationId} providerId={providerId} model={model} onClose={() => setMemOpen(false)} />}
      {artifactKey && artifacts.length > 0 && (
        <ArtifactPanel artifacts={artifacts} openKey={artifactKey} conversationId={conversationId ?? ""} providerId={providerId} model={model} onClose={() => setArtifactKey(null)} onCanvas={(text, lang) => { setArtifactKey(null); setCanvas({ text, lang }); }} />
      )}
      {sharing && conv && <ShareDialog kind="chat" title={conv.title} messages={messages} onClose={() => setSharing(false)} />}
      {canvas && (
        <CanvasPanel initial={canvas.text} lang={canvas.lang} providerId={providerId} model={model} onClose={() => setCanvas(null)} onSendToChat={(text) => { setInput(text); setCanvas(null); }} />
      )}
      {editConfirm && (
        <ConfirmDialog
          title="Remove the later messages?"
          body={`Asking again from this message removes the ${editConfirm.removed} messages after it. The answer right after it is kept as an earlier version; the rest can't be brought back. To keep them, cancel and use ⑂ Branch from here instead.`}
          confirmLabel={`Remove ${editConfirm.removed} and ask again`}
          danger
          onConfirm={() => void saveEdit(editConfirm)}
          onCancel={() => setEditConfirm(null)}
        />
      )}
      {consent && (
        <PrivacyDialog
          preflight={consent.pf}
          onCancel={() => setConsent(null)}
          onRedact={consent.regenerate ? undefined : () => {
            // 5.12 (CHAT-02): Redact exists only for a new message; Retry offers Send anyway or Cancel.
            setConsent(null);
            void send("redact");
          }}
          onAllow={() => {
            const c = consent;
            setConsent(null);
            void (c.regenerate ? regenerate("allow", c.target) : send("allow"));
          }}
          onLocal={consent.regenerate ? undefined : () => {
            setConsent(null);
            void firstLocalModel().then((local) => (local ? send("check", { local }) : setError("No local model is running. Start Ollama or LM Studio in AI & Setup, then try again.")));
          }}
        />
      )}
    </section>
  );
}
