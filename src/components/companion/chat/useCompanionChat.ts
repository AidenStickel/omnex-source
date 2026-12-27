// Companion chat page state and its agent: every message (typed here, spoken, from the desktop companion's box or
// the Companion page's line) is decided here first: a saved /command, "remember this", an @mention, a coding
// request (Code session), Omnex commands (voice control, a plan first when there are several), else the AI.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { api, errorText, NAVIGATE, requestOpenConversation, workspaces, type Conversation, type Message } from "../../../lib/api";

/** api.ts CONVERSATIONS_CHANGED (written out, so the start-up file exports nothing new). */
const CONVERSATIONS_CHANGED = "omnex://conversations-changed";
import { codeCall, type Snapshot } from "../../../lib/code";
import { askYes } from "../../../lib/ask";
import { bubble, tell, voiceCtl } from "../../../lib/companion/chat/say";
import { COMPANION_DEFAULTS, COMPANION_SETTINGS_EVENT, decodeCompanion, type CompanionSettings } from "../../../lib/companion/settings";
import { agentSteps, planSteps } from "../../../lib/companion/chat/agentSteps";
import { cloudKeys } from "../../../lib/companion/chat/compare";
import { hub, type Source, type ThreadView } from "../../../lib/companion/chat/hub";
import { trimTimes, type Times } from "../../../lib/companion/chat/line";
import { PlanGate, planLine, type PlanStep } from "../../../lib/companion/chat/plan";
import { expandSlash, parsePrompts } from "../../../lib/companion/chat/prompts";
import { route } from "../../../lib/companion/chat/route";
import { jobs } from "../../../lib/companion/chat/jobs";
import type { CodePick } from "../../../lib/companion/chat/run";
import { CHAT_DEFAULTS, chatKey, decodeChat, encodeChat, type ChatSettings } from "../../../lib/companion/chat/settings";
import { done, onIt, type ChatMood } from "../../../lib/companion/chat/talk";
// Loaded on demand (voice control loads it the same way), so the start-up file's exports stay as they are.
const homeModel = async () => (await import("../../../lib/voice/homeAi")).homeModel();

const TIMES_KEY = "omnex.companion.chat.times";
const loadTimes = (): Times => {
  try {
    return JSON.parse(localStorage.getItem(TIMES_KEY) ?? "{}") as Times;
  } catch {
    return {};
  }
};
// Loaded when first needed (a static import here made the build split out a runtime file every page then waited for).
const run = () => import("../../../lib/companion/chat/run");
const go = (page: string) => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: page }));
const short = (t: string) => (t.length > 240 ? t.slice(0, 239).trimEnd() + "…" : t).replace(/```[\s\S]*?```/g, "(code)");
type Decided = { text: string; key?: string };
const later = (ms: number) => new Promise((res) => window.setTimeout(res, ms));

/** Argus Mind (answer 9): every conversation turn goes in the local memory (not private chats). */
const memo = (role: "you" | "argus", text: string) => void import("../../../lib/argus/mind/ops").then((m) => m.recordTurn(role, text, "chat")).catch(() => {});

