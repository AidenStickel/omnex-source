// Typed wrappers for the Slack messaging commands (release 4.5, N9).
// The Slack token stays in the backend; these calls never return it.

import { invoke } from "@tauri-apps/api/core";

export interface SlackStatus {
  connected: boolean;
  team: string | null;
  user: string | null;
  /** "session": the Slack you signed in to inside Omnex (5.9, no token). */
  tokenType: "bot" | "user" | "session" | null;
  hint: string | null;
  error: string | null;
}

export type SlackConversationKind = "channel" | "private" | "im" | "mpim";

export interface SlackConversation {
  id: string;
  name: string;
  kind: SlackConversationKind;
  userId: string | null;
  isMember: boolean;
}

export interface SlackUser {
  id: string;
  name: string;
  realName: string | null;
}

export interface SlackMessage {
  ts: string;
  text: string;
  userId: string | null;
  userName: string;
  mine: boolean;
  subtype: string | null;
}

export const PRIVACY_CONSENT_PREFIX = "PRIVACY_CONSENT_REQUIRED:";

export const slack = {
  connect: (token: string) => invoke<SlackStatus>("slack_connect", { token }),
  status: () => invoke<SlackStatus>("slack_status"),
  disconnect: () => invoke<void>("slack_disconnect"),
  conversations: () => invoke<SlackConversation[]>("slack_conversations"),
  users: () => invoke<SlackUser[]>("slack_users"),
  history: (channelId: string, limit = 50) => invoke<SlackMessage[]>("slack_history", { channelId, limit }),
  /** Rejects with "PRIVACY_CONSENT_REQUIRED: labels…" unless allowSensitive is true. */
  send: (channelId: string, text: string, allowSensitive = false) =>
    invoke<string>("slack_send", { channelId, text, allowSensitive }),
  openDm: (userId: string) => invoke<string>("slack_open_dm", { userId }),
};

/** Finding labels from a PRIVACY_CONSENT_REQUIRED error, or null for other errors. */
export function consentFindings(message: string): string[] | null {
  if (!message.startsWith(PRIVACY_CONSENT_PREFIX)) return null;
  return message
    .slice(PRIVACY_CONSENT_PREFIX.length)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}
