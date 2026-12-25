// Typed wrappers around backend commands. The only place React calls invoke().

import type { LibraryPassage } from "./library";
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
  actionsEnabled?: boolean;
  cliSessionId?: string | null;
  /** 5.8: never kept after you leave it, never synced or remembered. */
  temporary?: boolean;
  /** 5.8: About you is not sent in this chat. */
  aboutOff?: boolean;
  /** 5.8: "", "off", "low", "medium" or "high". */
  thinking?: string;
  /** 5.9: folder ("" = none), tags and archive. */
  folder?: string;
  tags?: string[];
  archived?: boolean;
  /** 5.11: where a synced chat comes from ("web:claude:<id>", "web:chatgpt:<id>", "claude-code:<id>", "codex:<id>"). */
  source?: string | null;
  /** 5.11: the original chat's address and when live sync last changed it. */
  syncUrl?: string | null;
  syncedAt?: number | null;
}

/** 5.8: an earlier answer to one of your messages (kept on Retry and Edit). */
export interface MessageVersion { id: string; anchorId: string; content: string; providerId: string | null; model: string | null; createdAt: number }

export type MessageStatus = "complete" | "streaming" | "cancelled" | "error";

/** 5.9: a PDF, Word, Excel or PowerPoint attachment (text is read from it on this PC). */
export const isDocument = (a: { kind: string; mime: string }) => a.kind === "text" && /^application\/(pdf|vnd\.openxmlformats|vnd\.ms-excel|vnd\.oasis)/.test(a.mime);

