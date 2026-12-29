// What the chat pane does: send, retry, edit, slash commands, attachments, voice input and the rest.
// Split out of ChatPane.tsx (N200); the code is unchanged.

import { chromeCall, type BrowserTask } from "../../lib/chrome";
import { isUpdateVoiceCommands, VOICE_UPDATE_COMMANDS } from "../../lib/voice/learned";
import type { MessageVersion } from "../../lib/api";
import { askYes } from "../../lib/ask";
import { Recorder, transcribe } from "../../lib/speech";
import { type KeyboardEvent } from "react";
import { api, errorText, notifyConversationsChanged, type AttachmentInfo, type Privacy, type SendResult } from "../../lib/api";
import { firstLocalModel } from "../../lib/providers";
import { keepPassages, savePassages } from "../../lib/library";
import { exportChat, parseSlash, SLASH, textTool } from "../ChatTools";
import { setRunnerOn } from "../../lib/codeRunner";
import { invoke } from "@tauri-apps/api/core";
import { multi, MULTI_KEYS, type Target } from "../../lib/multi";
import { PANE_BROADCAST, isOfflineError, autoRoutesImage } from "./parts";
import { isSmartPick, SMART_PICK } from "../../lib/smartPickKey";
import type { ChatPaneProps } from "./types";
import type { PaneState } from "./usePaneState";

