import { useEffect, useRef, useState } from "react";
import { type Settings, type Track, preset } from "./library";

type RGB = number[];
// The bundled palettes use the album's sky, fabric, shadow and highlight colours.
const gold = [
  [35, 30, 55],
  [175, 74, 52],
  [247, 166, 88],
  [111, 34, 61],
  [41, 59, 107],
  [24, 16, 39],
];
const rain = [
  [21, 44, 65],
  [36, 101, 142],
  [147, 177, 189],
  [79, 92, 119],
  [41, 64, 95],
  [16, 28, 48],
];
function extract(img: HTMLImageElement) {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d")!;
  g.drawImage(img, 0, 0, 32, 32);
  const d = g.getImageData(0, 0, 32, 32).data;
  const colors: RGB[] = [];
  for (let i = 0; i < d.length; i += 4)
    if (d[i + 3] > 80) colors.push([d[i], d[i + 1], d[i + 2]]);
  if (!colors.length) return rain;
  const light = (a: RGB) => a[0] * 0.3 + a[1] * 0.55 + a[2] * 0.15;
  colors.sort((a, b) => light(a) - light(b));
  return [0.08, 0.69, 0.89, 0.45, 0.29, 0.14].map((p, i) => {
    const col = colors[Math.floor((colors.length - 1) * p)];
    return col.map((v) =>
      Math.max(
        10,
        Math.min(
          245,
          (v * 1.32 - light(col) * 0.32) * [0.76, 0.96, 1, 0.89, 0.8, 0.71][i] +
            9,
        ),
      ),
    );
  });
}
// A small texture is enough for the large, defocused moving pools of colour.
function Flow({ palette, speed }: { palette: RGB[]; speed: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const rate = useRef(speed);
  rate.current = speed;
  useEffect(() => {
    const c = ref.current!,
      g = c.getContext("2d", { alpha: false });
    if (!g) return;
    const w = c.width,
      h = c.height,
      frame = g.createImageData(w, h);
    let last = 0,
      t = 0,
      raf = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (last && now - last < 50) return;
      if (last && rate.current === 0) {
        last = now;
        return;
      }
      t += (Math.min(now - last, 100) * 0.00022 * rate.current) / 100;
      last = now;
      const points = [
        [0.02 + 0.1 * Math.cos(t), 0.07 + 0.12 * Math.sin(t), 7],
        [0.27 + 0.16 * Math.sin(t * 0.84), 0.4 + 0.19 * Math.cos(t * 0.82), 6],
        [0.38 + 0.13 * Math.cos(t * 0.76), 0.1 + 0.09 * Math.sin(t), 10],
        [0.27 + 0.23 * Math.cos(t * 0.94), 0.91 + 0.09 * Math.sin(t), 6],
        [0.89 + 0.13 * Math.sin(t), 0.28 + 0.18 * Math.sin(t * 0.8), 5],
        [0.88 + 0.14 * Math.cos(t), 0.91 + 0.07 * Math.cos(t), 5],
      ];
      for (let j = 0; j < h; j++) {
        const y = j / h,
          shift = 0.09 * Math.sin(y * 6 + t);
        for (let i = 0; i < w; i++) {
          const x = i / w,
            xx = x + shift + 0.055 * Math.sin(7 * y + 4 * x - t),
            yy =
              y +
              0.095 * Math.sin(5 * x + t) +
              0.06 * Math.cos(x * 8 + y * 4 + t);
          let r = 0,
            b = 0,
            a = 0,
            s = 0;
          for (let k = 0; k < 6; k++) {
            const p = points[k],
              q = palette[k],
              f = 1 + p[2] * ((xx - p[0]) ** 2 + (yy - p[1]) ** 2);
            const z = 1 / (f * f * f);
            s += z;
            r += q[0] * z;
            a += q[1] * z;
            b += q[2] * z;
          }
          const idx = 4 * (j * w + i);
          frame.data[idx] = r / s;
          frame.data[idx + 1] = a / s;
          frame.data[idx + 2] = b / s;
          frame.data[idx + 3] = 255;
        }
      }
      g.putImageData(frame, 0, 0);
    };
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
      set(built?.id === "midnight" ? rain : gold);
      return;
    }
    const img = new Image();
    img.onload = () => {
      try {
        set(extract(img));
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
