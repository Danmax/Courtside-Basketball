export const STINGER_FPS = 30;
export const STINGER_WIDTH = 1280;
export const STINGER_HEIGHT = 720;
const clamp = value => Math.max(0, Math.min(1, value));
const ease = value => { const t = clamp(value); return t * t * (3 - 2 * t); };
export function stingerTiming(durationMs) {
  return { cutPointMs: durationMs / 2, coveredFromMs: durationMs * .35, coveredToMs: durationMs * .65 };
}
// Fully covered for the middle 30%; the first and final frames are transparent.
export function stingerCoverage(elapsedMs, durationMs) {
  const progress = elapsedMs / durationMs;
  if (progress <= 0 || progress >= 1) return 0;
  return progress < .35 ? ease(progress / .35) : progress > .65 ? ease((1 - progress) / .35) : 1;
}
