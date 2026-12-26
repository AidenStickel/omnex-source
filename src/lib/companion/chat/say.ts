// Companion chat (Part 1d): tell the desktop companion what to do and reach voice control. The same as cmdKit's
// helpers, kept here because importing cmdKit into the chat page made the build split out a runtime file that
// every page then waited for (start-up budget, N202).
import { emit } from "@tauri-apps/api/event";
import { TELL_EVENT } from "../events";

/** Tells the companion window what to do ({ op, arg }). */
export const tell = (op: string, arg = "") => void emit(TELL_EVENT, arg ? { op, arg } : { op }).catch(() => {});
/** A line in the companion's speech bubble. */
export const bubble = (text: string) => tell("say", text);
/** The main window's voice controller. */
export const voiceCtl = async () => (await import("../../../components/VoiceControl")).voiceController();
