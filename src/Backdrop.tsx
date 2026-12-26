import { TimedMedia } from "./TimedMedia";
import type { Transport } from "./transport";
import { cacheFlow } from "./flowCache";
import { controlled, liveFrames } from "./frames";
import { useEffect, useRef, useState } from "react";
import { type Settings, type Track, preset } from "./library";

import { backdropPalette, paintFlow, rain, type RGB } from "./flow";
// A small texture is enough for the large, defocused moving pools of colour.
function Flow({ palette, speed }: { palette: RGB[]; speed: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const rate = useRef(speed);
  rate.current = speed;
  useEffect(() => {
    const c = ref.current!,
      g = c.getContext("2d", { alpha: false });
    if (!g) return;
    const frame = g.createImageData(c.width, c.height);
    let last = 0,
      t = 0;
    const draw = (now: number) => {
      if (
        c.ownerDocument.documentElement.classList.contains("encoding") ||
        (last && now - last < 50)
      )
        return;
      if (last && rate.current === 0) {
        last = now;
        return;
      }
      t += (Math.min(now - last, 100) * 0.00022 * rate.current) / 100;
      last = now;
      paintFlow(g, frame, palette, t);
    };
    if (controlled()) {
      return cacheFlow(g, frame, palette, rate.current);
    }
    draw(performance.now());
    return liveFrames(c, draw);
  }, [palette]);
  return <canvas className="flow" ref={ref} width={108} height={68} />;
}
export function Backdrop({
  track: t,
  deck,
  s,
  onError,
}: {
  track: Track;
  deck: Transport;
  s: Settings;
  onError: (message: string) => void;
}) {
  const [palette, set] = useState(() => backdropPalette(t));
  const art = t.media.cover?.url;
  const built = preset(t);
  const src =
    s.backdrop === "video"
      ? t.media.video?.url
      : s.backdrop === "image"
        ? t.media.image?.url
        : undefined;
  const [bad, failed] = useState("");
  const sequence = s.backdrop === "sequence" && !!t.cues?.length;
  const flow = !sequence && s.backdrop !== "solid" && (!src || src === bad);
  useEffect(() => {
    if (!flow || controlled()) return;
    if (!art || art === built?.art) {
      set(backdropPalette(t));
      return;
    }
    const img = new Image();
    img.onload = () => {
      try {
        set(backdropPalette(t, img));
      } catch {
        set(rain);
      }
    };
    img.src = art;
    return () => {
      img.onload = null;
    };
  }, [art, built, flow]);
  return (
    <div className="backdrop">
      <div
        className="texture"
        style={{
          background: s.backdrop === "solid" ? s.solid : "#171521",
          filter:
            "brightness(" + s.light + "%) blur(" + s.soften / 12 + "cqmin)",
          transform: s.soften
            ? "scale(" + (1 + s.soften / 200) + ")"
            : undefined,
        }}
      >
        {flow ? (
          <Flow palette={palette} speed={s.flow} />
        ) : sequence ? (
          <TimedMedia
            track={t}
            deck={deck}
            onError={onError}
            repeat={s.repeatCues}
          />
        ) : s.backdrop === "video" ? (
          controlled() ? (
            <canvas
              id="movie-frame"
              style={{
                width: "100%",
                height: "100%",
                objectFit: s.fit === "contain" ? "contain" : "cover",
              }}
            />
          ) : (
            <video
              key={src}
              src={src}
              playsInline
              autoPlay
              muted
              loop
              controls={false}
              disablePictureInPicture
              style={{ objectFit: s.fit === "contain" ? "contain" : "cover" }}
              onError={() => {
                failed(src!);
                onError("背景视频无法播放，已使用流体背景");
              }}
            />
          )
        ) : s.backdrop === "image" && t.media.image?.animated ? (
          <TimedMedia
            media={t.media.image}
            fit={s.fit === "contain" ? "contain" : "cover"}
            deck={deck}
            onError={onError}
          />
        ) : s.backdrop === "image" ? (
          <img
            src={src}
            style={{ objectFit: s.fit === "contain" ? "contain" : "cover" }}
          />
        ) : null}
      </div>
      {flow && <div className="grain" />}
      <div
        className="shade"
        style={{ background: "rgba(0,0,0," + s.shade / 100 + ")" }}
      />
    </div>
  );
}
