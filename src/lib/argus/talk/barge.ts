// Barge-in level (owner's answer 4): kept tiny because voice control's start-up code uses it. While Omnex speaks,
// echo cancellation removes most of its own voice; what still leaks back scales with how loud it is speaking now
// (the speech meter), so that part is taken off and the rest counts 40% (as before): only clearly louder speech (the owner)
// stops it. Tests: tests/ui/argusTalk.test.mjs.
export const BARGE = { echo: 0.035, scale: 0.4 };
export function bargeLevel(mic: number, speaking: number): number {
  return Math.max(0, mic - BARGE.echo * Math.max(0, Math.min(1, speaking))) * BARGE.scale;
}
