// Argus Mind: what waits for the owner (a reply draft, a fix plan, the last research report), shared by the voice
// handlers and the Argus mind card. Tiny and import-free so both load it without cycles.
import type { Mail } from "./mail.ts";
import type { Msg } from "./toasts.ts";
import type { FixPlan } from "./builder.ts";
import type { CalEvent } from "./calendar.ts";

export interface MailDraft { kind: "mail"; to: string; toName: string; subject: string; body: string; inReplyTo: string | null }
export interface MsgDraft { kind: "msg"; app: Msg["app"]; who: string; body: string }

export const mind = {
  mails: [] as Mail[],
  msgs: [] as Msg[],
  events: [] as CalEvent[],
  draft: null as MailDraft | MsgDraft | null,
  fix: null as (FixPlan & { problem: string; done: number[] }) | null,
  report: null as { title: string; docId: string; at: number } | null,
  lastCloud: "" as string,
  /** Argus awareness (aware/run.ts) gives the calendar reminders while Argus is out, so Mind's own minute check stays quiet. */
  awareCal: false,
};

export const MIND_STATE = "omnex:argus-mind-state";
export function changed() {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(MIND_STATE));
}
