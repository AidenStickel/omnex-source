// Types shared by the chat pane's files (N200).
import type { ReactNode, RefObject } from "react";
import type { Conversation } from "../../lib/api";
import type { PaneActions } from "./parts";
import type { PaneState } from "./usePaneState";
import type { PaneActs } from "./paneActions";

export type ChatPaneProps = {
  conversationId: string | null;
  conversations: Conversation[];
  defaultModel?: string;
  focused: boolean;
  label: string;
  onFocus: () => void;
  onSelect: (id: string | null) => void;
  onClose?: () => void;
  newConversation?: (providerId: string, model: string) => Promise<Conversation>;
  actions?: PaneActions;
  /** Optional controlled model (Bento's "Active model" tile drives pane 0). */
  modelKey?: string;
  onModelKeyChange?: (key: string) => void;
  /** Split view: also send this pane's messages to the other pane (44). */
  sendBoth?: boolean;
  onToggleSendBoth?: () => void;
  /** 5.7: project of this chat (header and composer chip). */
  projectName?: string;
  /** 5.7: page-level buttons shown in this pane's header (Ask another AI, New window, Panel). */
  headerExtra?: ReactNode;
  /** Pill Tabs: the chat's extra buttons (Remember, Share, Export…) sit in one "More" menu, like the example. */
  compactHeader?: boolean;
};

/** Everything the pane's parts read: its state, its actions, its props and the send handle. */
export type PaneCtx = PaneState & PaneActs & { props: ChatPaneProps; sendRef: RefObject<PaneActs["send"]> };
