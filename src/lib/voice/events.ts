// Voice control: window events between VoiceControl and the pages it drives.

/** Handled by the left (or only) chat pane in ChatPane.tsx. */
export const VOICE_CHAT = "omnex:voice-chat";
export type VoiceChatOp =
  | { op: "send"; text?: string }
  | { op: "stop" }
  | { op: "regenerate" }
  | { op: "model"; key: string }
  | { op: "last"; reply: (text: string) => void }
  | { op: "conv"; reply: (c: { id: string | null; title: string }) => void }
  | { op: "status"; reply: (s: { busy: boolean; lastId: string | null; lastText: string }) => void };

/** Opens the command palette with a search filled in: detail `{ query }`. */
export const OPEN_PALETTE = "omnex:open-palette";
/** Starts listening for one command now (palette, mic button): no detail. */
export const VOICE_LISTEN = "omnex:voice-listen";
/** Installs opens this item's install dialog once the page is shown (sessionStorage key). */
export const INSTALLS_OPEN_KEY = "omnex.installs.open";
/** The Voice page opens this sheet once it is shown (sessionStorage key, e.g. "listening"). */
export const VOICE_PAGE_SHEET_KEY = "omnex.voicePage.sheet";
/** Voice control drafted a new ability (v3/propose.ts): detail `{ note }` for the voice panel. */
export const VOICE_DRAFT = "omnex:voice-draft";
