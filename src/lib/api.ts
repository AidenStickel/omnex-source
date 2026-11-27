// Typed wrappers around backend commands. The only place React calls invoke().

import { Channel, invoke } from "@tauri-apps/api/core";
import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";

export interface DbInfo {
  path: string;
  schemaVersion: number;
  latestSchemaVersion: number;
  sizeBytes: number;
  conversations: number;
  messages: number;
}

export interface AppInfo {
  name: string;
  version: string;
  identifier: string;
  dataDir: string;
  debugBuild: boolean;
  db: DbInfo;
  activeStreams: number;
}

export interface Conversation {
  id: string;
  projectId: string;
  title: string;
  providerId: string;
  model: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
}

export type MessageStatus = "complete" | "streaming" | "cancelled" | "error";

export interface Message {
  id: string;
  conversationId: string;
  role: "user" | "assistant" | "system";
  content: string;
  status: MessageStatus;
  error: string | null;
  providerId: string | null;
  model: string | null;
  createdAt: number;
}

export interface ModelInfo {
  id: string;
  label: string;
}

export interface ProviderInfo {
  id: string;
  label: string;
  kind: "mock" | "local" | "cloud";
  available: boolean;
  note: string;
  models: ModelInfo[];
}

export interface CredentialStatus {
  providerId: string;
  stored: boolean;
  hint: string | null;
}

export interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

export interface AuditEvent {
  id: number;
  kind: string;
  detail: string;
  createdAt: number;
}

export interface SchedulerStatus {
  enabled: boolean;
  dryRun: boolean;
  queued: number;
  legacyControl: string | null;
  note: string;
}

export type ChatEvent =
  | { event: "started"; data: { streamId: string; messageId: string } }
  | { event: "delta"; data: { text: string } }
  | { event: "finished"; data: { status: MessageStatus; error: string | null } };

export interface SendResult {
  streamId: string;
  userMessage: Message | null;
  assistantMessage: Message;
}

export const api = {
  appInfo: () => invoke<AppInfo>("app_info"),

  settingsAll: () => invoke<Record<string, string>>("settings_get_all"),
  settingsSet: (key: string, value: string) => invoke<void>("settings_set", { key, value }),

  conversations: () => invoke<Conversation[]>("conversation_list"),
  conversationCreate: (providerId: string, model: string) =>
    invoke<Conversation>("conversation_create", { providerId, model }),
  conversationRename: (id: string, title: string) => invoke<void>("conversation_rename", { id, title }),
  conversationSetModel: (id: string, providerId: string, model: string) =>
    invoke<void>("conversation_set_model", { id, providerId, model }),
  conversationDelete: (id: string) => invoke<number>("conversation_delete", { id }),
  conversationDeleteAll: () => invoke<number>("conversation_delete_all"),
  messages: (id: string) => invoke<Message[]>("conversation_messages", { id }),

  chatSend: (
    conversationId: string,
    providerId: string,
    model: string,
    content: string,
    onEvent: (e: ChatEvent) => void,
  ) => {
    const ch = new Channel<ChatEvent>();
    ch.onmessage = onEvent;
    return invoke<SendResult>("chat_send", { conversationId, providerId, model, content, onEvent: ch });
  },
  chatRegenerate: (conversationId: string, providerId: string, model: string, onEvent: (e: ChatEvent) => void) => {
    const ch = new Channel<ChatEvent>();
    ch.onmessage = onEvent;
    return invoke<SendResult>("chat_regenerate", { conversationId, providerId, model, onEvent: ch });
  },
  chatCancel: (streamId: string) => invoke<boolean>("chat_cancel", { streamId }),

  providers: () => invoke<ProviderInfo[]>("provider_list"),

  credentialStatus: (providerId: string) => invoke<CredentialStatus>("credential_status", { providerId }),
  credentialStore: (providerId: string, secret: string) =>
    invoke<CredentialStatus>("credential_store", { providerId, secret }),
  credentialDelete: (providerId: string) => invoke<void>("credential_delete", { providerId }),

  diagnostics: () => invoke<Check[]>("diagnostics_run"),
  schedulerStatus: () => invoke<SchedulerStatus>("scheduler_status"),
  auditRecent: (limit = 100) => invoke<AuditEvent[]>("audit_recent", { limit }),
  openDataDir: () => invoke<void>("open_data_dir"),
  windowOpen: () => invoke<string>("window_open"),
};

/** Cross-window notification that the conversation list changed. */
export const CONVERSATIONS_CHANGED = "omnex://conversations-changed";

export function notifyConversationsChanged(detail?: { deletedIds?: string[] }) {
  return emit(CONVERSATIONS_CHANGED, detail ?? {});
}

export function onConversationsChanged(cb: (detail: { deletedIds?: string[] }) => void): Promise<UnlistenFn> {
  return listen<{ deletedIds?: string[] }>(CONVERSATIONS_CHANGED, (e) => cb(e.payload ?? {}));
}

export function errorText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return String(e);
}
