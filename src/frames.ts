// Only the isolated export stage uses the stepped clock.
declare global {
  interface Window {
    __frameMs?: number;
  }
}
export type Phase = "warm" | "intermediate" | "output";
export type Step = { phase: Phase; index: number; paint: boolean };
type Listener = (t: number, step: Step) => void;
const listeners = new Set<Listener>();
export const schedule = {
  fps: 60,
  count: 0,
  diagnostics: false,
  workAhead: true,
};
export const metrics = {
  backgroundMs: 0,
  animationMs: 0,
  workerMs: 0,
  flowHits: 0,
  flowFallbacks: 0,
  draws: 0,
  reused: 0,
  warm: 0,
  intermediate: 0,
  output: 0,
};
const layers = new Set<(time: number) => Promise<void>>();
export function timeLayer(fn: (time: number) => Promise<void>) {
  layers.add(fn);
  return () => {
    layers.delete(fn);
  };
}
export async function prepareLayers(time: number) {
  if (layers.size) await Promise.all(Array.from(layers, (draw) => draw(time)));
}
// Subscribe in the owning document so an external display keeps its clock.
export function liveFrames(el: Element, fn: (t: number) => void) {
  const doc = el.ownerDocument,
    win = doc.defaultView!;
  let id = 0;
  const loop = (time: number) => {
    id = win.requestAnimationFrame(loop);
    fn(time);
  };
  const sync = () => {
    win.cancelAnimationFrame(id);
    if (!doc.documentElement.classList.contains("encoding"))
      id = win.requestAnimationFrame(loop);
  };
  doc.addEventListener("stage-encoding", sync);
  sync();
  return () => {
    win.cancelAnimationFrame(id);
    doc.removeEventListener("stage-encoding", sync);
  };
}
export const controlled = () => window.__frameMs !== undefined;
export function subscribeFrame(fn: Listener) {
  if (controlled()) listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
type Playback = { at: number; offset: number; rate: number; end: number };
const running = new WeakMap<Animation, Playback>();
export function advanceFrame(ms: number, phase: Phase, index: number) {
  window.__frameMs = ms;
  const step = {
    phase,
    index,
    paint: phase === "output" || (phase === "warm" && index === 39),
  };
  if (schedule.diagnostics) metrics[phase]++;
  for (const fn of listeners) fn(ms, step);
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