export function paneActions(c: PaneState & { props: ChatPaneProps }) {
  const { props, conversationId, conv, messages, setMessages, input, setInput, pending, setPending, setError, setNotice, setBrowserTask, setSending, webOn, setWebOn, deepOn, setDeepOn, libraryOn, setLibPassages, imageOn, setImageOn, runnerOn, setRunnerOnState, setVerView, editing, setEditing, tempNext, thinking, setThinking, recorder, talking, setTalking, setTranscribing, setModelKey, setConsent, setEditConfirm, setLastPf, setShowSummary, setSharing, auto, setPersonaId, votes, setVotes, setImproved, improving, setImproving, fallbackTried, paneId, streamIdRef, busyRef, genRef, ownSelect, researchIdRef, setResearching, reload, onEvent, providerId, model, busy, setOfflineQ, setQueued, researched, anchorOf } = c;
  const toggleRunner = () => {
    const next = !runnerOn;
    setRunnerOnState(next);
    if (conversationId) void setRunnerOn(conversationId, next).catch(() => {});
  };
  const runInBrowser = () => {
    const goal = input.trim();
    if (!goal) return;
    void chromeCall<BrowserTask>({ type: "taskStart", goal, source: "chat" }).then((t) => { setBrowserTask(t); setInput(""); }).catch((e) => setNotice(errorText(e)));
  };
  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const file = [...e.clipboardData.files].find((x) => x.type.startsWith("image/"));
    if (!file) return;
    e.preventDefault();
    const r = new FileReader();
    r.onload = () => {
      const b64 = String(r.result).split(",")[1] ?? "";
      const ext = file.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
      invoke<AttachmentInfo>("attachment_from_bytes", { name: file.name && file.name !== "image.png" ? file.name : `screenshot-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.${ext}`, base64: b64 })
        .then((a) => setPending((x) => [...x, a]))
        .catch((err) => setError(errorText(err)));
    };
    r.readAsDataURL(file);
  };
  const talkStart = async () => {
    try {
      recorder.current = new Recorder();
      await recorder.current.start();
      setTalking(true);
    } catch {
      setNotice("Omnex couldn't use the microphone. Allow microphone access for Omnex in Windows Settings → Privacy → Microphone.");
    }
  };
  const talkStop = async () => {
    if (!recorder.current || !talking) return;
    setTalking(false);
    setTranscribing(true);
    try {
      const wav = await recorder.current.stop();
      const text = wav ? await transcribe(wav) : "";
      if (text) setInput((s) => (s.trim() ? `${s.trimEnd()} ${text}` : text));
    } catch (e) {
      setNotice(errorText(e));
    }
    recorder.current = null;
    setTranscribing(false);
  };
  const selectOwn = (id: string) => {
    ownSelect.current = id;
    props.onSelect(id);
  };
  async function vote(id: string, v: number) {
    const next = votes[id] === v ? 0 : v;
    try {
      await multi.vote(id, next);
      setVotes((x) => ({ ...x, [id]: next }));
    } catch {
      setNotice("This answer has no score record (it is older than release 4.9).");
    }
  }
  // Merge the command result with whatever the stream already added.
  // Local AI skills (lazy): /skill-name, clear matches, chains and the model's `USE SKILL:` pick.
  const skillCtx = (text: string) => ({ text, providerId, model, conversationId, setNotice, setInput, reload: async (cid: string) => setMessages(await api.messages(cid)), ensureConversation: async () => {
    const c = props.newConversation ? await props.newConversation(providerId, model) : await api.conversationCreate(providerId, model);
    selectOwn(c.id);
    return c.id;
  } });
  const skills = () => import("../../lib/localSkillsChat");
  const onHome = (p: string) => ["ollama", "lmstudio", "llamacpp", "jan", "gpt4all", "local-openai"].includes(p);
  const applyResult = (res: SendResult) => {
    setMessages((ms) => {
      const known = new Set(ms.map((m) => m.id));
      const out = [...ms];
      for (const m of res.before) if (!known.has(m.id)) out.push(m);
      if (!known.has(res.assistantMessage.id)) {
        out.push({ ...res.assistantMessage });
      }
      return out;
    });
  };
  const pickUp = (p: { source: string; id: string }) => {
    if (p.source === "omnex") return props.onSelect(p.id);
    invoke<{ text: string }>("handoff_context", { source: p.source, id: p.id })
      .then((r) => setInput(r.text))
      .catch((e) => setError(errorText(e)));
  };
  const agoShort = (ms: number) => {
    const m = Math.max(1, Math.round((Date.now() - ms) / 60000));
    return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : m < 2880 ? "yesterday" : `${Math.round(m / 1440)} d ago`;
  };
  /** 5.9: slash commands typed in the message box. Returns true when the input was a command. */
  async function runSlash(raw: string): Promise<boolean> {
    const p = parseSlash(raw);
    if (!p || !SLASH.some((s) => s.cmd === p.cmd)) return false;
    const rest = p.rest;
    const rewrite = (op: string, text: string, lang?: string) => {
      if (!text) { setNotice(`Type the text after ${p.cmd}.`); return; }
      setNotice("Working on it…");
      void textTool(op, text, providerId, model, lang, conversationId).then((t) => { setInput(t); setNotice(null); }).catch((e) => setNotice(errorText(e)));
    };
    switch (p.cmd) {
      case "/web": setWebOn(true); setDeepOn(false); setInput(rest); break;
      case "/deep": setDeepOn(true); setInput(rest); break;
      case "/image": setImageOn(true); setInput(rest); break;
      case "/code": if (!runnerOn) toggleRunner(); setInput(rest); break;
      case "/new": setInput(""); props.onSelect(null); break;
      case "/share": setInput(""); if (conv) setSharing(true); else setNotice("Send a message first; then the chat can be shared."); break;
      case "/summary": setInput(""); if (conv) setShowSummary(true); break;
      case "/export": {
        setInput("");
        const kind = rest.toLowerCase().startsWith("p") ? "pdf" : "md";
        void exportChat(conv?.title ?? "Chat", messages, kind).then((path) => path && setNotice(`Saved to ${path}`)).catch((e) => setNotice(errorText(e)));
        break;
      }
      case "/translate": {
        const i = rest.indexOf(":");
        if (i < 1) { setNotice("Use /translate Language: text"); break; }
        rewrite("translate", rest.slice(i + 1).trim(), rest.slice(0, i).trim());
        break;
      }
      default: rewrite(p.cmd.slice(1), rest);
    }
    return true;
  }
  async function send(privacy: Privacy = "check", opts?: { text?: string; fromBroadcast?: boolean; local?: { providerId: string; model: string }; attachments?: AttachmentInfo[]; image?: boolean }) {
    const broadcastText = opts?.text;
    const text = (broadcastText ?? input).trim();
    if (broadcastText === undefined && !opts?.attachments && text.startsWith("/") && (await runSlash(text))) return;
    // "update voice commands" typed in a chat opens the voice command review instead of asking the AI.
    if (broadcastText === undefined && !opts?.attachments && isUpdateVoiceCommands(text)) {
      setInput("");
      window.dispatchEvent(new CustomEvent(VOICE_UPDATE_COMMANDS));
      return;
    }
    const atts = opts?.attachments ?? (broadcastText !== undefined ? [] : pending);
    if ((!text && atts.length === 0) || busy || busyRef.current) return;
    if (broadcastText === undefined && !atts.length && !opts?.local && !opts?.image && onHome(providerId) && (await skills().then((m) => m.intercept(skillCtx(text))).catch(() => false))) return;
    setError(null);
    setNotice(null);
    busyRef.current = true;
    setSending(true);
    const gen = ++genRef.current;
    const live = () => gen === genRef.current;
    fallbackTried.current = [];
    let pId = opts?.local?.providerId ?? providerId;
    let mdl = opts?.local?.model ?? model;
    const notes: string[] = [];
    if (opts?.local) {
      setModelKey(`${pId}::${mdl}`);
      notes.push(`Sent to ${mdl} on this PC: the privacy firewall flagged this message.`);
    }
    try {
      // Smart pick (2026-12-28, lib/smartPick.ts): the quick or the smart local model, by a fixed rule.
      if (isSmartPick(`${pId}::${mdl}`)) {
        const r = await (await import("../../lib/smartPickRt")).resolveModel(SMART_PICK, text, atts.length);
        if (!r) throw new Error("No AI is set up yet. Get a local model in AI → Best models for this PC.");
        pId = r.providerId;
        mdl = r.model;
        notes.push(r.local ? `Smart pick: ${mdl} on this PC (${r.reason}).` : `No local model yet, so ${mdl} answered. Get one in AI → Best models for this PC.`);
      }
      // 5.9: "make an image of …" makes the picture with Omnex's image engines, whatever AI the chat uses
      // (chat AIs reached through Claude Code / Codex can't paint). Settings → Appearance can turn this off.
      const imageTurn = imageOn || !!opts?.image;
      const autoImage = !imageTurn && text && !atts.length && autoRoutesImage(text) && (await api.settingsAll().catch(() => ({}) as Record<string, string>))["chat.autoImage"] !== "0";
      if ((imageTurn || autoImage) && text) {
        let cid = conversationId;
        if (!cid) {
          const c = props.newConversation ? await props.newConversation(pId, mdl) : await api.conversationCreate(pId, mdl);
          cid = c.id;
          selectOwn(cid);
        }
        setNotice(autoImage ? "Making the picture with Omnex's image engine…" : "Making the image…");
        await invoke("chat_image", { conversationId: cid, prompt: text });
        // 5.12 (CHAT-09): Image is for one message; the next one is a normal answer again.
        setImageOn(false);
        if (!live()) return;
        setNotice(null);
        if (broadcastText === undefined) setInput("");
        setMessages(await api.messages(cid));
        void notifyConversationsChanged();
        busyRef.current = false;
        setSending(false);
        return;
      }
      const s = await api.settingsAll().catch(() => ({}) as Record<string, string>);
      // Smart AI Router (51): deterministic rules pick the model.
      if (auto && !opts?.local) {
        const c = await multi.routerPick(text, conversationId);
        if (c.needsConfirm && !(await askYes(`Local-First: no local model fits. Send to the cloud model ${c.model}?`))) {
          throw new Error("Not sent: Local-First kept this message on this PC.");
        }
        pId = c.providerId;
        mdl = c.model;
        setModelKey(`${pId}::${mdl}`);
        notes.push(`Auto picked ${c.model}: ${c.reason}.`);
      }
      const ids = atts.map((a) => a.id);
      const pf = await api.chatPreflight(conversationId, pId, mdl, text, ids, privacy === "redact" ? "redact" : "check");
      setLastPf(pf);
      if (pf.blocked) throw new Error(pf.blocked);
      if (pf.needsConsent && privacy === "check") {
        // 5.9 (N91): "flagged messages go to a local model only" sends it to a local model without asking.
        if (s["privacy.localOnly"] === "1") {
          const local = await firstLocalModel();
          if (local) {
            busyRef.current = false;
            setSending(false);
            return send("check", { ...opts, local });
          }
          notes.push("No local model is running, so Omnex is asking first.");
        }
        setConsent({ pf, regenerate: false });
        busyRef.current = false;
        setSending(false);
        return;
      }
      // Local-First Mode (53): cloud sends need an explicit OK (a router rule counts as one).
      if (s[MULTI_KEYS.localFirst] === "1" && pf.kind === "cloud" && !(auto && notes[0]?.includes("Rule ")) && privacy === "check") {
        if (!(await askYes(`Local-First mode is on. Send this message to the cloud model ${mdl}?`))) {
          throw new Error("Not sent: Local-First kept this message on this PC.");
        }
      }
      if (pf.warnings.length) notes.push(...pf.warnings);
      if (notes.length) setNotice(notes.join(" "));
      let id = conversationId;
      if (!id) {
        const c = tempNext ? await api.conversationCreate(pId, mdl, true) : props.newConversation ? await props.newConversation(pId, mdl) : await api.conversationCreate(pId, mdl);
        id = c.id;
        if (thinking) await api.conversationOptions(id, { thinking }).catch(() => {});
        if (runnerOn) await setRunnerOn(id, true).catch(() => {});
        selectOwn(id);
        void notifyConversationsChanged();
      }
      if (deepOn) setNotice("Deep research: planning searches, then reading the sources (this takes a minute)…");
      else if (webOn) setNotice("Searching the web and reading the top pages…");
      const research = webOn || deepOn;
      if (research) researched.current.add(id);
      const rid = research ? Math.random().toString(36).slice(2) + Date.now().toString(36) : null;
      researchIdRef.current = rid;
      setResearching(research);
      let res: SendResult;
      try {
        res = await api.chatSend(id, pId, mdl, text, ids, privacy, (e) => { if (live()) onEvent(e); }, research, deepOn, rid, libraryOn);
      } finally {
        if (researchIdRef.current === rid) researchIdRef.current = null;
        if (live()) setResearching(false);
      }
      // 5.12 (CHAT-09): deep research is for one message (it is slow and searches a lot).
      if (deepOn) setDeepOn(false);
      if (!live()) return;
      if (research) setNotice(null);
      const found = res.library ?? [];
      if (found.length) {
        setLibPassages((x) => {
          const next = keepPassages(x, res.assistantMessage.id, found);
          savePassages(next);
          return next;
        });
      } else if (libraryOn) setNotice("Nothing in your library matched, so the AI answered on its own.");
      if (broadcastText === undefined) {
        setInput("");
        setPending([]);
      }
      applyResult(res);
      void notifyConversationsChanged();
      if (onHome(pId)) void skills().then((m) => m.afterAnswer({ ...skillCtx(text), conversationId: id, providerId: pId, model: mdl }, res.assistantMessage.id)).catch(() => {});
      if (props.sendBoth && !opts?.fromBroadcast) {
        window.dispatchEvent(new CustomEvent(PANE_BROADCAST, { detail: { from: paneId.current, text } }));
      }
    } catch (e) {
      const msg = errorText(e);
      if (!live()) return;
      busyRef.current = false;
      setSending(false);
      if (msg.startsWith("STOPPED")) {
        setNotice("Stopped. Nothing was sent to the AI.");
        return;
      }
      // 5.9: offline queue. A message that couldn't go out for lack of a connection waits and sends itself.
      if (isOfflineError(msg) && text && !atts.length && !opts?.fromBroadcast) {
        setOfflineQ((q) => (q.includes(text) ? q : [...q, text]));
        if (broadcastText === undefined) setInput("");
        setNotice("No connection right now: your message waits and sends by itself when Omnex is back online.");
        return;
      }
      setError(msg.replace(/^PRIVACY_CONSENT_REQUIRED: /, ""));
    }
  }
  async function improvePrompt() {
    if (!input.trim() || improving) return;
    setImproving(true);
    setError(null);
    try {
      const r = await multi.improve(input);
      setImproved({ text: r.text, note: r.note, model: r.model });
    } catch (e) {
      setError(errorText(e));
    }
    setImproving(false);
  }
  async function changePersona(id: string) {
    if (!conversationId) return;
    setPersonaId(id);
    try {
      await multi.personaAssign("conversation", conversationId, id || null);
      setNotice(id ? "Persona set for this chat. It applies from the next message." : "Persona removed from this chat.");
    } catch (e) {
      setError(errorText(e));
    }
  }
  async function regenerate(privacy: Privacy = "check", target?: Target, afterEdit = false) {
    if (!conversationId || (busy && !target) || busyRef.current) return;
    const pId = target?.providerId ?? providerId;
    const mdl = target?.model ?? model;
    setError(null);
    busyRef.current = true;
    setSending(true);
    const gen = ++genRef.current;
    try {
      const res = await api.chatRegenerate(conversationId, pId, mdl, privacy, (e) => { if (gen === genRef.current) onEvent(e); });
      if (gen !== genRef.current) return;
      if (!afterEdit) {
        setMessages((ms) => {
          const lastAssistant = [...ms].reverse().find((m) => m.role === "assistant");
          return ms.filter((m) => m.id !== lastAssistant?.id);
        });
      }
      applyResult(res);
    } catch (e) {
      const msg = errorText(e);
      if (gen !== genRef.current) return;
      busyRef.current = false;
      setSending(false);
      if (msg.startsWith("PRIVACY_CONSENT_REQUIRED")) {
        // 5.12 (CHAT-20): the old answer is still there (the backend asks before removing it); the dialog
        // describes the model the retry goes to (a fallback target included).
        const pf = await api.chatPreflight(conversationId, pId, mdl, "", []).catch(() => null);
        if (pf) {
          setConsent({ pf, regenerate: true, target });
          return;
        }
      }
      setError(msg);
      reload();
    }
  }
  // 5.8 (N56): edit one of your messages, keep the old answer as a version, and ask again.
  async function saveEdit(confirmed?: { id: string; text: string; removed: number }) {
    const ed = confirmed ?? editing;
    if (!ed || !conversationId || busy) return;
    try {
      await api.messageEdit(conversationId, ed.id, ed.text, confirmed?.removed ?? null);
      setEditing(null);
      setEditConfirm(null);
      setMessages(await api.messages(conversationId));
      void regenerate("check", undefined, true);
    } catch (e) {
      const msg = errorText(e);
      const m = /EDIT_REMOVES_LATER: (\d+)/.exec(msg);
      if (m) return setEditConfirm({ id: ed.id, text: ed.text, removed: Number(m[1]) });
      setError(msg);
    }
  }
  async function useVersion(v: MessageVersion, messageId: string) {
    if (!conversationId) return;
    try {
      await api.versionRestore(conversationId, v.id);
      setVerView((x) => { const n = { ...x }; delete n[messageId]; return n; });
      reload();
    } catch (e) {
      setError(errorText(e));
    }
  }
  const untrustedInput = (answerId: string) => {
    if (conversationId && researched.current.has(conversationId)) return true;
    const asked = messages.find((x) => x.id === anchorOf[answerId]);
    return !!asked && asked.attachments.length > 0;
  };
  async function setThinkingLevel(v: string) {
    setThinking(v);
    if (conversationId) await api.conversationOptions(conversationId, { thinking: v }).then(() => notifyConversationsChanged()).catch((e) => setError(errorText(e)));
  }
  async function stop() {
    if (streamIdRef.current) await api.chatCancel(streamIdRef.current);
    else if (researchIdRef.current) await api.chatCancel(researchIdRef.current);
  }
  async function attach() {
    try {
      const picked = await api.attachmentsPick();
      setPending((p) => [...p, ...picked]);
    } catch (e) {
      setError(errorText(e));
    }
  }
  async function unattach(a: AttachmentInfo) {
    setPending((p) => p.filter((x) => x.id !== a.id));
    await api.attachmentDiscard(a.id).catch(() => {});
  }
  async function changeModel(key: string) {
    setModelKey(key);
    // The conversation's stored model changes on the next send, which adds a
    // visible "switched model" divider; nothing to persist yet.
  }
  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      // 5.8.4 (N130): while the AI is answering, Enter queues the message instead.
      if (busy && input.trim()) queueMessage();
      else void send();
    }
  }
  function queueMessage() {
    const t = input.trim();
    if (!t) return;
    setQueued((q) => [...q, t]);
    setInput("");
  }
  return { toggleRunner, runInBrowser, onPaste, talkStart, talkStop, selectOwn, vote, applyResult, pickUp, agoShort, runSlash, send, improvePrompt, changePersona, regenerate, saveEdit, useVersion, untrustedInput, setThinkingLevel, stop, attach, unattach, changeModel, onKey, queueMessage };
}

export type PaneActs = ReturnType<typeof paneActions>;
