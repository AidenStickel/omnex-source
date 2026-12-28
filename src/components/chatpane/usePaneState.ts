// The chat pane's state: every useState, useRef and useCallback, plus values computed from them.
// Split out of ChatPane.tsx (N200); the code is unchanged.

import { type BrowserTask } from "../../lib/chrome";
import { findArtifacts } from "../ChatExtras";
import type { MessageVersion } from "../../lib/api";
import { Recorder } from "../../lib/speech";
import { useCallback, useRef, useState } from "react";
import { api, automation, center, type ComputerAction, errorText, notifyConversationsChanged, type AttachmentInfo, type ChatEvent, type Message, type Preflight } from "../../lib/api";
import { loadPassages, type LibraryPassage } from "../../lib/library";
import { useGreeting } from "../../lib/greeting";
import { type Persona, type Target } from "../../lib/multi";
import { syncSource } from "../LiveSync";
import { DEFAULT_MODEL } from "./parts";
import { liveKey } from "../../lib/smartPickKey";
import type { ChatPaneProps } from "./types";

export function usePaneState(props: ChatPaneProps) {
  const { conversationId } = props;
  const conv = props.conversations.find((c) => c.id === conversationId) ?? null;
  // 5.11: a chat synced from claude.ai / ChatGPT (or Claude Code / Codex): each message shows where it was written.
  const synced = !!syncSource(conv);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<AttachmentInfo[]>([]);
  // 5.9: a scanned PDF (no text) gets pictures of its first pages, so the AI can still read it.
  const pdfChecked = useRef(new Set<string>());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // 5.11 (N166): "Do it in the browser" hands the message to a browser task; its live card shows above the composer.
  const [browserTask, setBrowserTask] = useState<BrowserTask | null>(null);
  const [streamId, setStreamId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // 5.6: research the web for this message and cite the sources.
  const [webOn, setWebOn] = useState(false);
  // 5.8 (N59): deep research (several searches, a cited report).
  const [deepOn, setDeepOn] = useState(false);
  // 5.14 (N187): search the offline library on this PC first and give the AI the top 3 passages. Stays on.
  const [libraryOn, setLibraryOn] = useState(() => localStorage.getItem("omnex.chat.library") === "1");
  const [libPassages, setLibPassages] = useState<Record<string, LibraryPassage[]>>(loadPassages);
  // 5.8 (N61): the next message makes an image instead of a text answer.
  const [imageOn, setImageOn] = useState(false);
  // 5.9: Code & files (the sealed code runner) for this chat; saved per chat.
  const [runnerOn, setRunnerOnState] = useState(false);
  const [memOpen, setMemOpen] = useState(false);
  // 5.8: answer versions, editing your messages, Artifacts, Canvas, temporary chats, thinking level.
  const [versions, setVersions] = useState<MessageVersion[]>([]);
  const [verView, setVerView] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [artifactKey, setArtifactKey] = useState<string | null>(null);
  const [canvas, setCanvas] = useState<{ text: string; lang: string } | null>(null);
  const [tempNext, setTempNext] = useState(false);
  const [thinking, setThinking] = useState("");
  const [voiceOn, setVoiceOn] = useState(false);
  // 5.8 (N64): drop files on the focused chat, or paste a screenshot into the message box.
  const [dropping, setDropping] = useState(false);
  const focusedRef = useRef(props.focused);
  focusedRef.current = props.focused;
  const sectionRef = useRef<HTMLElement>(null);
  // 5.6 push-to-talk: hold the mic button, speak, release.
  const recorder = useRef<Recorder | null>(null);
  const [talking, setTalking] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  // A saved key naming the removed Mock AI (or nothing usable) opens as Smart pick (liveKey).
  const [modelKey, setModelKeyRaw] = useState(liveKey(props.modelKey ?? props.defaultModel ?? DEFAULT_MODEL));
  const setModelKeyState = useCallback((k: string) => setModelKeyRaw(liveKey(k)), []);
  const onModelKeyChange = props.onModelKeyChange;
  const setModelKey = useCallback(
    (k: string) => {
      const v = liveKey(k);
      setModelKeyRaw(v);
      onModelKeyChange?.(v);
    },
    [onModelKeyChange],
  );
  // Smart Idle Detection (10): tell automation the user is active here.
  const lastActive = useRef(0);
  const markActive = useCallback(() => {
    if (!conversationId || Date.now() - lastActive.current < 10_000) return;
    lastActive.current = Date.now();
    void automation.userActive(conversationId).catch(() => {});
  }, [conversationId]);
  const [consent, setConsent] = useState<{ pf: Preflight; regenerate: boolean; target?: Target } | null>(null);
  // 5.12 (CHAT-01): an edit that would also remove later messages waits for this confirmation.
  const [editConfirm, setEditConfirm] = useState<{ id: string; text: string; removed: number } | null>(null);
  const [lastPf, setLastPf] = useState<Preflight | null>(null);
  const [showSummary, setShowSummary] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [actions, setActions] = useState<ComputerAction[]>([]);
  const [actionsOn, setActionsOn] = useState(false);
  const loadActions = useCallback(() => {
    if (!conversationId) return setActions([]);
    center.actions(conversationId).then(setActions).catch(() => {});
  }, [conversationId]);
  // 4.9 Multi-AI: Auto router, fallback, personas, scoring, prompt improver.
  const [auto, setAuto] = useState(false);
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [personaId, setPersonaId] = useState("");
  const [votes, setVotes] = useState<Record<string, number>>({});
  const [improved, setImproved] = useState<{ text: string; note: string | null; model: string } | null>(null);
  const [improving, setImproving] = useState(false);
  const [fallbackCheck, setFallbackCheck] = useState<string | null>(null);
  const fallbackTried = useRef<string[]>([]);
  const paneId = useRef(Math.random().toString(36).slice(2));
  const streamMsgId = useRef<string | null>(null);
  const streamIdRef = useRef<string | null>(null);
  const busyRef = useRef(false);
  // 5.12 (CHAT-03): the live view belongs to one conversation. Opening another chat mid-answer detaches it
  // (the answer keeps streaming into its own chat in the background); events of a detached send are ignored.
  const genRef = useRef(0);
  const ownSelect = useRef<string | null>(null);
  // 5.12 (CHAT-21): research (web or deep) runs before the stream starts; this id stops it.
  const researchIdRef = useRef<string | null>(null);
  const [researching, setResearching] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const pendingReload = useRef(false);
  const reload = useCallback(() => {
    if (!conversationId || busyRef.current) return;
    api.messages(conversationId).then(setMessages).catch((e) => setError(errorText(e)));
    api.messageVersions(conversationId).then(setVersions).catch(() => {});
  }, [conversationId]);
  const artifacts = findArtifacts(messages);
  const onEvent = useCallback((e: ChatEvent) => {
    if (e.event === "started") {
      streamMsgId.current = e.data.messageId;
      streamIdRef.current = e.data.streamId;
      setStreamId(e.data.streamId);
    } else if (e.event === "delta") {
      const id = streamMsgId.current;
      setMessages((ms) => ms.map((m) => (m.id === id ? { ...m, content: m.content + e.data.text } : m)));
    } else if (e.event === "reasoning") {
      // 5.8.4: visible reasoning, shown folded above the answer.
      const id = streamMsgId.current;
      setMessages((ms) => ms.map((m) => (m.id === id ? { ...m, reasoning: (m.reasoning ?? "") + e.data.text } : m)));
    } else {
      const id = streamMsgId.current;
      const u = e.data.usage;
      setMessages((ms) =>
        ms.map((m) =>
          m.id === id
            ? {
                ...m,
                status: e.data.status,
                error: e.data.error,
                inputTokens: u?.inputTokens ?? null,
                outputTokens: u?.outputTokens ?? null,
                costUsd: u?.costUsd ?? null,
              }
            : m,
        ),
      );
      streamMsgId.current = null;
      streamIdRef.current = null;
      busyRef.current = false;
      setStreamId(null);
      setSending(false);
      void notifyConversationsChanged();
      // Automatic Fallback (52): checked after the stream ends.
      if (e.data.status === "error" && e.data.error) setFallbackCheck(e.data.error);
    }
  }, []);
  // Thumbs up/down for answers (59): each answer's score row has the message id.
  const answerIds = messages.filter((m) => m.role === "assistant" && m.status !== "streaming").map((m) => m.id).join(",");
  const [providerId, model] = modelKey.split("::");
  const greeting = useGreeting();
  const [pickup, setPickup] = useState<{ source: string; id: string; title: string; sub: string; at: number }[]>([]);
  const busy = sending || streamId !== null;
  // 5.9: the offline queue (messages waiting for a connection), retried every 30 s and when you go online.
  const [offlineQ, setOfflineQ] = useState<string[]>([]);
  // 5.8.4 (N130): messages typed while the AI answers; each sends when the previous answer finishes.
  const [queued, setQueued] = useState<string[]>([]);
  // 5.12 (CHAT-27): code from an answer that read web pages or newly attached files waits for a click
  // (Run) instead of running by itself, since that content could steer what the code does.
  const researched = useRef(new Set<string>());
  const anchorOf: Record<string, string> = {};
  {
    let lastUser = "";
    for (const m of messages) {
      if (m.role === "user") lastUser = m.id;
      else if (m.role === "assistant") anchorOf[m.id] = lastUser;
    }
  }
  const last = [...messages].reverse().find((m) => m.role !== "system");
  const ctxPct = lastPf ? Math.min(100, Math.round((lastPf.estInputTokens / Math.max(1, lastPf.context.contextTokens)) * 100)) : null;
  return { conversationId, conv, synced, messages, setMessages, input, setInput, pending, setPending, pdfChecked, error, setError, notice, setNotice, browserTask, setBrowserTask, streamId, setStreamId, sending, setSending, webOn, setWebOn, deepOn, setDeepOn, libraryOn, setLibraryOn, libPassages, setLibPassages, imageOn, setImageOn, runnerOn, setRunnerOnState, memOpen, setMemOpen, versions, setVersions, verView, setVerView, editing, setEditing, artifactKey, setArtifactKey, canvas, setCanvas, tempNext, setTempNext, thinking, setThinking, voiceOn, setVoiceOn, dropping, setDropping, focusedRef, sectionRef, recorder, talking, setTalking, transcribing, setTranscribing, modelKey, setModelKeyState, onModelKeyChange, setModelKey, lastActive, markActive, consent, setConsent, editConfirm, setEditConfirm, lastPf, setLastPf, showSummary, setShowSummary, sharing, setSharing, exportOpen, setExportOpen, actions, setActions, actionsOn, setActionsOn, loadActions, auto, setAuto, personas, setPersonas, personaId, setPersonaId, votes, setVotes, improved, setImproved, improving, setImproving, fallbackCheck, setFallbackCheck, fallbackTried, paneId, streamMsgId, streamIdRef, busyRef, genRef, ownSelect, researchIdRef, researching, setResearching, scroller, pendingReload, reload, artifacts, onEvent, answerIds, providerId, model, greeting, pickup, setPickup, busy, offlineQ, setOfflineQ, queued, setQueued, researched, anchorOf, last, ctxPct };
}

export type PaneState = ReturnType<typeof usePaneState>;