export function useCompanionChat() {
  const [cs, setCs] = useState<ChatSettings>(CHAT_DEFAULTS);
  const [comp, setComp] = useState<CompanionSettings>(COMPANION_DEFAULTS);
  const [loaded, setLoaded] = useState(false);
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [privId, setPrivId] = useState<string | null>(null);
  const [home, setHome] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [steps, setSteps] = useState<string[]>([]);
  const [plan, setPlan] = useState<PlanGate | null>(null);
  const [askCode, setAskCode] = useState<{ text: string; project: string | null; projects: string[] } | null>(null);
  const [screen, setScreen] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Message[]>([]);
  const [key, setKey] = useState("");
  const [jobList, setJobList] = useState(jobs.jobs);
  const [, bump] = useState(0);
  const r = useRef({ cs, comp, home, screen, key, msgs: [] as Message[], lastTask: null as string | null, thread: null as string | null, waiting: false });
  r.current = { ...r.current, cs, comp, home, screen, key };
  const convsRef = useRef(convs);
  convsRef.current = convs;
  const times = useRef<Times>(loadTimes());
  const source = useRef<Source>("typed");
  /** After an @mention, the AI the picker goes back to once that one answer is done (armed when it starts). */
  const restoreKey = useRef<string | null>(null);
  const waitQ = useRef<{ text: string; source: Source }[]>([]);

  const load = useCallback(() => void api.settingsAll().then((raw) => (setCs(decodeChat(raw)), setComp(decodeCompanion(raw)), setLoaded(true))).catch(() => setLoaded(true)), []);
  useEffect(() => {
    load();
    const un = listen(COMPANION_SETTINGS_EVENT, load);
    const reload = () => void api.conversations().then(setConvs).catch(() => {});
    reload();
    const un2 = listen(CONVERSATIONS_CHANGED, reload);
    void homeModel().then(setHome).catch(() => {});
    const un3 = jobs.subscribe(() => setJobList(jobs.jobs));
    void run().catch(() => {});
    return () => (void un.then((f) => f()), void un2.then((f) => f()), un3());
  }, [load]);

  const setChat = useCallback(async <K extends keyof ChatSettings>(k: K, v: ChatSettings[K]) => {
    setCs((p) => ({ ...p, [k]: v }));
    await api.settingsSet(chatKey(k), encodeChat(k, v)).catch(() => {});
    await emit(COMPANION_SETTINGS_EVENT, {}).catch(() => {});
  }, []);

  const addLine = useCallback((l: string) => setSteps((s) => [...s, l].slice(-10)), []);

  // ---------- doing things ----------

  const runJob = useCallback(async (text: string) => {
    const id = jobs.add({ title: text.slice(0, 80), kind: "agent" });
    setSteps([onIt(r.current.comp.personality)]);
    const res = await (await run()).runAgent(text, (l) => (addLine(l), jobs.update(id, { line: l })));
    jobs.finish(id, res.ok ? "done" : "failed", res.reply);
    addLine(res.ok ? done(r.current.comp.personality) : "That didn't work.");
  }, [addLine]);

  /** Omnex commands: a plan first when there are several (it goes unless changed within a few seconds). */
  const agent = useCallback((text: string, ps: PlanStep[] = []) => {
    const secs = r.current.cs.planSecs;
    if (ps.length < 2 || secs <= 0) return void runJob(text);
    setSteps([planLine(ps)]);
    setPlan(new PlanGate(ps, secs, () => (setPlan(null), void runJob(text))));
  }, [runJob]);

  const code = useCallback(async (p: CodePick) => {
    setAskCode(null);
    setSteps([onIt(r.current.comp.personality)]);
    await run().then((m) => m.runCode(p, addLine)).catch((e) => (setNotice(errorText(e)), addLine("I couldn't start the Code session.")));
  }, [addLine]);

  const remember = useCallback(async (what: string) => {
    const last = [...r.current.msgs].reverse().find((m) => m.role === "assistant" && m.status === "complete");
    const content = (what.trim() || last?.content || "").slice(0, 1000);
    if (!content) return setNotice("Tell me what to remember: “remember that I like green tea”.");
    await workspaces.memorySave({ projectId: null, kind: "fact", content, access: "all", source: "companion" }).then(() => setNotice(`Saved to memory: ${short(content)}`)).catch((e) => setNotice(errorText(e)));
  }, []);

  const projects = async () => ((await codeCall<Snapshot>({ type: "state" }).catch(() => null))?.envs ?? []).map((e) => e.name);

  /** One message: null when it was handled here (nothing goes to the AI). */
  const decide = useCallback(async (raw: string, typed: boolean): Promise<Decided | null> => {
    const c = r.current.cs;
    let text = raw;
    const exp = expandSlash(text, parsePrompts(c.prompts));
    if (exp) {
      text = exp.text;
      setSteps([`Running /${exp.name}`]);
    }
    // Conversation (answer 17): "thanks", "how are you", "call me …", "good answer" get the same replies as by voice.
    if (typed && !exp) {
      const said = await import("../../../lib/convo/runtime").then((m) => m.typedTake(text)).catch(() => null);
      if (said !== null) {
        if (said) setNotice(said);
        return null;
      }
    }
    const mem = /^(?:please\s+)?remember\s+(?:this|that)\b\s*[:,-]?\s*([\s\S]*)$/i.exec(text);
    if (typed && mem) {
      await remember(mem[1]);
      return null;
    }
    const cloud = /(^|\s)@(claude|chatgpt|gpt|openai)\b/i.test(text) ? await cloudKeys() : { claude: null, chatgpt: null };
    const names = typed && /\b(fix|debug|refactor|implement|build|add|write|change|update|review|test|run|commit|merge|open a)\b/i.test(text) ? await projects() : [];
    const homeKey = r.current.home ?? (await homeModel().catch(() => null));
    const d = route({ text, typed, privateMode: c.private, current: r.current.key || null, last: c.last || null, keys: { home: homeKey, ...cloud }, coding: c.coding, projects: names });
    if (d.kind === "blocked") {
      setNotice(d.why);
      return null;
    }
    if (d.kind === "agent") {
      agent(d.text);
      return null;
    }
    if (d.kind === "code") {
      if (d.ask) setAskCode({ text: d.text, project: d.project, projects: names });
      else void code({ text: d.text, project: d.project, tool: "claude" });
      return null;
    }
    const cmds = typed ? agentSteps(d.text) : null;
    if (cmds) {
      agent(d.text, planSteps(cmds));
      return null;
    }
    if (d.note) {
      restoreKey.current = r.current.key || null;
      setNotice(d.note);
    } else if (d.key !== c.last) void setChat("last", d.key);
    r.current.lastTask = d.text;
    const shot = r.current.screen;
    if (shot) setScreen(null);
    return { text: shot ? `${d.text}\n\n(What's on my screen right now, seen on this PC: ${shot})` : d.text, key: d.key };
  }, [agent, code, remember, setChat]);

  // ---------- the pane (AI Chat's own, untouched: we type into its box and press its buttons) ----------

  const paneEl = useRef<HTMLDivElement>(null);
  const box = () => paneEl.current?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]') ?? null;
  const sendButton = () => (paneEl.current?.querySelector(".send-label")?.closest("button") as HTMLButtonElement | null) ?? null;
  const paneBusy = () => !!paneEl.current?.querySelector(".composer .btn-danger") || (sendButton()?.textContent ?? "").includes("…");
  const setBox = (text: string) => {
    const b = box();
    if (!b) return;
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set?.call(b, text);
    b.dispatchEvent(new window.Event("input", { bubbles: true }));
  };
  const bypass = useRef(false);
  const sentAt = useRef(0);
  const [waiting, setWaiting] = useState(false);

  /** Puts the decided text (and AI) in the pane's box and presses its Send. */
  const deliver = useCallback(async (d: Decided) => {
    setBox(d.text);
    if (d.key && d.key !== r.current.key) setKey(d.key);
    await later(60);
    const b = sendButton();
    if (!b || b.disabled) return setNotice("The chat is busy; it sends when this answer finishes. Try again in a moment.");
    bypass.current = true;
    b.click();
    bypass.current = false;
    sentAt.current = Date.now();
    setWaiting(true);
  }, []);

  /** One message from anywhere: decided here, then sent through the pane. */
  const submit = useCallback(async (text: string, typed: boolean, src: Source) => {
    if (r.current.waiting || paneBusy()) return void waitQ.current.push({ text, source: src });
    source.current = src;
    if (src !== "voice" && !r.current.cs.private) memo("you", text);
    const d = await decide(text, typed);
    if (!d) return void (src === "typed" && setBox(""));
    await deliver(d);
  }, [decide, deliver]);

  /** Typed somewhere else (desktop box, shortcut box, the Companion page's line): the same agent, then the pane. */
  const external = useCallback((text: string, src: Source) => submit(text, true, src), [submit]);

  // The box's Enter and the Send button go through `submit` first (while it isn't answering).
  const onKeyDownCapture = (e: ReactKeyboardEvent) => {
    const t = e.target as HTMLTextAreaElement;
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || !t.matches?.('textarea[aria-label="Message"]') || paneBusy() || !t.value.trim()) return;
    e.preventDefault();
    e.stopPropagation();
    void submit(t.value, true, "typed");
  };
  const onClickCapture = (e: ReactMouseEvent) => {
    if (bypass.current) return;
    const b = (e.target as HTMLElement).closest?.("button");
    const text = box()?.value ?? "";
    if (!b || !b.querySelector(".send-label") || !text.trim()) return;
    e.preventDefault();
    e.stopPropagation();
    void submit(text, true, "typed");
  };

  const onAnswer = useCallback((m: Message) => {
    const { show } = r.current.cs;
    if (!r.current.cs.private) memo("argus", m.content);
    const src = source.current;
    source.current = "typed";
    if (show.stage) tell("play", "happy");
    if (src === "typed") return;
    if (show.bubble) {
      bubble(short(m.content));
      if (src !== "voice") void voiceCtl().then((c) => c.speak(m.content, true)).catch(() => {});
    }
    if (show.app && m.conversationId) (requestOpenConversation(m.conversationId), go("chat"));
  }, []);

  // The thread's messages (for the line under each answer, answer targets, Compare, voice questions).
  const reloadMsgs = useCallback(async () => {
    const id = r.current.thread;
    const ms = id ? await api.messages(id).catch(() => r.current.msgs) : [];
    const sig = ms.map((m) => m.id + m.status).join();
    if (sig !== r.current.msgs.map((m) => m.id + m.status).join()) setMsgs(ms);
    r.current.msgs = ms;
    if (!r.current.waiting) return;
    const last = ms[ms.length - 1];
    const answer = last?.role === "assistant" && last.status !== "streaming" && last.createdAt >= sentAt.current - 5000 ? last : null;
    if (!answer) return;
    setWaiting(false);
    times.current = trimTimes({ ...times.current, [answer.id]: { ms: Math.max(0, Date.now() - sentAt.current) } });
    try {
      localStorage.setItem(TIMES_KEY, JSON.stringify(times.current));
    } catch {
      // storage full: the times stay for this session
    }
    if (answer.status === "complete") onAnswer(answer);
    const back = restoreKey.current;
    if (back) setKey(back);
    restoreKey.current = null;
    const next = waitQ.current.shift();
    if (next) window.setTimeout(() => void submitRef.current(next.text, true, next.source), 400);
  }, [onAnswer]);
  const submitRef = useRef(submit);
  submitRef.current = submit;

  const thread = cs.private ? privId : cs.thread && convs.some((c) => c.id === cs.thread) ? cs.thread : null;
  r.current.thread = thread;
  r.current.waiting = waiting;
  useEffect(() => void reloadMsgs(), [thread, convs, reloadMsgs]);
  useEffect(() => {
    if (!waiting) return;
    if (r.current.cs.show.stage) tell("play", "talking");
    const t = window.setInterval(() => void reloadMsgs(), 700);
    const give = window.setTimeout(() => setWaiting(false), 10 * 60_000);
    return () => (window.clearInterval(t), window.clearTimeout(give));
  }, [waiting, reloadMsgs]);

  // The answers' footers, for the line under each answer (drawn there with portals by the page).
  const [foots, setFoots] = useState<Element[]>([]);
  useEffect(() => {
    const el = paneEl.current;
    if (!el || !loaded) return;
    const scan = () => {
      const f = [...el.querySelectorAll(".msg.msg-assistant .msg-foot")];
      setFoots((p) => (p.length === f.length && p.every((x, i) => x === f[i]) ? p : f));
    };
    scan();
    const mo = new MutationObserver(scan);
    mo.observe(el, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [loaded]);

  // The one thread: spoken requests and the desktop companion's box arrive through the hub.
  useEffect(() => {
    if (!loaded) return;
    const press = (sel: string) => (paneEl.current?.querySelector(sel) as HTMLButtonElement | null)?.click();
    const lastAnswer = () => [...r.current.msgs].reverse().find((m) => m.role === "assistant" && m.status === "complete");
    const v: ThreadView = {
      voice: (op) => {
        if (op.op === "send") return void (op.text ? submitRef.current(op.text, false, "voice") : press(".send-label"));
        if (op.op === "stop") return press(".composer .btn-danger");
        if (op.op === "regenerate") return press('button[title="Ask again"]');
        if (op.op === "model") return setKey(op.key);
        const a = lastAnswer();
        if (op.op === "last") op.reply(a?.content ?? "");
        else if (op.op === "conv") op.reply({ id: r.current.thread, title: convsRef.current.find((c) => c.id === r.current.thread)?.title ?? "" });
        else if (op.op === "status") op.reply({ busy: r.current.waiting || paneBusy(), lastId: a?.id ?? null, lastText: a?.content ?? "" });
      },
      typed: (t, s) => void submitRef.current(t, true, s),
    };
    hub.attach(v);
    return () => hub.detach(v);
  }, [loaded]);

  useEffect(() => {
    if (!plan) return;
    const t = window.setInterval(() => bump((n) => n + 1), 250);
    return () => window.clearInterval(t);
  }, [plan]);

  // ---------- buttons ----------

  const stop = useCallback(() => {
    (paneEl.current?.querySelector(".composer .btn-danger") as HTMLButtonElement | null)?.click();
    plan?.cancel();
    setPlan(null);
    void voiceCtl().then((c) => c.escape()).catch(() => {});
    addLine("Stopped.");
  }, [plan, addLine]);

  const lookAtScreen = useCallback(async () => {
    const vis = r.current.comp.vision;
    if (vis === "off") return setNotice("Screen vision is off (Companion → Home → Screen vision).");
    if (vis === "ask" && !(await askYes("Let the companion look at your screen? It stays on this PC."))) return;
    setNotice("Looking at your screen (on this PC)…");
    try {
      const a = await invoke<{ answer: string }>("senses_look", { question: "Describe this screen briefly: the app, what the person is doing, and any text or error that matters.", imageBase64: null, mediaType: null, modelKey: null });
      setScreen(a.answer);
      setNotice("Your screen is attached to the next message (seen on this PC, nothing uploaded).");
    } catch (e) {
      setNotice(errorText(e));
    }
  }, []);

  const newConversation = useCallback(async (pId: string, mdl: string) => {
    if (r.current.cs.private) {
      const c = await api.conversationCreate(pId, mdl, true);
      setPrivId(c.id);
      return c;
    }
    const c = await api.conversationCreate(pId, mdl);
    await invoke("conversation_organize", { id: c.id, folder: null, tags: ["Companion"], archived: null }).catch(() => {});
    await setChat("thread", c.id);
    return c;
  }, [setChat]);
  const onSelect = useCallback((id: string | null) => (r.current.cs.private ? setPrivId(id) : void setChat("thread", id ?? "")), [setChat]);

  const running = jobList.filter((j) => j.status === "running").length;
  const streaming = msgs.some((m) => m.status === "streaming");
  const mood: ChatMood = plan || askCode ? "waiting" : streaming ? "talking" : waiting ? "thinking" : running ? "working" : jobList.some((j) => j.status === "needs") ? "waiting" : "idle";
  const lastDone = [...msgs].reverse().find((m) => m.role === "assistant" && m.status === "complete") ?? null;

  return {
    cs, comp, loaded, convs, thread, home, notice, setNotice, steps, plan, setPlan, askCode, setAskCode, screen, setScreen, jobList, mood, lastDone,
    times: times.current, msgs, lastTask: r.current.lastTask, key, setKey, waiting, foots, paneEl, onKeyDownCapture, onClickCapture,
    setChat, newConversation, onSelect, stop, lookAtScreen, external, agent, code, runJob,
  };
}

export type ChatCtl = ReturnType<typeof useCompanionChat>;
