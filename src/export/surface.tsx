import { preparePalette } from "../flow";
import { channel } from "../channel";
import { call, ios } from "../native";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { Stage } from "../Stage";
import { Transport } from "../transport";
import { advanceFrame, schedule, metrics, prepareLayers } from "../frames";
import { movie, type Plan } from "./encode";
import type { Settings, Track } from "../library";

export type Job = {
  track: Track;
  s: Settings;
  duration: number;
  plan: Plan;
  diagnostics?: boolean;
  workAhead?: boolean;
};
const quiet = () => {};
const frame = () => new Promise(requestAnimationFrame);
export function surface(channelName: string, external = false) {
  const bus = channel(channelName);
  const node = document.getElementById("root")!;
  const root = createRoot(node);
  const deck = new Transport();
  let pos = 0,
    ended = false,
    show: Job | undefined;
  deck.now = () => pos;
  const tag = document.createElement("div");
  if (!external) {
    window.__frameMs = 0;
    // A thin guard outside the encoded rectangle identifies completed paints.
    tag.id = "frame-number";
    tag.style.cssText =
      "position:fixed;bottom:0;left:0;width:100%;height:4px;z-index:100;background:#fff";
    document.body.append(tag);
    node.style.cssText = "position:fixed;inset:0 0 4px;height:auto";
  }
  let video: Awaited<ReturnType<typeof movie>>,
    iterator: ReturnType<NonNullable<typeof video>["frames"]> | undefined;
  let context: CanvasRenderingContext2D | null = null,
    lastStamp = NaN,
    lastLoop = -1;
  // Only one extra request. Copy the result before advancing a pooled decoder.
  const readNext = () =>
    iterator!.next().then(
      (result) => ({ shot: result.value }),
      (error) => ({ error }),
    );
  let pending: ReturnType<typeof readNext> | undefined;
  const release = () => {
    pending = undefined;
    void iterator?.return?.(undefined).catch(() => {});
    iterator = undefined;
    video?.dispose();
    video = undefined;
    root.unmount();
    for (const m of Object.values(show?.track.media ?? {}))
      if (m?.file && m.url) URL.revokeObjectURL(m.url);
    show = undefined;
    tag.remove();
    bus.close();
  };
  window.addEventListener("pagehide", release, { once: true });
  const error = (v: unknown) => bus.postMessage({ error: String(v) });
  const render = () => {
    if (!show) return;
    const { track, s } = show;
    flushSync(() =>
      root.render(
        <Stage
          track={track}
          s={s}
          deck={deck}
          locked
          black={!!(show as any).black}
          onError={error}
          onStudio={quiet}
        />,
      ),
    );
  };
  bus.onmessage = async ({ data }) => {
    try {
      if (data.job) {
        if (show)
          for (const a of Object.values(show.track.media))
            if (a?.file && a.url) URL.revokeObjectURL(a.url);
        show = data.job;
        const { track, s, duration, plan } = show!;
        if (
          !external &&
          (innerWidth !== plan.width || innerHeight !== plan.height + 4)
        ) {
          throw Error(
            "离屏舞台尺寸不匹配，实际为 " +
              innerWidth +
              " × " +
              innerHeight +
              "，请尝试其他规格",
          );
        }
        for (const asset of Object.values(track.media))
          if (asset?.file) asset.url = URL.createObjectURL(asset.file);
        deck.duration = duration;
        if (external) {
          render();
          return;
        }
        schedule.count = Math.ceil(
          (plan.to - plan.from + plan.tail) * plan.fps - 1e-7,
        );
        schedule.fps = plan.fps;
        schedule.diagnostics = !!show!.diagnostics;
        schedule.workAhead = show!.workAhead !== false;
        pos = Math.max(0, plan.from - 0.65);
        deck.phase = "playing";
        if (s.backdrop === "video" && track.media.video?.file) {
          video = await movie(track, s);
          iterator = video?.frames(plan, schedule.count);
          if (iterator) pending = readNext();
        }
        if (
          s.backdrop === "flow" ||
          (s.backdrop === "image" && !track.media.image?.url) ||
          (s.backdrop === "video" && !track.media.video?.url) ||
          (s.backdrop === "sequence" && !track.cues?.length)
        )
          await preparePalette(track);
        render();
        if (iterator)
          context =
            document
              .querySelector<HTMLCanvasElement>("#movie-frame")
              ?.getContext("2d") ?? null;
        await document.fonts.ready;
        await Promise.all(Array.from(document.images).map((im) => im.decode()));
        await frame();
        await frame();
        await prepareLayers(plan.from);
        // Warm up layout and springs. No idle wall time leaks into the export.
        for (let i = 0; i <= 39; i++) {
          pos = Math.max(0, plan.from - (39 - i) / 60);
          advanceFrame((i * 1000) / 60, "warm", i);
        }
        await frame();
        bus.postMessage({ ready: true });
      } else if (external && show && data.settings) {
        show.s = data.settings;
        show.track = { ...show.track, title: data.title, artist: data.artist };
        render();
      } else if (external && show && data.sync) {
        const x = data.sync;
        pos = x.time;
        deck.phase = x.phase;
        deck.seekId = x.seekId;
        (show as any).black = x.black;
        render();
      } else if (show && !external && typeof data.index === "number") {
        const { plan } = show,
          i = data.index;
        const time = plan.from + i / plan.fps;
        const start = schedule.diagnostics ? performance.now() : 0;
        if (pending) {
          const result = await pending;
          if ("error" in result) throw result.error;
          const { shot } = result;
          if (!shot || !context) throw Error("背景视频缺帧");
          const canvas = context.canvas;
          const resized =
            canvas.width !== shot.canvas.width ||
            canvas.height !== shot.canvas.height;
          const stamp =
            "timestamp" in shot && typeof shot.timestamp === "number"
              ? shot.timestamp
              : NaN;
          const loop =
            video && "length" in video ? Math.floor(time / video.length) : -1;
          if (
            resized ||
            loop < 0 ||
            loop !== lastLoop ||
            !Number.isFinite(stamp) ||
            stamp !== lastStamp
          ) {
            if (resized) {
              canvas.width = shot.canvas.width;
              canvas.height = shot.canvas.height;
            }
            context.drawImage(shot.canvas, 0, 0);
            metrics.draws++;
          } else metrics.reused++;
          lastStamp = stamp;
          lastLoop = loop;
          pending = i + 1 < schedule.count ? readNext() : undefined;
        }
        if (i > 0) await prepareLayers(Math.min(time, plan.to));
        const animStart = schedule.diagnostics ? performance.now() : 0;
        if (schedule.diagnostics) metrics.backgroundMs += animStart - start;
        const beforeFlow = metrics.backgroundMs;
        // Use substeps for the spring and word-mask clock at low output rates.
        if (i > 0) {
          const steps = Math.ceil(60 / plan.fps);
          for (let sub = 1; sub < steps; sub++) {
            const tick = (i - 1 + sub / steps) / plan.fps;
            pos = Math.min(plan.from + tick, plan.to);
            advanceFrame(650 + tick * 1000, "intermediate", i);
          }
        }
        pos = Math.min(time, plan.to);
        if (!ended && time >= plan.to) {
          ended = true;
          deck.phase = "ended";
          render();
        }
        advanceFrame(650 + (i * 1000) / plan.fps, "output", i);
        if (schedule.diagnostics) {
          metrics.animationMs +=
            performance.now() - animStart - (metrics.backgroundMs - beforeFlow);
          if (i === schedule.count - 1) bus.postMessage({ stats: metrics });
        }
        const n = i + 1;
        tag.style.backgroundColor =
          "rgb(" +
          [n & 15, (n >> 4) & 15, (n >> 8) & 15]
            .map((x) => x * 16 + 7)
            .join(",") +
          ")";
        if (ios) {
          await frame();
          await call("paint", { index: i });
        }
      }
    } catch (e) {
      error(e);
    }
  };
  bus.postMessage({ boot: true });
}
