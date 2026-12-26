import { useLayoutEffect, useRef } from "react";
import { controlled, liveFrames, schedule, timeLayer } from "./frames";
import { animation } from "./animation";
import { openVideo } from "./export/encode";
import { iosMovie } from "./export/iosMovie";
import type { Cue, Media, Track } from "./library";
import type { Transport } from "./transport";

export function timeline(cues: Cue[], time: number, repeat: boolean) {
  const duration = cues.reduce((n, c) => n + c.seconds, 0);
  const cycle = repeat ? Math.floor((time + 1e-8) / duration) : 0;
  let local = Math.max(0, time - cycle * duration),
    i = 0;
  while (i + 1 < cues.length && local + 1e-8 >= cues[i].seconds) {
    local = Math.max(0, local - cues[i++].seconds);
  }
  const cue = cues[i],
    fade = Math.min(cue.seconds, cue.fade);
  if (cues.length === 1) return [{ cue, local: time, alpha: 1 }];
  const prev = cues[i - 1] ?? (cycle ? cues.at(-1) : null);
  if (prev && local < fade)
    return [
      { cue: prev, local: prev.seconds + local, alpha: 1 - local / fade },
      { cue, local, alpha: local / fade },
    ];
  return [{ cue, local, alpha: 1 }];
}
type Picture = HTMLCanvasElement | HTMLImageElement | OffscreenCanvas;
type Source = {
  at: (t: number) => Promise<{ image: Picture; index: number }>;
  dispose: () => void;
};
async function source(m: Media, video: boolean): Promise<Source> {
  if (video && m.file) {
    const film = controlled()
      ? await openVideo(m.file)
      : await iosMovie(m.file);
    let iterator: ReturnType<typeof film.frames> | undefined,
      next = -1,
      stamp = NaN;
    let previous: Picture | undefined;
    return {
      async at(t) {
        if (previous && t === stamp) return { image: previous, index: t };
        let image;
        if (controlled()) {
          if (!iterator || Math.abs(next - t) > 1e-6) {
            await iterator?.return?.(undefined);
            iterator = film.frames(
              { from: t, fps: schedule.fps },
              schedule.count,
            );
          }
          image = (await iterator.next()).value?.canvas;
          next = t + 1 / schedule.fps;
        } else image = await film.at(t);
        if (!image) throw Error("轮换视频缺帧");
        previous = image;
        stamp = t;
        return { image, index: t };
      },
      dispose() {
        void iterator?.return?.(undefined).catch(() => {});
        film.dispose();
      },
    };
  }
  if (m.animated && m.file) return animation(m.file);
  if (!m.url) throw Error("轮换素材丢失");
  const img = new Image();
  img.src = m.url;
  await img.decode();
  return {
    at: async () => ({ image: img, index: 0 }),
    dispose: () => img.removeAttribute("src"),
  };
}

type Props = {
  deck: Transport;
  onError: (message: string) => void;
  fit?: "cover" | "contain";
} & (
  | { media: Media; track?: never; repeat?: never }
  | { media?: never; track: Track; repeat: boolean }
);
export function TimedMedia({
  deck,
  onError,
  media,
  track,
  fit = "cover",
  repeat,
}: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const report = useRef(onError);
  report.current = onError;
  const cues = track?.cues,
    assets = track?.media;
  useLayoutEffect(() => {
    const canvas = ref.current!,
      g = canvas.getContext("2d")!;
    const sources = new Map<string, Source>();
    let stopped = false,
      last = "",
      busy = false,
      prior = -1,
      priorW = 0,
      priorH = 0;
    const draw = async (time: number) => {
      const single = !!media;
      const layers = single
        ? [{ cue: null, local: time, alpha: 1 }]
        : timeline(cues!, time, !!repeat);
      const active: string[] = layers.map((v) => v.cue?.id ?? "one");
      for (const [id, src] of sources)
        if (!active.includes(id)) {
          src.dispose();
          sources.delete(id);
        }
      const images = await Promise.all(
        layers.map(async ({ cue, local, alpha }, i) => {
          const id = active[i],
            asset = cue ? assets?.[cue.id] : media;
          if (!asset || asset.error)
            throw Error(asset?.error || "背景素材缺失");
          let src = sources.get(id);
          if (!src) {
            src = await source(asset, cue?.kind === "video");
            if (stopped) {
              src.dispose();
              throw Error("已关闭");
            }
            sources.set(id, src);
          }
          return { cue, alpha, ...(await src.at(local)) };
        }),
      );
      if (stopped) return;
      const w = single ? images[0].image.width : canvas.clientWidth,
        h = single ? images[0].image.height : canvas.clientHeight;
      const key = images
        .map((a) => [a.cue?.id, a.index, a.alpha].join("/"))
        .join("|");
      if (
        !w ||
        !h ||
        (key === last && canvas.width === w && canvas.height === h)
      )
        return;
      last = key;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      g.clearRect(0, 0, w, h);
      g.globalCompositeOperation =
        images.length > 1 ? "lighter" : "source-over";
      for (const { image, alpha, cue } of images) {
        if (!cue) {
          g.drawImage(image, 0, 0);
          continue;
        }
        const scale =
          ((cue.fit === "cover" ? Math.max : Math.min)(
            w / image.width,
            h / image.height,
          ) *
            cue.zoom) /
          100;
        const iw = image.width * scale,
          ih = image.height * scale;
        g.globalAlpha = (alpha * cue.opacity) / 100;
        g.drawImage(
          image,
          ((w - iw) * cue.x) / 100,
          ((h - ih) * cue.y) / 100,
          iw,
          ih,
        );
      }
      g.globalAlpha = 1;
    };
    const off = controlled()
      ? timeLayer(draw)
      : liveFrames(canvas, () => {
          if (busy || stopped) return;
          const time = deck.now();
          if (
            prior === time &&
            priorW === canvas.clientWidth &&
            priorH === canvas.clientHeight
          )
            return;
          prior = time;
          priorW = canvas.clientWidth;
          priorH = canvas.clientHeight;
          busy = true;
          draw(time)
            .catch((e) => {
              if (!stopped) {
                report.current("动态素材载入失败 · " + e.message);
                stopped = true;
              }
            })
            .finally(() => {
              busy = false;
            });
        });
    return () => {
      off();
      stopped = true;
      for (const src of sources.values()) src.dispose();
      sources.clear();
    };
  }, [deck, media, cues, assets, repeat]);
  return (
    <canvas
      className="timed"
      ref={ref}
      style={{ objectFit: media ? fit : "fill" }}
    />
  );
}
