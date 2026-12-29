// The chat pane's composer: notices, attachments, queues and the message box with its buttons.
// Split out of ChatPane.tsx (N200); the code is unchanged.

import { TaskCard } from "../../pages/BrowserPage";
import { StylePicker, ThinkingPicker } from "../ChatExtras";
import { ModelPicker } from "../ModelPicker";
import { openChatGpt } from "../../pages/ChatGptPage";
import { SlashMenu, TextToolsMenu } from "../ChatTools";
import { AccountChip } from "../AccountChip";
import { TemplatePicker } from "../TemplatePicker";
import { LocalTuningButton } from "../LocalTuningButton";
import { CostPreview } from "../CostWidgets";
import { kb, AttachThumb, wantsImage, autoRoutesImage } from "./parts";
import type { PaneCtx } from "./types";
import { lazy, Suspense } from "react";

// Local AI skills (lazy): the composer's picker and this chat's run cards, for local models only.
const SkillPicker = lazy(() => import("../localskills/ChatSkills").then((m) => ({ default: m.SkillPicker })));
const SkillCards = lazy(() => import("../localskills/ChatSkills"));
const LOCAL = ["ollama", "lmstudio", "llamacpp", "jan", "gpt4all", "local-openai"];

export function PaneComposer({ c }: { c: PaneCtx }) {
  const { props, conversationId, messages, input, setInput, pending, error, setError, notice, setNotice, browserTask, setBrowserTask, streamId, sending, webOn, setWebOn, deepOn, setDeepOn, libraryOn, setLibraryOn, imageOn, setImageOn, runnerOn, thinking, voiceOn, setVoiceOn, dropping, talking, transcribing, modelKey, markActive, auto, setAuto, improved, setImproved, improving, researching, providerId, model, busy, offlineQ, setOfflineQ, queued, setQueued, toggleRunner, runInBrowser, onPaste, talkStart, talkStop, send, improvePrompt, setThinkingLevel, stop, attach, unattach, changeModel, onKey, queueMessage } = c;
  return (
    <>
      {notice && (
        <div className="alert" role="status" onClick={() => setNotice(null)}>
          {notice}
        </div>
      )}
      {error && (
        <div className="alert alert-error" role="alert" onClick={() => setError(null)}>
          {error}
        </div>
      )}

      {pending.length > 0 && (
        <div className="chips composer-chips">
          {pending.map((a) => (
            <span key={a.id} className="chip attach-chip">
              {a.kind === "image" ? <AttachThumb id={a.id} /> : "📄"} {a.name} <span className="muted">{kb(a.sizeBytes)}</span>
              <button className="link-btn" onClick={() => void unattach(a)} aria-label={`Remove ${a.name}`}>
                ✕
              </button>
            </span>
          ))}
        </div>
      )}
      {improved && (
        <div className="alert improve-box" role="status">
          <div className="small muted">
            Improved by {improved.model} (local){improved.note ? ` · ${improved.note}` : ""}
          </div>
          <div className="improve-text">{improved.text}</div>
          <div className="row">
            <button
              className="btn btn-sm btn-primary"
              onClick={() => {
                setInput(improved.text);
                setImproved(null);
              }}
            >
              Use it
            </button>
            <button className="btn btn-sm" onClick={() => setImproved(null)}>
              Keep mine
            </button>
          </div>
        </div>
      )}
      {!imageOn && wantsImage(input) && (
        <div className="image-hint" role="status">
          <span className="grow small">{autoRoutesImage(input) ? "🖼 Omnex will make this picture with its image engine when you send." : "🖼 Looks like a picture request. Send asks the chat AI."}</span>
          {!autoRoutesImage(input) && <button className="btn btn-sm" disabled={busy} onClick={() => void send("check", { image: true })} title="Make it with Omnex's image engine instead">Make it as a picture</button>}
          <button className="btn btn-sm" onClick={() => { openChatGpt({ prompt: input.trim(), conversationId }); setInput(""); }} title="Make it in ChatGPT on your own plan, then save it here">Make it in ChatGPT (your plan)</button>
        </div>
      )}
      <CostPreview providerId={providerId} model={model} chars={input.length} />
      {offlineQ.length > 0 && (
        <div className="chips composer-chips queued-chips" aria-label="Waiting for a connection">
          {offlineQ.map((q, i) => (
            <span key={i + q} className="chip queued-chip" title={q}>
              <span className="muted small">⏳ offline</span> {q.length > 60 ? q.slice(0, 60) + "…" : q}
              <button className="link-btn" onClick={() => setOfflineQ((x) => x.filter((_, j) => j !== i))} aria-label="Remove waiting message">✕</button>
            </span>
          ))}
        </div>
      )}
      {queued.length > 0 && (
        <div className="chips composer-chips queued-chips" aria-label="Queued messages">
          {queued.map((q, i) => (
            <span key={i + q} className="chip queued-chip" title={q}>
              <span className="muted small">{i === 0 ? "Next" : `#${i + 1}`}</span> {q.length > 60 ? q.slice(0, 60) + "…" : q}
              <button className="link-btn" onClick={() => setQueued((x) => x.filter((_, j) => j !== i))} aria-label="Remove queued message">✕</button>
            </span>
          ))}
          {error && <button className="link-btn small" onClick={() => setError(null)}>Resume queue</button>}
        </div>
      )}
      {dropping && <div className="drop-hint" aria-hidden>Drop files or folders to attach them</div>}
      {browserTask && (
        <div className="chat-browser-task">
          <TaskCard t={browserTask} onMsg={(m) => setNotice(m)} />
          {!["running", "waiting", "queued"].includes(browserTask.status) && <button className="link-btn small" onClick={() => setBrowserTask(null)}>Hide</button>}
        </div>
      )}
      {LOCAL.includes(providerId) && <Suspense fallback={null}><SkillCards conversationId={conversationId} /></Suspense>}
      <div className="composer cp-box">
        <SlashMenu input={input} onPick={(cmd) => setInput(`${cmd} `)} />
        <textarea
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            markActive();
          }}
          onKeyDown={onKey}
          onPaste={onPaste}
          placeholder="Ask anything…  (Enter to send, Shift+Enter for a new line)"
          rows={messages.length === 0 ? 3 : 2}
          aria-label="Message"
        />
        <div className="cp-bar">
          <button className="btn btn-ghost cp-plus" onClick={() => void attach()} disabled={busy} title="Attach files" aria-label="Attach files">
          ＋
        </button>
          <TemplatePicker current={input} onInsert={(text) => setInput(input ? input + "\n" + text : text)} />
          <TextToolsMenu text={input} providerId={providerId} model={model} conversationId={conversationId} onResult={setInput} disabled={busy} />
          <button
          className={"btn btn-ghost" + (webOn || deepOn ? " btn-active" : "")}
          onClick={() => { if (deepOn) { setDeepOn(false); setWebOn(false); } else if (webOn) { setWebOn(false); setDeepOn(true); } else setWebOn(true); }}
          disabled={busy}
          aria-pressed={webOn || deepOn}
          title={deepOn ? "Deep research on: the AI plans several searches, Omnex reads up to 12 sources and you get a cited report. Click to turn off." : webOn ? "Web research on (click again for Deep research): Omnex searches the web, reads the top pages and the AI cites them [1]. The search words leave this PC." : "Research the web for this message (free search, cited sources)"}
          aria-label="Web research"
        >
          🌐{deepOn ? " Deep research" : webOn ? " Web" : ""}
        </button>
          <button
            className={"btn btn-ghost" + (libraryOn ? " btn-active" : "")}
            onClick={() => { const on = !libraryOn; setLibraryOn(on); localStorage.setItem("omnex.chat.library", on ? "1" : "0"); }}
            disabled={busy}
            aria-pressed={libraryOn}
            title={libraryOn ? "Library on: Omnex searches the archives on this PC first and gives the AI the top 3 passages, with the article and date. Works offline. Click to turn off." : "Answer from your offline library (Wikipedia, code docs and more from Installs, Library). Nothing leaves this PC for the search."}
            aria-label="Library"
          >
            📚{libraryOn ? " Library" : ""}
          </button>
          <button
            className={"btn btn-ghost" + (runnerOn ? " btn-active" : "")}
            onClick={toggleRunner}
            disabled={busy}
            aria-pressed={runnerOn}
            title={runnerOn ? "Code & files on: the AI can run code on this chat's files in a sealed sandbox (no internet), draw charts and make Word, Excel, PowerPoint and PDF files. Click to turn off." : "Let the AI run code, analyze your files, draw charts and make Word, Excel, PowerPoint and PDF files"}
            aria-label="Code and files"
          >
            ⚙{runnerOn ? " Code & files" : ""}
          </button>
          <button
          className="btn btn-ghost"
          onClick={() => void improvePrompt()}
          disabled={busy || improving || !input.trim()}
          title="Improve this prompt with a local model (Ollama / LM Studio). Nothing leaves this PC."
          aria-label="Improve prompt"
        >
          {improving ? "…" : "✎"}
        </button>
          {LOCAL.includes(providerId) && <LocalTuningButton />}
          {LOCAL.includes(providerId) && <Suspense fallback={null}><SkillPicker conversationId={conversationId} disabled={busy} onUse={(n) => setInput(`/${n} ${input.replace(/^\/\S+\s*/, "")}`)} /></Suspense>}
          <button className={"btn btn-ghost" + (imageOn ? " btn-active" : "")} onClick={() => setImageOn((v) => !v)} disabled={busy} aria-pressed={imageOn} title={imageOn ? "Image on: your next message makes a picture (local engine first). Click to turn off." : "Make an image from your next message"} aria-label="Image">
            🖼{imageOn ? " Image" : ""}
          </button>
          <button className="btn btn-ghost" onClick={runInBrowser} disabled={busy || !input.trim()} title="Do it in the browser: Claude or ChatGPT does this in your own Chrome or Edge through the Omnex extension, and asks before risky steps" aria-label="Do it in the browser">
            🧭
          </button>
          {props.onToggleSendBoth && (
            <button
              className={"btn btn-ghost" + (props.sendBoth ? " btn-active" : "")}
              onClick={props.onToggleSendBoth}
              title="Send to both panes: messages sent here also go to the other pane, using its model"
              aria-pressed={!!props.sendBoth}
            >
              ⇉ Both
            </button>
          )}
          {props.projectName && <span className="chip static cp-project" title="New chats are saved in this project">▤ {props.projectName}</span>}
          <span className="grow" />
          <StylePicker providerId={providerId} model={model} disabled={busy} />
          <ThinkingPicker value={thinking} onChange={(v) => void setThinkingLevel(v)} disabled={busy} />
          <ModelPicker value={modelKey} onChange={(v) => void changeModel(v)} disabled={busy || auto} quick onQuick={(q) => { if (q === "thinking") void setThinkingLevel("high"); else if (q === "fast") void setThinkingLevel("off"); }} />
          {!auto && (providerId === "claude-cli" || providerId === "codex-cli") && <AccountChip provider={providerId} disabled={busy} />}
          <button
            className={"btn btn-ghost cp-auto" + (auto ? " btn-active" : "")}
            onClick={() => setAuto((a) => !a)}
            disabled={busy}
            title="Auto: Omnex picks the model for each message by your router rules (Settings → Multi-AI), context size, Local-First and price. No AI is used to decide."
          >
            ⚡ {auto ? "Auto on" : "Auto"}
          </button>
          <button
          className={"btn btn-ghost" + (talking ? " btn-active" : "")}
          onMouseDown={() => void talkStart()}
          onMouseUp={() => void talkStop()}
          onMouseLeave={() => talking && void talkStop()}
          disabled={busy || transcribing}
          title="Hold to talk: speak, then let go. Your words appear in the message box (local speech-to-text first; set it up in Settings → General)."
          aria-label="Push to talk"
        >
          {transcribing ? "…" : talking ? "● Rec" : "🎙"}
        </button>
          <button className={"btn btn-ghost" + (voiceOn ? " btn-active" : "")} onClick={() => setVoiceOn((v) => !v)} title="Voice mode: talk hands-free; answers are read aloud" aria-label="Voice mode">
            ◉
          </button>
          {busy && input.trim() && (
            <button className="btn btn-ghost" onClick={queueMessage} title="Queue this message: it sends when the current answer finishes (Enter)">
              ⏎ Queue
            </button>
          )}
          {streamId || researching ? (
          <button className="btn btn-danger" onClick={() => void stop()} title={researching && !streamId ? "Stop the research" : "Stop the answer"}>
            ■
          </button>
        ) : (
          <button className="btn btn-primary" onClick={() => void send()} disabled={busy || (!input.trim() && pending.length === 0)}>
            <span className="send-label" aria-label="Send">{sending ? "…" : "↑"}</span>
          </button>
        )}
        </div>
      </div>
    </>
  );
}
