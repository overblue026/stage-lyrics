import type { LyricLine } from "@applemusic-like-lyrics/lyric";
import { clamp, type Settings } from "../library";
import type { stageLayout } from "../layout";

type Geometry = ReturnType<typeof stageLayout>;
type Glyph = { text: string; width: number; begin: number; end: number };
type Row = {
  glyphs: Glyph[];
  width: number;
  px: number;
  kind: "main" | "translation" | "harmony";
};
type Group = {
  start: number;
  end: number;
  right: boolean;
  height: number;
  rows: Row[];
  mid: number;
};
export const ease = (x: number) => {
  const v = clamp(x, 0, 1);
  return v * v * (3 - 2 * v);
};

// The export clock is the presentation timestamp. Pre-measure once per output size,
// keeping the source timing even when a word wraps onto the next line.
export function makeLyrics(
  ctx: CanvasRenderingContext2D,
  lines: LyricLine[],
  layout: Geometry,
  s: Settings,
) {
  const { x, lyricW: w, verseTop: y, lh: h, font, family } = layout;
  const groups: Group[] = [];
  const gap = (font * 0.8 * s.spacing) / 100;
  const setFont = (px: number) =>
    (ctx.font = s.weight + " " + px + "px " + family);
  const maxW = w - font * 0.32;
  const wrap = (words: LyricLine["words"], px: number, kind: Row["kind"]) => {
    const rows: Row[] = [];
    let row: Row = { glyphs: [], width: 0, px, kind };
    const flush = () => {
      if (row.glyphs.length) rows.push(row);
      row = { glyphs: [], width: 0, px, kind };
    };
    setFont(px);
    for (const word of words) {
      const chars = Array.from(word.word);
      const pieces =
        word.word.match(/[a-zA-Z0-9'’_-]+|[^a-zA-Z0-9'’_-]/gu) ?? [];
      let i = 0;
      for (const part of pieces) {
        const value = ctx.measureText(part).width;
        if (part === "\n" || (value <= maxW && row.width + value > maxW))
          flush();
        for (const ch of part) {
          const t = i++;
          if (ch === "\n" || (!row.width && !ch.trim())) continue;
          const width = ctx.measureText(ch).width;
          if (row.width + width > maxW) flush();
          // A single timestamp pair (plain LRC) highlights the entire line together.
          const interval =
            words.length === 1
              ? 0
              : Math.max(1, word.endTime - word.startTime) /
                Math.max(1, chars.length);
          row.glyphs.push({
            text: ch,
            width,
            begin: word.startTime + t * interval,
            end: word.startTime + (t + 1) * interval,
          });
          row.width += width;
        }
      }
    }
    flush();
    return rows;
  };
  for (const line of lines) {
    if (!line.words.length || (line.isBG && !s.harmony)) continue;
    if (!line.isBG || !groups.length)
      groups.push({
        start: line.startTime,
        end: line.endTime,
        right: line.isDuet && s.duet,
        rows: [],
        height: 0,
        mid: 0,
      });
    const g = groups.at(-1)!;
    g.end = Math.max(g.end, line.endTime);
    g.rows.push(
      ...wrap(
        line.words,
        font * (line.isBG ? s.harmonySize / 100 : 1),
        line.isBG ? "harmony" : "main",
      ),
    );
    if (s.translation && line.translatedLyric)
      g.rows.push(
        ...wrap(
          [
            {
              word: line.translatedLyric,
              startTime: line.startTime,
              endTime: line.endTime,
            },
          ],
          font * 0.5,
          "translation",
        ),
      );
  }
  groups.sort((a, b) => a.start - b.start);
  let cursor = 0;
  groups.forEach((g, i) => {
    g.height = g.rows.reduce((a, r) => a + r.px * 1.31, 0);
    g.mid = cursor + g.height / 2;
    cursor += g.height + gap;
    if (!Number.isFinite(g.end) || g.end > 86400000 || g.end <= g.start)
      g.end = groups[i + 1]?.start ?? g.start + 4200;
  });
  const align = (right: boolean) => (s.centerText ? 0.5 : right ? 1 : 0);
  return (time: number, alpha = 1) => {
    if (!groups.length) return;
    const t = Math.max(0, time * 1000 + s.offset);
    const idx = Math.max(
      0,
      groups.findLastIndex((g) => g.start <= t + 260),
    );
    const focus = groups[idx],
      prev = groups[Math.max(0, idx - 1)];
    const before = t < groups[0].start - 260;
    const idle =
      before ||
      (t > focus.end + 300 &&
        (groups[idx + 1]?.start ?? Infinity) - focus.end > 4000);
    const intro =
      idle && t < (before ? groups[0].start : (groups[idx + 1]?.start ?? 0));
    const pivot = before
      ? 0
      : intro
        ? Math.min(idx + 1, groups.length - 1)
        : idx;
    const fromIntro = idx === 0 || focus.start - prev.end > 4000;
    const slide = (i: number) => {
      if (intro) {
        const target = groups[pivot].mid - font * 1.7;
        return before
          ? target
          : focus.mid +
              (target - focus.mid) * ease((t - focus.end - 300) / 520);
      }
      const p = clamp(
        ((t - focus.start + 260 - (i - idx) * 22) * s.speed) /
          100 /
          (s.spring ? 690 : 390),
        0,
        1,
      );
      const fraction = s.spring
        ? 1 - Math.exp(-6 * p) * (Math.cos(4 * p) + 0.85 * Math.sin(4 * p))
        : ease(p);
      const origin = fromIntro ? focus.mid - font * 1.7 : prev.mid;
      return origin + (focus.mid - origin) * fraction;
    };
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = s.color;
    if (intro) {
      const cx =
        x + (w - font * 1.44) * align(groups[pivot].right) + font * 0.25;
      for (let j = 0; j < 3; j++) {
        ctx.globalAlpha = alpha * (0.58 + 0.28 * Math.cos(t / 320 - j * 1.7));
        ctx.beginPath();
        ctx.arc(cx + j * font * 0.47, y + h / 2, font * 0.14, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    for (
      let i = Math.max(0, pivot - 24);
      i < Math.min(groups.length, pivot + 25);
      i++
    ) {
      const g = groups[i],
        dy = g.mid - slide(i);
      if (Math.abs(dy) > (h + g.height) * 0.5) continue;
      const opacity =
        ease((t - g.start + 260) / 250) * (1 - ease((t - g.end) / 390));
      const active = opacity > 0.001 && !intro;
      const strength = active ? opacity : 0;
      ctx.save();
      const anchor = align(g.right),
        scale = s.scale ? 0.97 + 0.03 * strength : 1;
      ctx.translate(x + w * anchor, y + h / 2 + dy);
      ctx.scale(scale, scale);
      let rowY = -g.height / 2;
      for (const row of g.rows) {
        const px = row.px,
          cy = rowY + px * 0.655;
        rowY += px * 1.31;
        const fade = clamp((0.5 - Math.abs(dy + cy) / h) / 0.26, 0, 1);
        if (fade <= 0) continue;
        const base =
          alpha *
          fade *
          (row.kind === "translation"
            ? 0.65
            : row.kind === "harmony"
              ? 0.77
              : 1);
        setFont(px);
        let tx = -anchor * row.width + (1 - 2 * anchor) * font * 0.1;
        if (!active || row.kind === "translation") {
          ctx.globalAlpha = base * (active ? 0.94 : s.dim / 100);
          const radius = Math.min(3.8, Math.abs(dy + cy) / font) * font * 0.013;
          if (!active && s.blur && radius > 0.32)
            ctx.filter = "blur(" + radius.toFixed(2) + "px)";
          ctx.fillText(row.glyphs.map((v) => v.text).join(""), tx, cy);
          ctx.filter = "none";
          continue;
        }
        for (const glyph of row.glyphs) {
          const { width, begin, end, text } = glyph;
          const part = clamp((t - begin) / Math.max(1, end - begin), 0, 1);
          const rise = Math.sin(Math.PI * part) * px * 0.065;
          ctx.globalAlpha =
            base * (s.dim / 100 + (0.5 - s.dim / 100) * strength);
          ctx.fillText(text, tx, cy - rise);
          if (part > 0) {
            ctx.save();
            ctx.globalAlpha = base * strength;
            if (part < 1) {
              const feather = Math.max(1, (width * s.fade) / 160);
              const right = tx + (width + feather * 2) * part;
              const ramp = ctx.createLinearGradient(
                right - feather * 2,
                0,
                right,
                0,
              );
              ramp.addColorStop(0, s.color);
              ramp.addColorStop(1, s.color + "00");
              ctx.fillStyle = ramp;
            }
            ctx.fillText(text, tx, cy - rise);
            ctx.restore();
          }
          tx += width;
        }
      }
      ctx.restore();
    }
    ctx.restore();
  };
}
