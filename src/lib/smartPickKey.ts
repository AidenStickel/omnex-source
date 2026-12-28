// Smart pick's model key (rule: smartPick.ts). Tiny on purpose: the chat pickers load it at start-up.

/** The model key the pickers use for Smart pick ("provider::model" like every other key). */
export const SMART_PICK = "smart::local";
export const isSmartPick = (key: string | null | undefined) => key === SMART_PICK;
/** The label of a model key for a chip: "Smart pick", or the model's name without its provider. */
export const chipLabel = (key: string) => (isSmartPick(key) ? "Smart pick" : key.split("::")[1] || key);
