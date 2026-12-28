// Smart pick's model key (rule: smartPick.ts). Tiny on purpose: the chat pickers load it at start-up.

/** The model key the pickers use for Smart pick ("provider::model" like every other key). */
export const SMART_PICK = "smart::local";
export const isSmartPick = (key: string | null | undefined) => key === SMART_PICK;
/** The label of a model key for a chip: "Smart pick", or the model's name without its provider. */
export const chipLabel = (key: string) => (isSmartPick(key) ? "Smart pick" : key.split("::")[1] || key);
/** Provider ids older versions saved that this one no longer has (the Mock AI, removed 2026-12-28). */
const REMOVED = ["mock"];
/** True for a model key ("provider::model") whose provider was removed. */
export const isRemovedKey = (key: string | null | undefined) => !!key && REMOVED.includes(key.split("::")[0]);
/** The key a picker or chat opens with: a missing or malformed key, or one naming the removed Mock AI, is Smart pick. */
export const liveKey = (key: string | null | undefined): string => (!key || !/^[^:]+::.+$/.test(key) || isRemovedKey(key) ? SMART_PICK : key);
