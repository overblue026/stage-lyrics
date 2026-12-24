// Only the isolated export stage uses the stepped clock.
declare global {
  interface Window {
    __frameMs?: number;
  }
}
const listeners = new Set<(t: number) => void>();
export const controlled = () => window.__frameMs !== undefined;
export function subscribeFrame(fn: (t: number) => void) {
  if (controlled()) listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
type Playback = { at: number; offset: number; rate: number; end: number };
const running = new WeakMap<Animation, Playback>();
export function advanceFrame(ms: number) {
  window.__frameMs = ms;
  for (const fn of listeners) fn(ms);
  // AMLL pre-creates paused animations for upcoming lines. Never start these early.
  // Exiting words play backwards, while mask reveals and CSS transitions play forwards.
  for (const animation of document.getAnimations()) {
    let state = running.get(animation);
    if (animation.playState === "running") {
      const timing = animation.effect?.getComputedTiming();
      state = {
        at: ms,
        offset: Number(animation.currentTime ?? 0),
        rate: animation.playbackRate,
        end: Number(timing?.endTime ?? Infinity),
      };
      running.set(animation, state);
      animation.pause();
    }
    if (!state || !state.rate) continue;
    const position = state.offset + (ms - state.at) * state.rate;
    animation.currentTime = Math.min(state.end, Math.max(0, position));
    if (state.rate > 0 ? position >= state.end : position <= 0) {
      if (Number.isFinite(state.end)) animation.finish();
      running.delete(animation);
    }
  }
}
