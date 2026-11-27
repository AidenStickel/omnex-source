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
  parentId?: string | null;
}

export type MessageStatus = "complete" | "streaming" | "cancelled" | "error";

export interface AttachmentInfo {
  id: string;
  name: string;
  kind: "text" | "image";
  mime: string;
  sizeBytes: number;
}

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
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  attachments: AttachmentInfo[];
}

export type ProviderKind = "mock" | "local" | "cloud";

export interface ModelInfo {
  id: string;
  label: string;
  contextTokens: number | null;
  cloud: boolean;
}

export interface ProviderStatus {
  id: string;
  label: string;
  kind: ProviderKind;
  endpoint: string;
  defaultEndpoint: string;
  needsKey: boolean;
  hasKey: boolean;
  available: boolean;
  detail: string;
  blockedByOffline: boolean;
}

export interface CredentialStatus {
  providerId: string;
  stored: boolean;
  hint: string | null;
}

export interface Finding {
  kind: string;
  label: string;
  count: number;
  sample: string;
}

export interface BudgetStatus {
  limitUsd: number | null;
  spentUsd: number;
  unpricedRequests: number;
  monthStart: number;
}

export interface ContextSummary {
  messagesSent: number;
  messagesDropped: number;
  textAttachments: number;
  images: number;
  systemChars: number;
  contextTokens: number;
  memories?: number;
  docChunks?: number;
  summaryUsed?: boolean;
}

export interface Preflight {
  providerLabel: string;
  kind: ProviderKind;
  model: string;
  estInputTokens: number;
  estCostUsd: number | null;
  priceKnown: boolean;
  budget: BudgetStatus;
  findings: Finding[];
  blocked: string | null;
  needsConsent: boolean;
  context: ContextSummary;
  warnings: string[];
}

export interface UsageRow {
  providerId: string;
  model: string;
  kind: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface UsageSummary {
  budget: BudgetStatus;
  byModel: UsageRow[];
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

export interface UsageInfo {
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
}

export type ChatEvent =
  | { event: "started"; data: { streamId: string; messageId: string } }
  | { event: "delta"; data: { text: string } }
  | { event: "finished"; data: { status: MessageStatus; error: string | null; usage: UsageInfo | null } };

export interface SendResult {
  streamId: string;
  before: Message[];
  assistantMessage: Message;
}

export type Privacy = "check" | "allow" | "redact";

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

  chatPreflight: (
    conversationId: string | null,
    providerId: string,
    model: string,
    content: string,
    attachmentIds: string[],
    privacy: Privacy = "check",
  ) => invoke<Preflight>("chat_preflight", { conversationId, providerId, model, content, attachmentIds, privacy }),
  chatSend: (
    conversationId: string,
    providerId: string,
    model: string,
    content: string,
    attachmentIds: string[],
    privacy: Privacy,
    onEvent: (e: ChatEvent) => void,
  ) => {
    const ch = new Channel<ChatEvent>();
    ch.onmessage = onEvent;
    return invoke<SendResult>("chat_send", {
      conversationId,
      providerId,
      model,
      content,
      attachmentIds,
      privacy,
      onEvent: ch,
    });
  },
  chatRegenerate: (
    conversationId: string,
    providerId: string,
    model: string,
    privacy: Privacy,
    onEvent: (e: ChatEvent) => void,
  ) => {
    const ch = new Channel<ChatEvent>();
    ch.onmessage = onEvent;
    return invoke<SendResult>("chat_regenerate", { conversationId, providerId, model, privacy, onEvent: ch });
  },
  chatCancel: (streamId: string) => invoke<boolean>("chat_cancel", { streamId }),

  providerStatusList: () => invoke<ProviderStatus[]>("provider_status_list"),
  providerModels: (providerId: string, refresh = false) =>
    invoke<ModelInfo[]>("provider_models", { providerId, refresh }),
  providerSetEndpoint: (providerId: string, endpoint: string) =>
    invoke<void>("provider_set_endpoint", { providerId, endpoint }),

  usageSummary: () => invoke<UsageSummary>("usage_summary"),
  offlineSet: (enabled: boolean) => invoke<void>("offline_set", { enabled }),

  attachmentsPick: () => invoke<AttachmentInfo[]>("attachments_pick"),
  attachmentDiscard: (id: string) => invoke<void>("attachment_discard", { id }),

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
/** Backend: a conversation's messages changed (stream started or ended). */
export const CONVERSATION_UPDATED = "omnex://conversation-updated";
export const OFFLINE_CHANGED = "omnex://offline-changed";

export function notifyConversationsChanged(detail?: { deletedIds?: string[] }) {
  return emit(CONVERSATIONS_CHANGED, detail ?? {});
}

export function onConversationsChanged(cb: (detail: { deletedIds?: string[] }) => void): Promise<UnlistenFn> {
  return listen<{ deletedIds?: string[] }>(CONVERSATIONS_CHANGED, (e) => cb(e.payload ?? {}));
}

export function onConversationUpdated(cb: (conversationId: string) => void): Promise<UnlistenFn> {
  return listen<{ conversationId: string }>(CONVERSATION_UPDATED, (e) => cb(e.payload?.conversationId));
}

export function errorText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return String(e);
}

export function formatUsd(v: number | null | undefined): string {
  if (v === null || v === undefined) return "—";
  if (v === 0) return "$0";
  if (v < 0.01) return `$${v.toFixed(4)}`;
  return `$${v.toFixed(2)}`;
}

export function formatTokens(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  return n >= 10000 ? `${(n / 1000).toFixed(1)}k` : n.toLocaleString();
}
