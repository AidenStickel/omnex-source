// Companion: "Always listen for my wake word" (owner, 2026-12-26). Pure, for the tests (tests/ui/companionVoice).

/** Turn listening back on after any pause that wasn't the owner's own "Mic off" / "stop listening". */
export const shouldResume = (ui: { wakePaused: boolean }, pausedByUser: boolean, always: boolean): boolean => always && ui.wakePaused && !pausedByUser;
