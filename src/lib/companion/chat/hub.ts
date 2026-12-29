// Companion chat (Part 1d): one thread for everything said or typed to the companion. Spoken requests (voice
// control's chat steps), the desktop companion's double-click box, the global-shortcut box and the Companion
// page's "Ask … anything" line all land in the companion chat's conversation (the Companion page's Chat tab). The
// tab may not be showing: requests wait (and the tab is opened) until it attaches. Pure (the loader is passed in): tests in
// tests/ui/companionChatThread.test.mjs.
import { invoke } from "@tauri-apps/api/core";
import type { VoiceChatOp } from "../../voice/events.ts";

/** Where a request came from. */
export type Source = "typed" | "voice" | "desktop" | "home" | "shortcut";

/** The chat page while it is drawn. */
export interface ThreadView {
  voice: (op: VoiceChatOp) => void;
  typed: (text: string, source: Source) => void;
}

type Item = { t: "voice"; op: VoiceChatOp } | { t: "typed"; text: string; source: Source };

/** Quick questions voice control asks while the page isn't drawn get these answers at once. */
function answerNow(op: VoiceChatOp): boolean {
  if (op.op === "status") return op.reply({ busy: false, lastId: null, lastText: "" }), true;
  if (op.op === "last") return op.reply(""), true;
  if (op.op === "conv") return op.reply({ id: null, title: "" }), true;
  return op.op === "stop";
}

export class ThreadHub {
  private view: ThreadView | null = null;
  private queue: Item[] = [];
  /** Recent requests by source (newest first), for the page's activity list. */
  log: { at: number; source: Source; text: string }[] = [];
  private load: () => void;
  private now: () => number;
  constructor(load: () => void, now: () => number = () => Date.now()) {
    this.load = load;
    this.now = now;
  }

  get attached() {
    return this.view !== null;
  }

  attach(v: ThreadView) {
    this.view = v;
    const q = this.queue;
    this.queue = [];
    for (const it of q) this.deliver(it);
  }

  detach(v: ThreadView) {
    if (this.view === v) this.view = null;
  }

  /** Argus Talk (argus/talk/talkAnswer.ts): answers a plain spoken question itself, fast and out loud; true = taken. */
  fast: ((text: string) => boolean) | null = null;

  /** A voice chat step (send, stop, retry, model, read the last answer…). */
  voice(op: VoiceChatOp) {
    if (op.op === "send" && op.text && this.fast?.(op.text)) return void this.note("voice", op.text);
    if (op.op === "send" && op.text) this.note("voice", op.text);
    if (!this.view && answerNow(op)) return;
    this.deliver({ t: "voice", op });
  }

  /** Typed somewhere other than the page's own box (it runs the page's full agent, like the box). */
  typed(text: string, source: Source) {
    const t = text.trim();
    if (!t) return;
    this.note(source, t);
    this.deliver({ t: "typed", text: t, source });
  }

  private note(source: Source, text: string) {
    this.log = [{ at: this.now(), source, text: text.slice(0, 200) }, ...this.log].slice(0, 30);
  }

  private deliver(it: Item) {
    const v = this.view;
    if (!v) {
      this.queue.push(it);
      this.load();
      return;
    }
    if (it.t === "voice") v.voice(it.op);
    else v.typed(it.text, it.source);
  }
}

/** Window event: the Companion page shows its Chat tab (CompanionPage.tsx listens). */
export const OPEN_CHAT = "omnex:companion-chat-open";
/** Set before going to the Companion page, so it opens on the Chat tab. */
export const CHAT_TAB_KEY = "omnex.companion.chatTab";

/** Opens the Companion page on its Chat tab (and, with `show`, brings Omnex to the front). */
export function openChat(show = false) {
  try {
    sessionStorage.setItem(CHAT_TAB_KEY, "1");
  } catch {
    // storage unavailable: the page still gets the event below if it's showing
  }
  window.dispatchEvent(new Event(OPEN_CHAT));
  window.dispatchEvent(new CustomEvent("omnex:navigate", { detail: "companion" }));
  if (show) void invoke("app_show_main", { page: null }).catch(() => {});
}

/** The one hub of the main window: a request with no chat drawn opens the Companion page's Chat tab. */
export const hub = new ThreadHub(() => openChat());
