import { controlled, subscribeFrame } from "./frames";
import { useEffect, useRef, useState } from "react";
import { type Settings, type Track, preset } from "./library";

import { backdropPalette, paintFlow, gold, rain, type RGB } from "./flow";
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
      t = 0,
      raf = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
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
      paintFlow(g, frame, palette, 0);
      return subscribeFrame((ms) =>
        paintFlow(g, frame, palette, (ms * 0.00022 * rate.current) / 100),
      );
    }
    draw(performance.now());
    return () => cancelAnimationFrame(raf);
  }, [palette]);
  return <canvas className="flow" ref={ref} width={108} height={68} />;
}
export function Backdrop({
  track: t,
  s,
  onError,
}: {
  track: Track;
  s: Settings;
  onError: (message: string) => void;
}) {
  const [palette, set] = useState(gold);
  const art = t.media.cover?.url;
  const built = preset(t);
  useEffect(() => {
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
  }, [art, built]);
  const src =
    s.backdrop === "video"
      ? t.media.video?.url
      : s.backdrop === "image"
        ? t.media.image?.url
        : undefined;
  const [bad, failed] = useState("");
  const flow = s.backdrop !== "solid" && (!src || src === bad);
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
