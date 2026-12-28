// One-press local AI setup: running the spoken command (onePressActions.ts). Opens the panel on the Local AI Center,
// which scans this PC; installing still needs the owner's press of "Install and set up".
import { openOnePress } from "../../onepress/api";
import { EXTRA, type RunResult } from "../registry";

Object.assign(EXTRA, {
  async local_ai_setup(): Promise<RunResult> {
    openOnePress(true, "voice");
    return { say: "Checking this PC for the best local models. I'll show you the picks; nothing installs until you say so." };
  },
} satisfies typeof EXTRA);
