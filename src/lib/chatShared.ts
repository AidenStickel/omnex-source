// Small in-window store shared by the chat page and the Orbit / Workbench shells:
// the model of the first chat pane (Workbench menu-bar picker) and the
// conversations opened in this session (Workbench editor tabs).

import { useSyncExternalStore } from "react";
import { SMART_PICK } from "./smartPickKey";

interface State {
  modelKey: string;
  activeConversationId: string | null;
  /** Conversation ids opened this session, oldest first (Workbench tabs). */
  openTabs: string[];
}

const MAX_TABS = 8;
// Smart pick (2026-12-28): the quick or the smart local model, picked per message (lib/smartPick.ts).
let state: State = { modelKey: SMART_PICK, activeConversationId: null, openTabs: [] };
const listeners = new Set<() => void>();

function update(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useChatShared(): State {
  return useSyncExternalStore(subscribe, () => state);
}

export function setSharedModel(modelKey: string) {
  if (modelKey !== state.modelKey) update({ modelKey });
}

export function setActiveConversation(id: string | null) {
  if (id === state.activeConversationId && (id === null || state.openTabs.includes(id))) return;
  const openTabs = id && !state.openTabs.includes(id) ? [...state.openTabs, id].slice(-MAX_TABS) : state.openTabs;
  update({ activeConversationId: id, openTabs });
}

export function closeTab(id: string) {
  update({ openTabs: state.openTabs.filter((t) => t !== id) });
}

/** Drop tabs whose conversations no longer exist. */
export function pruneTabs(existing: Set<string>) {
  const openTabs = state.openTabs.filter((t) => existing.has(t));
  if (openTabs.length !== state.openTabs.length) update({ openTabs });
}

// 5.7 AI Chat makeover: what the focused chat pane is showing, for the right-hand panel.
export interface PaneInfo {
  conversationId: string | null;
  title: string;
  model: string;
  providerId: string;
  webOn: boolean;
  actionsOn: boolean;
  ctx: { est: number; window: number; sent: number; dropped: number; memories: number; docChunks: number; summary: boolean; kind: string } | null;
  files: { name: string; bytes: number; kind: string }[];
  outputTokens: number;
  costUsd: number;
}
let pane: PaneInfo | null = null;
const paneListeners = new Set<() => void>();
export function setPaneInfo(next: PaneInfo | null) {
  if (JSON.stringify(next) === JSON.stringify(pane)) return;
  pane = next;
  paneListeners.forEach((l) => l());
}
export function usePaneInfo(): PaneInfo | null {
  return useSyncExternalStore((l) => {
    paneListeners.add(l);
    return () => paneListeners.delete(l);
  }, () => pane);
}