export interface AttachmentInfo {
  id: string;
  name: string;
  /** 5.9: PDF, Word, Excel and PowerPoint files are "text" with their own mime type (see isDocument). */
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
  /** 5.8.4: the AI's reasoning before this answer, when the model shares it. */
  reasoning?: string | null;
  /** 5.11: where it was written: "claude" (claude.ai), "chatgpt", "claude-code", "codex"; null = in Omnex. */
  origin?: string | null;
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

export interface UsageInfo {
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  /** 5.12: the tokens were estimated (the provider reported none for this answer). */
  estimated?: boolean;
}

export type ChatEvent =
  | { event: "started"; data: { streamId: string; messageId: string } }
  | { event: "delta"; data: { text: string } }
  | { event: "reasoning"; data: { text: string } }
  | { event: "finished"; data: { status: MessageStatus; error: string | null; usage: UsageInfo | null } };

export interface SendResult {
  streamId: string;
  before: Message[];
  assistantMessage: Message;
  /** 5.14 (N187): library passages this answer was given. */
  library?: LibraryPassage[];
}

export type Privacy = "check" | "allow" | "redact";

export const api = {
  appInfo: () => invoke<AppInfo>("app_info"),

  settingsAll: () => invoke<Record<string, string>>("settings_get_all"),
  settingsSet: (key: string, value: string) => invoke<void>("settings_set", { key, value }),

  conversations: () => invoke<Conversation[]>("conversation_list"),
  conversationCreate: (providerId: string, model: string, temporary = false) =>
    invoke<Conversation>("conversation_create", { providerId, model, temporary }),
  // 5.8: versions, edit, per-chat options, temporary chats
  messageVersions: (conversationId: string) => invoke<MessageVersion[]>("message_versions", { conversationId }),
  // 5.12 (CHAT-01): an edit that would remove later messages fails with "EDIT_REMOVES_LATER: <n>" until n is confirmed.
  messageEdit: (conversationId: string, messageId: string, content: string, confirmedRemoved: number | null = null) =>
    invoke<void>("message_edit", { conversationId, messageId, content, confirmedRemoved }),
  versionRestore: (conversationId: string, versionId: string) => invoke<void>("version_restore", { conversationId, versionId }),
  conversationOptions: (id: string, o: { aboutOff?: boolean; thinking?: string }) => invoke<void>("conversation_options", { id, aboutOff: o.aboutOff ?? null, thinking: o.thinking ?? null }),
  temporaryPurge: (keep: string | null) => invoke<number>("temporary_purge", { keep }),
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
    web = false,
    deep = false,
    researchId: string | null = null,
    library = false,
  ) => {
    const ch = new Channel<ChatEvent>();
    ch.onmessage = onEvent;
    return invoke<SendResult>("chat_send", {
      deep,
      researchId,
      library,
      conversationId,
      providerId,
      model,
      content,
      attachmentIds,
      privacy,
      web,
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
  cliSignIn: (providerId: string) => invoke<void>("cli_sign_in", { providerId }),
  cliInstall: (providerId: string) => invoke<string>("cli_install", { providerId }),

  usageSummary: () => invoke<UsageSummary>("usage_summary"),
  offlineSet: (enabled: boolean) => invoke<void>("offline_set", { enabled }),

  attachmentsPick: () => invoke<AttachmentInfo[]>("attachments_pick"),
  attachmentDiscard: (id: string) => invoke<void>("attachment_discard", { id }),

  credentialStatus: (providerId: string) => invoke<CredentialStatus>("credential_status", { providerId }),
  credentialStore: (providerId: string, secret: string) =>
    invoke<CredentialStatus>("credential_store", { providerId, secret }),
  credentialDelete: (providerId: string) => invoke<void>("credential_delete", { providerId }),

  diagnostics: () => invoke<Check[]>("diagnostics_run"),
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

// ---------- 4.2 workspaces ----------

export interface Project {
  id: string;
  name: string;
  description: string;
  instructions: string;
  defaultModel: string | null;
  offlineOnly: boolean;
  docsCloudAllowed: boolean;
  createdAt: number;
  updatedAt: number;
  conversationCount: number;
  memoryCount: number;
}

export type MemoryKind = "decision" | "requirement" | "progress" | "note" | "fact";
export type MemoryAccess = "all" | "local" | "off";

export interface Memory {
  id: string;
  projectId: string | null;
  kind: MemoryKind;
  content: string;
  access: MemoryAccess;
  source: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface SearchHit {
  conversationId: string;
  conversationTitle: string;
  projectId: string;
  messageId: string;
  role: string;
  snippet: string;
  createdAt: number;
}

export interface ImportResult {
  format: string;
  imported: number;
  skippedDuplicates: number;
  messages: number;
}

export interface Snapshot {
  id: string;
  projectId: string;
  name: string;
  sizeBytes: number;
  createdAt: number;
}

export interface BackupInfo {
  name: string;
  sizeBytes: number;
  createdAt: number;
  /** 5.12: "daily", "reset", "downgrade" or "restore". */
  kind: string;
}

export const workspaces = {
  projects: () => invoke<Project[]>("project_list"),
  projectCreate: (name: string) => invoke<Project>("project_create", { name }),
  projectUpdate: (
    id: string,
    update: Pick<Project, "name" | "description" | "instructions" | "defaultModel" | "offlineOnly" | "docsCloudAllowed">,
  ) => invoke<Project>("project_update", { id, update }),
  projectDelete: (id: string) => invoke<void>("project_delete", { id }),
  conversationCreateIn: (providerId: string, model: string, projectId: string) =>
    invoke<Conversation>("conversation_create", { providerId, model, projectId }),
  conversationMove: (id: string, projectId: string) => invoke<void>("conversation_move", { id, projectId }),
  memories: (projectId: string | null, includeGlobal: boolean) =>
    invoke<Memory[]>("memory_list", { projectId, includeGlobal }),
  memorySave: (m: { id?: string | null; projectId: string | null; kind: MemoryKind; content: string; access: MemoryAccess; source?: string | null }) =>
    invoke<Memory>("memory_save", { id: m.id ?? null, projectId: m.projectId, kind: m.kind, content: m.content, access: m.access, source: m.source ?? null }),
  memoryDelete: (id: string) => invoke<void>("memory_delete", { id }),
  branch: (conversationId: string, messageId: string) => invoke<string>("conversation_branch", { conversationId, messageId }),
  search: (query: string, projectId: string | null) => invoke<SearchHit[]>("search_messages", { query, projectId }),
  importConversations: (projectId: string) => invoke<ImportResult | null>("import_conversations", { projectId }),
  projectExport: (projectId: string, includeAttachments: boolean) =>
    invoke<string | null>("project_export", { projectId, includeAttachments }),
  projectImport: () => invoke<string | null>("project_import"),
  snapshotCreate: (projectId: string, name: string) => invoke<Snapshot>("snapshot_create", { projectId, name }),
  snapshots: (projectId: string) => invoke<Snapshot[]>("snapshot_list", { projectId }),
  snapshotRestore: (id: string) => invoke<string>("snapshot_restore", { id }),
  snapshotDelete: (id: string) => invoke<void>("snapshot_delete", { id }),
  backupNow: () => invoke<BackupInfo>("backup_now"),
  backups: () => invoke<BackupInfo[]>("backup_list"),
  backupOpenDir: () => invoke<void>("backup_open_dir"),
  backupRestore: (name: string) => invoke<void>("backup_restore", { name }),
};

export const PROJECTS_CHANGED = "omnex://projects-changed";
export function notifyProjectsChanged() {
  return emit(PROJECTS_CHANGED, {});
}
export function onProjectsChanged(cb: () => void): Promise<UnlistenFn> {
  return listen(PROJECTS_CHANGED, () => cb());
}

// ---------- 4.3 memory and knowledge ----------

export interface KbDocument {
  id: string;
  projectId: string;
  name: string;
  sizeBytes: number;
  chunkCount: number;
  embeddedChunks: number;
  createdAt: number;
}

export interface ChunkHit {
  chunkId: number;
  documentId: string;
  documentName: string;
  idx: number;
  content: string;
  score: number;
  matchedBy: "keyword" | "meaning" | "both";
}

export interface StoredSummary {
  summary: string;
  covered: number;
  model: string;
}

export const knowledge = {
  documents: (projectId: string) => invoke<KbDocument[]>("document_list", { projectId }),
  add: (projectId: string) => invoke<KbDocument[]>("document_add", { projectId }),
  remove: (id: string) => invoke<void>("document_delete", { id }),
  buildIndex: (projectId: string) => invoke<{ embedded: number; remaining: number; model: string }>("kb_build_index", { projectId }),
  search: (projectId: string, query: string) =>
    invoke<{ hits: ChunkHit[]; semanticNote: string | null }>("kb_search", { projectId, query }),
  summarize: (conversationId: string, providerId: string, model: string, allowSensitive = false) =>
    invoke<StoredSummary & { usage: UsageInfo | null }>("conversation_summarize", { conversationId, providerId, model, allowSensitive }),
  summary: (conversationId: string) => invoke<StoredSummary | null>("conversation_summary", { conversationId }),
};

// ---------- 4.4 automation ----------

export type TaskState =
  | "queued"
  | "ready"
  | "submitting"
  | "running"
  | "completed"
  | "waiting_limit"
  | "paused"
  | "blocked"
  | "failed"
  | "cancelled"
  | "unknown_submission";

export interface Task {
  id: string;
  projectId: string;
  conversationId: string | null;
  title: string;
  prompt: string;
  providerId: string;
  model: string;
  state: TaskState;
  priority: number;
  dryRun: boolean;
  allowSensitive: boolean;
  maxAttempts: number;
  attempts: number;
  maxContinuations: number;
  continuations: number;
  verifyContains: string | null;
  verifyRegex: string | null;
  verifyFiles: string | null;
  nextPrompt: string | null;
  nextRunAt: number;
  lastError: string | null;
  statusNote: string | null;
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
  position: number;
  dependsOn: string | null;
  runAt: number;
  recurrence: string | null;
  requiresApproval: boolean;
  approved: boolean;
  checkpointToMemory: boolean;
  /** N183: for a completed task, "pass" when its checks were set and passed, else "none". */
  proof?: "pass" | "none" | "";
}

export interface Attempt {
  id: string;
  taskId: string;
  attemptNo: number;
  kind: string;
  state: string;
  messageId: string | null;
  stopReason: string | null;
  error: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  startedAt: number;
  finishedAt: number | null;
}

export interface AutomationStatus {
  enabled: boolean;
  dryRun: boolean;
  heartbeatAgeMs: number;
  healthy: boolean;
  busy: boolean;
  restarts: number;
  lastError: string | null;
  counts: Record<string, number>;
  legacyControl: string | null;
}

export type TaskAction = "pause" | "resume" | "cancel" | "retry" | "mark_done" | "run_real" | "approve_sensitive" | "approve";

export const automation = {
  status: () => invoke<AutomationStatus>("automation_status"),
  set: (enabled?: boolean, dryRun?: boolean) => invoke<void>("automation_set", { enabled: enabled ?? null, dryRun: dryRun ?? null }),
  emergencyStop: () => invoke<void>("automation_emergency_stop"),
  tasks: () => invoke<Task[]>("task_list"),
  create: (task: {
    idempotencyKey: string;
    projectId: string;
    conversationId: string | null;
    title: string;
    prompt: string;
    providerId: string;
    model: string;
    priority: number;
    dryRun: boolean;
    maxAttempts: number;
    maxContinuations: number;
    verifyContains: string | null;
    verifyRegex: string | null;
    verifyFiles: string | null;
    dependsOn?: string[];
    runAt?: number;
    recurrence?: string | null;
    requiresApproval?: boolean;
    checkpointToMemory?: boolean;
  }) => invoke<Task>("task_create", { task }),
  attempts: (taskId: string) => invoke<Attempt[]>("task_attempts", { taskId }),
  action: (id: string, action: TaskAction) => invoke<Task>("task_action", { id, action }),
  remove: (id: string) => invoke<void>("task_delete", { id }),
  userActive: (conversationId: string) => invoke<void>("automation_user_active", { conversationId }),
  usageDaily: (days: number) => invoke<{ day: string; tokens: number }[]>("usage_daily", { days }),
};

export const AUTOMATION_CHANGED = "omnex://automation-changed";
export function onAutomationChanged(cb: () => void): Promise<UnlistenFn> {
  return listen(AUTOMATION_CHANGED, () => cb());
}

/** In-window request to open a conversation in the chat page (command panel, Bento tiles). */
export const OPEN_CONVERSATION = "omnex:open-conversation";
export function requestOpenConversation(id: string | null) {
  window.dispatchEvent(new CustomEvent(OPEN_CONVERSATION, { detail: id }));
}

/** In-window request to switch the main page (e.g. Connections → Chat). */
export const NAVIGATE = "omnex:navigate";

// ---------- 4.5 command center ----------

export interface Limit {
  providerId: string;
  resetAt: number;
  exact: boolean;
  reason: string;
}

export interface ProviderUsage {
  providerId: string;
  label: string;
  kind: string;
  requestsToday: number;
  tokensToday: number;
  requestsMonth: number;
  tokensMonth: number;
  costMonth: number;
  limit: Limit | null;
}

export interface PromptTemplate {
  id: string;
  name: string;
  body: string;
  variables: string[];
  updatedAt: number;
}

export interface ComputerAction {
  id: string;
  conversationId: string | null;
  messageId: string | null;
  kind: string;
  params: Record<string, unknown>;
  state: "pending" | "approved" | "denied" | "done" | "failed";
  result: string | null;
  createdAt: number;
}

export interface SyncFolder {
  tool: "claude-code" | "codex";
  folder: string;
  sessions: number;
  enabled: boolean;
  lastActivity: number;
}

export const center = {
  usageMeter: () => invoke<ProviderUsage[]>("usage_meter"),
  limitClear: (providerId: string) => invoke<void>("usage_limit_clear", { providerId }),
  taskMove: (id: string, up: boolean) => invoke<void>("task_move", { id, up }),
  templates: () => invoke<PromptTemplate[]>("template_list"),
  templateSave: (id: string | null, name: string, body: string) => invoke<PromptTemplate>("template_save", { id, name, body }),
  templateDelete: (id: string) => invoke<void>("template_delete", { id }),
  actions: (conversationId: string) => invoke<ComputerAction[]>("actions_list", { conversationId }),
  actionsSetEnabled: (conversationId: string, enabled: boolean) => invoke<void>("actions_set_enabled", { conversationId, enabled }),
  actionDecide: (id: string, approve: boolean) => invoke<ComputerAction>("action_decide", { id, approve }),
  grants: () => invoke<string[]>("action_grants"),
  grantAdd: () => invoke<string[]>("action_grant_add"),
  grantRemove: (path: string) => invoke<string[]>("action_grant_remove", { path }),
  syncFolders: () => invoke<SyncFolder[]>("session_sync_folders"),
  syncSet: (tool: string, folder: string, enabled: boolean) => invoke<number>("session_sync_set", { tool, folder, enabled }),
  syncNow: () => invoke<number>("session_sync_now"),
  shortcutsSet: (open: string, automation: string, stop: string, quick?: string) => invoke<string[]>("shortcuts_set", { open, automation, stop, quick: quick ?? null }),
  openClaudeSession: (conversationId: string) => invoke<void>("cli_open_session", { conversationId }),
  /** Full screen for this window; toggles when `on` is omitted. `remember` saves it as the launch default. */
  fullscreen: (on: boolean | null, remember: boolean) => invoke<boolean>("window_fullscreen", { on, remember }),
  /** macOS only: a warning when Omnex runs from a read-only location where updates can't install. */
  locationWarning: () => invoke<string | null>("app_location_warning"),
  /** macOS: copy Omnex into Applications, clear the download flag, reopen it there. */
  moveToApplications: () => invoke<string>("move_to_applications"),
};

export const ACTIONS_CHANGED = "omnex://actions-changed";

/** "in 2h 14m" style countdown. */
export function countdown(ms: number): string {
  const s = Math.max(0, Math.round((ms - Date.now()) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}
