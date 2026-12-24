import type { Settings } from "./library";

// Both the live DOM and the offline compositor measure against the output frame.
export function stageLayout(w: number, h: number, s: Settings) {
  const portrait =
    s.layout === "vertical" || (s.layout === "auto" && w / h < 1.08);
  const cover = s.showCover;
  const total = Math.min(w * (1 - s.margin / 50), h * 1.58);
  const size = portrait
    ? (Math.min(h * 0.29, w * 0.53) * s.coverSize) / 100
    : (Math.min(total * 0.398, h * 0.56) * s.coverSize) / 100;
  const left = (w - total) / 2,
    gap = total * 0.118;
  const rightWidth = total - size - gap;
  const lyricW = cover
    ? portrait
      ? w * (1 - s.margin / 50)
      : rightWidth
    : Math.min(total, (w * s.width) / 100);
  const x =
    portrait && cover
      ? (w - lyricW) / 2
      : cover || s.position === "right"
        ? w - left - lyricW
        : s.position === "left"
          ? left
          : (w - lyricW) / 2;
  const y = portrait && cover ? size * 1.33 + h * 0.055 : 0;
  const bar = s.bar === "lyrics" || (!cover && s.bar === "cover");
  const area = h - y,
    lh = area * (bar ? 0.82 : 0.92);
  const font =
    (Math.min(lyricW / (portrait ? 12 : cover ? 14.7 : 16), area * 0.056) *
      s.size) /
    100;

  const family =
    s.font === "serif"
      ? "Songti SC, SimSun, Noto Serif CJK SC, serif"
      : s.font === "round"
        ? "Yuanti SC, YouYuan, ui-rounded, sans-serif"
        : '-apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
  const verseTop = y + (area - lh) * (bar ? 0.3 : 0.5);
  const creditSize = (Math.min(lyricW * 0.09, h * 0.067) * s.creditSize) / 100;
  return {
    portrait,
    cover,
    size,
    left,
    x,
    y,
    lyricW,
    bar,
    area,
    lh,
    font,
    family,
    verseTop,
    creditSize,
  };
}
