import FlowWorker from "./flow.worker?worker&inline";
import { metrics, schedule, subscribeFrame } from "./frames";
import { paintFlow, type RGB } from "./flow";

// One allocation per slot. A late result can only feed the free list, never
// replace a different frame. No worker response is on the critical path.
export function cacheFlow(
  g: CanvasRenderingContext2D,
  frame: ImageData,
  palette: RGB[],
  speed: number,
) {
  const { width: w, height: h } = frame;
  const at = (ms: number) => (ms * 0.00022 * speed) / 100;
  const ready = new Map<number, ArrayBuffer>();
  let worker: Worker | undefined,
    next = 0,
    used = -1;
  const stop = () => {
    worker?.terminate();
    worker = undefined;
    ready.clear();
  };
  const enqueue = (buf: ArrayBuffer) => {
    if (!worker || next >= schedule.count) return;
    const index = next++;
    try {
      worker.postMessage(
        {
          buf,
          index,
          w,
          h,
          palette,
          t: at(650 + (index * 1000) / schedule.fps),
          measure: schedule.diagnostics,
        },
        [buf],
      );
    } catch {
      stop();
    }
  };
  if (!speed) {
    paintFlow(g, frame, palette, 0);
    return () => {};
  }
  // Avoid competing with software encoding and CPU compositing for cores.
  if (schedule.workAhead)
    try {
      worker = new FlowWorker();
      worker.onerror = (e) => {
        e.preventDefault();
        stop();
      };
      worker.onmessageerror = stop;
      worker.onmessage = ({ data: { index, buf, ms } }) => {
        if (!worker) return;
        metrics.workerMs += ms;
        if (index <= used) enqueue(buf);
        else ready.set(index, buf);
      };
      for (let i = 0; i < Math.min(8, schedule.count); i++)
        enqueue(new ArrayBuffer(w * h * 4));
    } catch {
      stop();
    }
  const off = subscribeFrame((ms, step) => {
    if (!step.paint) return;
    const start = schedule.diagnostics ? performance.now() : 0;
    // The last warm tick and output zero have identical absolute time.
    const i = step.phase === "warm" ? 0 : step.index;
    if (used === i) return;
    used = i;
    const buf = ready.get(i);
    if (buf) {
      ready.delete(i);
      g.putImageData(new ImageData(new Uint8ClampedArray(buf), w, h), 0, 0);
      enqueue(buf);
      metrics.flowHits++;
    } else {
      paintFlow(g, frame, palette, at(ms));
      metrics.flowFallbacks++;
    }
    if (schedule.diagnostics) metrics.backgroundMs += performance.now() - start;
  });
  return () => {
    off();
    stop();
  };
}
