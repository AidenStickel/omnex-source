// Hands on screen: whether it's on, read synchronously by the voice phrases ("hands off" means this only while it's
// on; otherwise Argus's own "hands off" answers). Tiny on purpose: the phrase catalog imports it.
/** `undo`: a hand changed a window that "put it back" can return; `handAt`: when it last did; `voiceAt`: when voice
 *  control last did something it could undo. */
/** `mouse`: mouse mode is on (the hands on update's "click that" works in either mode). */
export const hsFlag = { on: false, undo: false, handAt: 0, voiceAt: 0, heldAt: 0, mouse: false };

/** How long after letting go of a window "maximize", "half left"… still mean it (`heldAt`: when a hand last held one). */
export const HELD_MS = 8000;
export const heldWindow = (now: number) => hsFlag.on && now - hsFlag.heldAt < HELD_MS;

/** How long after a hand's change "put it back" still means it once hands on screen is off. */
export const UNDO_MS = 120_000;
/** "Put it back" means the hand's window: while hands on screen is on, or shortly after with nothing newer by voice. */
export const meansHands = (now: number) => hsFlag.undo && (hsFlag.on || (now - hsFlag.handAt < UNDO_MS && hsFlag.voiceAt <= hsFlag.handAt));
