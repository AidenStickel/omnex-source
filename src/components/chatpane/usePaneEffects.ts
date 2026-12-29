// The chat pane's effects, in their original order: loading, live updates, queues, voice, broadcast, fallback.
// Split out of ChatPane.tsx (N200); the code is unchanged.

import { onBrowserChanged, type BrowserTask } from "../../lib/chrome";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { VOICE_CHAT, type VoiceChatOp } from "../../lib/voice/events";
import { splitFollowups } from "../ChatExtras";
import { useEffect, useRef } from "react";
import { api, ACTIONS_CHANGED, errorText, notifyConversationsChanged, onConversationsChanged, onConversationUpdated, type AttachmentInfo, type Privacy } from "../../lib/api";
import { scannedPdfPictures } from "../../lib/pdfPages";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { setPaneInfo } from "../../lib/chatShared";
import { multi, type Target } from "../../lib/multi";
import { setActiveProject } from "../Rotation";
import { PANE_BROADCAST } from "./parts";
import type { ChatPaneProps } from "./types";
import type { PaneState } from "./usePaneState";
import type { PaneActs } from "./paneActions";

export function usePaneEffects(c: PaneState & PaneActs & { props: ChatPaneProps }) {
  const { props, conversationId, conv, messages, setMessages, setInput, pending, setPending, pdfChecked, error, setError, setNotice, browserTask, setBrowserTask, streamId, setStreamId, sending, setSending, webOn, setWebOn, setDeepOn, setImageOn, setRunnerOnState, setVersions, setVerView, setEditing, setArtifactKey, setTempNext, setThinking, setDropping, focusedRef, sectionRef, setModelKeyState, setModelKey, lastPf, setLastPf, actionsOn, setActionsOn, loadActions, setPersonas, setPersonaId, setVotes, fallbackCheck, setFallbackCheck, fallbackTried, paneId, streamMsgId, streamIdRef, busyRef, genRef, ownSelect, researchIdRef, setResearching, scroller, pendingReload, reload, answerIds, providerId, model, setPickup, busy, offlineQ, setOfflineQ, queued, setQueued, send, regenerate, stop } = c;
  useEffect(() => {
    // 5.12 (CHAT-40): a new chat starts with Code & files off (it no longer inherits the last chat's).
    if (!conversationId) return void (busyRef.current || setRunnerOnState(false));
    api.settingsAll().then((s) => setRunnerOnState(s[`runner.on.${conversationId}`] === "1")).catch(() => {});
  }, [conversationId]);
  // 5.9 (N90): project rules for account rotation follow the open chat.
  useEffect(() => setActiveProject(conv?.projectId ?? null), [conv?.projectId]);
  useEffect(() => {
    for (const a of pending) {
      if (a.mime !== "application/pdf" || pdfChecked.current.has(a.id)) continue;
      pdfChecked.current.add(a.id);
      void scannedPdfPictures(a)
        .then((pics) => { if (pics.length) { setPending((p) => [...p, ...pics]); setNotice(`${a.name} is a scanned PDF, so pictures of its first ${pics.length} page(s) were added.`); } })
        .catch(() => {});
    }
  }, [pending]);
  useEffect(() => {
    if (!browserTask) return;
    const un = onBrowserChanged((what, data) => { if (what === "task" && (data as BrowserTask)?.id === browserTask.id) setBrowserTask(data as BrowserTask); });
    return () => { void un.then((f) => f()); };
  }, [browserTask?.id]);
  useEffect(() => {
    let un: (() => void) | null = null;
    getCurrentWebview()
      .onDragDropEvent((e) => {
        // 5.12 (UI-05): AI Chat stays mounted on every page; a file dropped on Notes or Documents must not
        // also land in the hidden chat's composer.
        const el = sectionRef.current;
        if (!focusedRef.current || !el || el.offsetParent === null || el.closest("[hidden]")) return;
        const p = e.payload;
        if (p.type === "over" || p.type === "enter") setDropping(true);
        else if (p.type === "leave") setDropping(false);
        else if (p.type === "drop") {
          setDropping(false);
          if (p.paths.length) invoke<AttachmentInfo[]>("attachments_from_paths", { paths: p.paths }).then((a) => setPending((x) => [...x, ...a])).catch((err) => setError(errorText(err)));
        }
      })
      .then((f) => { un = f; })
      .catch(() => {});
    return () => un?.();
  }, []);
  // 5.6: Overview's Daily digest puts its prompt in the (left/only) chat box.
  useEffect(() => {
    if (props.label === "Right") return;
    // 5.9 (N93): the detail may also carry the AI to continue on ({ text, modelKey }). Companion Part 1d: and files
    // to attach (a file dropped on the companion, src/lib/companion/bridge1d.ts).
    const h = (e: Event) => {
      const d = (e as CustomEvent<string | { text: string; modelKey?: string; paths?: string[] }>).detail;
      if (typeof d === "string") return setInput(d);
      setInput(d.text);
      if (d.modelKey) setModelKey(d.modelKey);
      if (d.paths?.length) invoke<AttachmentInfo[]>("attachments_from_paths", { paths: d.paths }).then((a) => setPending((x) => [...x, ...a])).catch((err) => setError(errorText(err)));
    };
    window.addEventListener("omnex:prefill-composer", h);
    return () => window.removeEventListener("omnex:prefill-composer", h);
  }, [props.label]);
  useEffect(() => {
    if (props.modelKey) setModelKeyState(props.modelKey);
  }, [props.modelKey]);
  useEffect(() => setActionsOn(!!conv?.actionsEnabled), [conv?.id, conv?.actionsEnabled]);
  useEffect(() => {
    loadActions();
    const un = listen<{ conversationId: string }>(ACTIONS_CHANGED, (e) => e.payload?.conversationId === conversationId && loadActions());
    return () => {
      void un.then((f) => f());
    };
  }, [conversationId, loadActions]);
  useEffect(() => {
    multi.personas().then(setPersonas).catch(() => {});
  }, []);
  useEffect(() => {
    setPersonaId("");
    if (conversationId) multi.personaAssigned("conversation", conversationId).then((p) => setPersonaId(p ?? "")).catch(() => {});
  }, [conversationId]);
  // Load history when the conversation changes.
  useEffect(() => {
    const own = conversationId !== null && conversationId === ownSelect.current;
    ownSelect.current = null;
    // A conversation this pane just created mid-send keeps its notices and meter.
    if (busyRef.current && own) return;
    if (busyRef.current) {
      // 5.12 (CHAT-03): another chat was opened mid-answer; stop showing this one's stream here.
      genRef.current += 1;
      streamMsgId.current = null;
      streamIdRef.current = null;
      researchIdRef.current = null;
      busyRef.current = false;
      pendingReload.current = false;
      setStreamId(null);
      setSending(false);
      setResearching(false);
    }
    const dropped = own ? 0 : queued.length + offlineQ.length;
    if (!own) {
      // Queued and waiting messages were typed for the chat you left; they never go to this one.
      setQueued([]);
      setOfflineQ([]);
      // 5.12 (CHAT-09): research and image modes don't carry over to another chat.
      setWebOn(false);
      setDeepOn(false);
      setImageOn(false);
    }
    setError(null);
    setNotice(null);
    setLastPf(null);
    setVerView({});
    setEditing(null);
    setArtifactKey(null);
    if (dropped > 0) setNotice(`${dropped} queued message${dropped === 1 ? " was" : "s were"} cleared: they were typed for the chat you left.`);
    if (!conversationId) {
      setMessages([]);
      setVersions([]);
      return;
    }
    reload();
  }, [conversationId, reload]); // eslint-disable-line react-hooks/exhaustive-deps
  // 5.8: versions change when an answer finishes (Retry keeps the old one).
  useEffect(() => {
    if (!streamId && !sending && conversationId) api.messageVersions(conversationId).then(setVersions).catch(() => {});
  }, [streamId, sending, conversationId, messages.length]);
  // 5.8: the chat's thinking level; temporary chats are removed once you move on.
  useEffect(() => setThinking(conv?.thinking ?? ""), [conv?.id, conv?.thinking]);
  useEffect(() => {
    if (props.conversations.some((c) => c.temporary && c.id !== conversationId)) {
      void api.temporaryPurge(conversationId ?? null).then((n) => { if (n > 0) void notifyConversationsChanged(); }).catch(() => {});
    }
    if (conversationId) setTempNext(false);
  }, [conversationId]); // eslint-disable-line react-hooks/exhaustive-deps
  // Follow the conversation's saved model.
  useEffect(() => {
    if (conv) setModelKey(`${conv.providerId}::${conv.model}`);
  }, [conv?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Changes from other windows, automation or live sync (5.11). While an answer streams here, the
  // reload waits until it finishes, so the streaming text isn't replaced mid-answer.
  useEffect(() => {
    const un = onConversationUpdated((id) => {
      if (id !== conversationId) return;
      if (busyRef.current) pendingReload.current = true;
      else reload();
    });
    return () => {
      void un.then((f) => f());
    };
  }, [conversationId, reload]);
  useEffect(() => {
    if (!streamId && !sending && pendingReload.current) {
      pendingReload.current = false;
      reload();
    }
  }, [streamId, sending, reload]);
  // A conversation deleted here or in another window closes in this pane.
  useEffect(() => {
    const un = onConversationsChanged(({ deletedIds }) => {
      if (conversationId && deletedIds?.includes(conversationId)) {
        if (streamIdRef.current) void api.chatCancel(streamIdRef.current);
        if (researchIdRef.current) void api.chatCancel(researchIdRef.current);
        genRef.current += 1;
        streamIdRef.current = null;
        streamMsgId.current = null;
        busyRef.current = false;
        setStreamId(null);
        setSending(false);
        props.onSelect(null);
      }
    });
    return () => {
      void un.then((f) => f());
    };
  }, [conversationId, props]);
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [messages]);
  useEffect(() => {
    if (!answerIds) return setVotes({});
    multi.votes(answerIds.split(",")).then(setVotes).catch(() => {});
  }, [answerIds]);
  useEffect(() => {
    if (messages.length > 0 || props.label === "Right") return;
    let live = true;
    const label: Record<string, string> = { "claude-code": "Claude Code", codex: "Codex", claude: "Claude", chatgpt: "ChatGPT" };
    const omnex = [...props.conversations].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3).map((c) => ({ source: "omnex", id: c.id, title: c.title, sub: "Omnex", at: c.updatedAt }));
    setPickup(omnex.slice(0, 3));
    invoke<{ items: { source: string; id: string; title: string; folder: string | null; updatedAt: number }[] }>("handoff_list")
      .then((r) => {
        if (!live) return;
        const ext = (r.items ?? []).filter((i) => i.source === "claude-code" || i.source === "codex").slice(0, 2).map((i) => ({ source: i.source, id: i.id, title: i.title, sub: label[i.source] ?? i.source, at: i.updatedAt }));
        setPickup([...ext, ...omnex].sort((a, b) => b.at - a.at).slice(0, 3));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length === 0, props.conversations.length]);
  useEffect(() => {
    if (!props.focused && props.label !== "") return;
    const files = messages.flatMap((m) => m.attachments.map((a) => ({ name: a.name, bytes: a.sizeBytes, kind: a.kind })));
    setPaneInfo({
      conversationId: conversationId ?? null, title: conv?.title ?? "New chat", model: model ?? "", providerId: providerId ?? "", webOn, actionsOn,
      ctx: lastPf ? { est: lastPf.estInputTokens, window: lastPf.context.contextTokens, sent: lastPf.context.messagesSent, dropped: lastPf.context.messagesDropped, memories: lastPf.context.memories ?? 0, docChunks: lastPf.context.docChunks ?? 0, summary: !!lastPf.context.summaryUsed, kind: lastPf.kind } : null,
      files: files.slice(-20),
      outputTokens: messages.reduce((t, m) => t + (m.outputTokens ?? 0), 0),
      costUsd: messages.reduce((t, m) => t + (m.costUsd ?? 0), 0),
    });
  }, [props.focused, props.label, conversationId, conv?.title, model, providerId, webOn, actionsOn, lastPf, messages]);
  useEffect(() => {
    if (!offlineQ.length) return;
    const retry = () => {
      if (busyRef.current || !navigator.onLine) return;
      const [next, ...rest] = offlineQ;
      setOfflineQ(rest);
      void sendRef.current("check", { text: next });
    };
    const t = window.setInterval(retry, 30_000);
    window.addEventListener("online", retry);
    return () => { window.clearInterval(t); window.removeEventListener("online", retry); };
  }, [offlineQ]);
  useEffect(() => {
    if (busy || queued.length === 0 || error) return;
    const t = window.setTimeout(() => {
      if (busyRef.current) return;
      const [next, ...rest] = queued;
      setQueued(rest);
      void sendRef.current("check", { text: next });
    }, 400);
    return () => window.clearTimeout(t);
  }, [busy, queued, error]);
  // Send to both panes (44): the other pane sends the same text with its own model.
  const sendRef = useRef(send);
  sendRef.current = send;
  // 5.9: quick entry over any app sends its question (and screenshots) through the left/only pane.
  useEffect(() => {
    if (props.label === "Right") return;
    const h = (e: Event) => {
      const d = (e as CustomEvent<{ text: string; attachments: AttachmentInfo[] }>).detail;
      void sendRef.current("check", { text: d.text || "What's in this screenshot?", attachments: d.attachments });
    };
    window.addEventListener("omnex:quick-send", h);
    return () => window.removeEventListener("omnex:quick-send", h);
  }, [props.label]);
  // Voice control (lib/voice/registry.ts): send, stop, switch the model and read the last answer, left/only pane.
  const voiceRef = useRef({ stop, regenerate, messages, busy: () => busyRef.current, conv: { id: conversationId ?? null, title: conv?.title ?? "" } });
  voiceRef.current = { stop, regenerate, messages, busy: () => busyRef.current, conv: { id: conversationId ?? null, title: conv?.title ?? "" } };
  useEffect(() => {
    if (props.label === "Right") return;
    const last = () => [...voiceRef.current.messages].reverse().find((m) => m.role === "assistant" && m.status === "complete");
    const h = (e: Event) => {
      const d = (e as CustomEvent<VoiceChatOp>).detail;
      if (d.op === "send") void sendRef.current("check", d.text ? { text: d.text } : undefined);
      else if (d.op === "stop") void voiceRef.current.stop();
      else if (d.op === "regenerate") void voiceRef.current.regenerate();
      else if (d.op === "conv") d.reply(voiceRef.current.conv);
      else if (d.op === "model") setModelKey(d.key);
      else if (d.op === "last") { const a = last(); d.reply(a ? splitFollowups(a.content).body : ""); }
      else if (d.op === "status") { const a = last(); d.reply({ busy: voiceRef.current.busy(), lastId: a?.id ?? null, lastText: a ? splitFollowups(a.content).body : "" }); }
    };
    window.addEventListener(VOICE_CHAT, h);
    return () => window.removeEventListener(VOICE_CHAT, h);
  }, [props.label, setModelKey]);
  const sendBoth = props.sendBoth;
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent<{ from: string; text: string }>).detail;
      if (!sendBoth || d.from === paneId.current) return;
      if (busyRef.current) {
        setNotice("This pane was busy, so the message sent to both panes was skipped here.");
        return;
      }
      void sendRef.current("check", { text: d.text, fromBroadcast: true });
    };
    window.addEventListener(PANE_BROADCAST, h);
    return () => window.removeEventListener(PANE_BROADCAST, h);
  }, [sendBoth]);
  // Automatic Fallback (52): retry once on the next model in the user's list.
  const regenRef = useRef<(p?: Privacy, t?: Target) => Promise<void>>(async () => {});
  useEffect(() => {
    const err = fallbackCheck;
    if (!err) return;
    setFallbackCheck(null);
    if (fallbackTried.current.length >= 1) return;
    multi
      .fallbackNext(providerId, model, conversationId, err, fallbackTried.current)
      .then((t) => {
        if (!t) return;
        fallbackTried.current.push(`${providerId}::${model}`);
        setNotice(`${t.note}.`);
        setModelKey(`${t.providerId}::${t.model}`);
        void regenRef.current("check", { providerId: t.providerId, model: t.model });
      })
      .catch(() => {});
  }, [fallbackCheck]); // eslint-disable-line react-hooks/exhaustive-deps
  regenRef.current = regenerate;
  return { sendRef };
}
