// Hands on screen: whether it's on, read synchronously by the voice phrases ("hands off" means this only while it's
// on; otherwise Argus's own "hands off" answers). Tiny on purpose: the phrase catalog imports it.
/** `undo`: a hand changed a window that "put it back" can return. */
export const hsFlag = { on: false, undo: false };
