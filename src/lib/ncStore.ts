// Shared state between the notification buttons (placed inside each layout's
// navigation) and the notification center overlays (panel, toasts, popups).

import { useSyncExternalStore } from "react";

interface NcState {
  unread: number;
  avatar: string | null;
  name: string | null;
  open: boolean;
  /** Where the bell is, so the panel opens next to it. */
  anchor: { left: number; top: number; right: number; bottom: number } | null;
}

let state: NcState = { unread: 0, avatar: null, name: null, open: false, anchor: null };
const subs = new Set<() => void>();

export function setNc(patch: Partial<NcState>) {
  state = { ...state, ...patch };
  subs.forEach((f) => f());
}

export function useNc(): NcState {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => state,
  );
}
