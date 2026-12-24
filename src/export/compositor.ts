import { clamp, clock, type Settings, type Track } from "../library";
import { backdropPalette, paintFlow } from "../flow";
import { stageLayout } from "../layout";
import { ease, makeLyrics } from "./lyrics";

async function image(url?: string) {
  if (!url) return;
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    throw Error("图片读取失败，请重新选择素材");
  }
  return img;
}
export function makeCanvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}
function rounded(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}
export async function compositor(
  c: HTMLCanvasElement,
  t: Track,
  s: Settings,
  duration: number,
) {
  const [cover, picture] = await Promise.all([
    image(t.media.cover?.url),
    image(s.backdrop === "image" ? t.media.image?.url : undefined),
  ]);
  const palette = backdropPalette(t, cover);
  const texture = makeCanvas(108, 68),
    pen = texture.getContext("2d", { alpha: false })!,
    pixels = pen.createImageData(108, 68);
  const { width: w, height: h } = c,
    g = c.getContext("2d", { alpha: false })!;
  const layout = stageLayout(w, h, s);
  const { family, portrait, size, left, lyricW, x, y, area, bar, creditSize } =
    layout;
  const lyrics = makeLyrics(g, t.media.lyrics?.lines ?? [], layout, s);
  const short = Math.min(w, h);
  const paintImage = (
    source: HTMLImageElement | HTMLCanvasElement | OffscreenCanvas,
    x: number,
    y: number,
    w: number,
    h: number,
    fit: string,
  ) => {
    const scale = (fit === "cover" ? Math.max : Math.min)(
      w / source.width,
      h / source.height,
    );
    const sw = source.width * scale,
      sh = source.height * scale;
    g.drawImage(source, x + (w - sw) / 2, y + (h - sh) / 2, sw, sh);
  };
  const paintBar = (
    whereX: number,
    whereY: number,
    width: number,
    sec: number,
    inside: boolean,
  ) => {
    const ht = Math.max(2, (width * s.barHeight) / 500);
    g.save();
    g.globalAlpha *= s.barOpacity / 100;
    rounded(g, whereX, whereY, width, ht, ht / 2);
    g.clip();
    g.fillStyle = "#ffffff44";
    g.fillRect(whereX, whereY, width, ht);
    g.fillStyle = s.barColor;
    g.fillRect(whereX, whereY, width * clamp(sec / duration, 0, 1), ht);
    g.restore();
    if (s.times) {
      const sz = inside ? width * 0.0335 : Math.min(width * 0.032, h * 0.018);
      g.font = "600 " + sz + "px Arial,sans-serif";
      g.fillStyle = "#ffffff9c";
      g.textBaseline = "top";
      g.textAlign = "left";
      g.fillText(clock(sec), whereX, whereY + ht + sz * 0.62);
      g.textAlign = "right";
      g.fillText(
        "−" + clock(duration - sec),
        whereX + width,
        whereY + ht + sz * 0.62,
      );
    }
  };
  // Cache the static album art, shadow and metadata. Repaint only the timeline.
  const overlay = makeCanvas(Math.ceil(size * 1.48), Math.ceil(size * 1.55)),
    a = overlay.getContext("2d")!;
  const ox = size * 0.24,
    oy = size * 0.13;
  if (s.showCover) {
    a.save();
    rounded(a, ox, oy, size, size, size * 0.045);
    a.shadowOffsetY = size * 0.04;
    a.shadowBlur = size * 0.1;
    a.shadowColor = "#0c040e61";
    a.fillStyle = "#ffffff29";
    a.fill();
    a.restore();
    a.save();
    rounded(a, ox, oy, size, size, size * 0.045);
    a.clip();
    if (cover) {
      const sc = Math.max(size / cover.width, size / cover.height);
      const aw = cover.width * sc,
        ah = cover.height * sc;
      a.drawImage(cover, ox + (size - aw) / 2, oy + (size - ah) / 2, aw, ah);
    } else {
      a.textAlign = "center";
      a.fillStyle = "white";
      a.font = size * 0.34 + "px sans-serif";
      a.fillText("♫", ox + size / 2, oy + size * 0.61);
    }
    a.restore();
    const label = (
      txt: string,
      sz: number,
      weight: number,
      top: number,
      color: string,
    ) => {
      a.font = weight + " " + sz * size + "px " + family;
      a.fillStyle = color;
      a.textBaseline = "middle";
      let short = txt;
      while (short.length > 1 && a.measureText(short + "…").width > size)
        short = short.slice(0, -1);
      a.fillText(
        a.measureText(txt).width <= size ? txt : short + "…",
        ox,
        oy + size * top,
      );
    };
    label(t.title, 0.07, 700, portrait ? 1.09 : 1.109, "#fff");
    label(t.artist, 0.048, 500, portrait ? 1.178 : 1.196, "#ffffffbd");
  }
  const credit = (s.credits.trim() || "演唱\n" + (t.artist || t.title)).split(
    "\n",
  );
  const maxWidth = s.creditFull ? w * 0.86 : lyricW;
  const creditH = s.creditFull ? h : area * (bar ? 0.9 : 1);
  const measures = credit.map((line, i) => {
    const px = (credit.length === 1 || i === 1 ? 1 : 0.52) * creditSize;
    const font = (px === creditSize ? "700 " : "500 ") + px + "px " + family;
    g.font = font;
    return { line, px, font, width: g.measureText(line).width };
  });
  const blockHeight =
    measures.reduce((sum, r) => sum + 1.35 * r.px, 0) +
    (credit.length - 1) * creditSize * 0.35;
  const ratio = Math.min(
    1,
    ...measures.map((r) => maxWidth / Math.max(r.width, 1)),
    (creditH * 0.85) / blockHeight,
  );
  return (
    time: number,
    end: number,
    video?: HTMLCanvasElement | OffscreenCanvas,
  ) => {
    const after = time - end;
    const sec = Math.min(time, end);
    g.fillStyle = "#161521";
    g.fillRect(0, 0, w, h);
    g.save();
    const blur = (s.soften * short) / 1200;
    if (blur || s.light !== 100)
      g.filter = "brightness(" + s.light + "%) blur(" + blur + "px)";
    if (s.backdrop === "solid") {
      g.fillStyle = s.solid;
      g.fillRect(0, 0, w, h);
    } else if (video || picture) {
      const extra = blur * 2;
      paintImage(
        (video || picture)!,
        -extra,
        -extra,
        w + extra * 2,
        h + extra * 2,
        s.fit,
      );
    } else {
      paintFlow(pen, pixels, palette, (time * 0.22 * s.flow) / 100);
      g.imageSmoothingQuality = "high";
      g.drawImage(texture, -w * 0.04, -h * 0.04, w * 1.08, h * 1.08);
    }
    g.restore();
    g.fillStyle = "rgba(0,0,0," + s.shade / 100 + ")";
    g.fillRect(0, 0, w, h);
    g.save();
    if (s.creditFull && after > 0) g.globalAlpha = 1 - ease(after / 0.65);
    if (s.showCover) {
      const albumLeft = portrait ? (w - size) / 2 : left;
      const hasBar = s.bar === "cover";
      const top = portrait
        ? h * 0.043
        : (h -
            size *
              (1.23 +
                (hasBar
                  ? 0.074 + s.barHeight / 500 + (s.times ? 0.055 : 0)
                  : 0))) /
          2;
      g.drawImage(overlay, albumLeft - ox, top - oy);
      if (hasBar)
        paintBar(
          albumLeft,
          top + size * (portrait ? 1.254 : 1.294),
          size,
          sec,
          true,
        );
    }
    if (bar)
      paintBar(
        x,
        h -
          area * 0.046 -
          (lyricW * s.barHeight) / 500 -
          (s.times ? Math.min(0.054 * lyricW, 0.032 * h) : 0),
        lyricW,
        sec,
        false,
      );
    g.restore();
    if (after < 0.5) {
      g.save();
      g.globalAlpha = 1 - ease(after / 0.5);
      lyrics(sec, g.globalAlpha);
      g.restore();
    }
    if (after >= 0.46) {
      g.save();
      g.translate(
        s.creditFull ? w / 2 : x + lyricW / 2,
        (s.creditFull ? 0 : y) + creditH / 2,
      );
      g.scale(ratio, ratio);
      g.globalAlpha = ease(
        (after - 0.46) / Math.max(0.001, s.creditFade / 1000),
      );
      g.textAlign = "center";
      g.textBaseline = "middle";
      let cy = -blockHeight / 2;
      for (const row of measures) {
        g.font = row.font;
        g.fillStyle = row.px === creditSize ? "#fff" : "#fffc";
        g.fillText(row.line, 0, cy + row.px * 0.675);
        cy += 1.35 * row.px + creditSize * 0.35;
      }
      g.restore();
    }
  };
}
