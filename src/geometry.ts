import { stageLayout } from "./layout";
import { clamp, type Settings } from "./library";

export type Point = [number, number];
export type Quad = [Point, Point, Point, Point];
export type Block = "album" | "verse";
export type Scene = {
  effects?: Partial<Record<Block, Effects>>;
  album: Quad;
  verse: Quad;
  safe: [number, number, number, number];
};
export const keyFor = (ratio: number) => String(Math.round(ratio * 100));
export function layouts(value: string): Record<string, Scene> {
  try {
    const data = JSON.parse(value);
    return Object.fromEntries(
      Object.entries(data).filter(([key, v]: any) => {
        const test = (p: any) =>
          Array.isArray(p) &&
          p.length === 2 &&
          p.every((n: number) => Number.isFinite(n) && n >= 0 && n <= 1);
        return (
          /^\d+$/.test(key) &&
          Array.isArray(v.safe) &&
          v.safe.length === 4 &&
          v.safe.every(
            (n: number) => Number.isFinite(n) && n >= 0 && n <= 0.35,
          ) &&
          [v.album, v.verse].every(
            (q) =>
              Array.isArray(q) &&
              q.length === 4 &&
              q.every(test) &&
              convex(q as Quad),
          )
        );
      }),
    ) as Record<string, Scene>;
  } catch {
    return {};
  }
}
export function convex(q: Quad) {
  return q.every(([x, y], i) => {
    const [a, b] = q[(i + 1) % 4],
      [c, d] = q[(i + 2) % 4];
    return (a - x) * (d - b) - (b - y) * (c - a) > 0.0004;
  });
}
export function bounds(q: Quad) {
  const xs = q.map((p) => p[0]),
    ys = q.map((p) => p[1]);
  const x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(...xs) - x,
    h = Math.max(...ys) - y;
  return { x, y, w, h, cx: x + w / 2, cy: y + h / 2 };
}
export const mapQ = (q: Quad, f: (p: Point, i: number) => Point) =>
  q.map(f) as Quad;
export function fit(q: Quad, [l, t, r, b]: Scene["safe"]) {
  const { cx, cy, w, h } = bounds(q);
  const k = Math.min(1, (1 - l - r) / w, (1 - t - b) / h);
  const nx = clamp(cx, l + (w * k) / 2, 1 - r - (w * k) / 2),
    ny = clamp(cy, t + (h * k) / 2, 1 - b - (h * k) / 2);
  return mapQ(q, ([x, y]) => [nx + (x - cx) * k, ny + (y - cy) * k]);
}
export const square = (x: number, y: number, w: number, h: number): Quad => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];
export const albumAspect = (portrait: boolean, s: Settings) =>
  1.2306 -
  (portrait ? 0.018 : 0) +
  (s.bar === "cover"
    ? (portrait ? 0.04 : 0.064) + s.barHeight / 500 + (s.times ? 0.062 : 0)
    : 0);
export function initialScene(s: Settings, ratio: number): Scene {
  const w = ratio * 1000,
    h = 1000,
    g = stageLayout(w, h, s);
  const size = g.size,
    ah = albumAspect(g.portrait, s) * size;
  const safe: Scene["safe"] = [0.05, 0.035, 0.05, 0.035];
  return {
    safe,
    album: fit(
      square(
        g.portrait ? (w - size) / w / 2 : g.left / w,
        g.portrait ? 0.043 : (h - ah) / h / 2,
        size / w,
        ah / h,
      ),
      safe,
    ),
    verse: fit(
      square(
        g.x / w,
        g.verseTop / h,
        g.lyricW / w,
        (g.bar ? h - g.verseTop - g.area * 0.035 : g.lh) / h,
      ),
      safe,
    ),
  };
}
// Exact homography: four source corners to four projected normalized points.
export function warp(q: Quad, w: number, h: number, sw: number, sh: number) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = mapQ(q, ([x, y]) => [
    x * w,
    y * h,
  ]);
  const a = x1 - x2,
    b = x3 - x2,
    c = x0 - x1 + x2 - x3,
    d = y1 - y2,
    e = y3 - y2,
    f = y0 - y1 + y2 - y3;
  const det = a * e - b * d;
  if (Math.abs(det) < 1e-7 || !sw || !sh) return {};
  const u = (c * e - b * f) / det,
    v = (a * f - c * d) / det;
  // Express the same homography at its projected center. WebKit software
  // snapshots can drop the perspective row. Keeping the stage translation
  // outside the matrix prevents the blocks from stretching across each other.
  const k = 1 + (u + v) / 2;
  const cx = (x1 * (1 + u) + x3 * (1 + v)) / (2 * k);
  const cy = (y1 * (1 + u) + y3 * (1 + v)) / (2 * k);
  return {
    left: cx - sw / 2,
    top: cy - sh / 2,
    transformOrigin: sw / 2 + "px " + sh / 2 + "px",
    transform:
      "matrix3d(" +
      [
        (x1 - x0 + u * (x1 - cx)) / (sw * k),
        (y1 - y0 + u * (y1 - cy)) / (sw * k),
        0,
        u / (sw * k),
        (x3 - x0 + v * (x3 - cx)) / (sh * k),
        (y3 - y0 + v * (y3 - cy)) / (sh * k),
        0,
        v / (sh * k),
        0,
        0,
        1,
        0,
        0,
        0,
        0,
        1,
      ].join(",") +
      ")",
  };
}

export const neutral = {
  opacity: 100,
  brightness: 100,
  shadow: 0,
  radius: 16,
  depth: 6,
  highlight: 0,
  tint: "#ffffff",
};
export type Effects = typeof neutral;
export function effects(scene: Scene | undefined, name: Block): Effects {
  const v = scene?.effects?.[name];
  if (!v) return neutral;
  const normalized = { ...neutral };
  for (const field of [
    "opacity",
    "brightness",
    "shadow",
    "radius",
    "depth",
    "highlight",
  ] as const)
    if (Number.isFinite(v[field]))
      normalized[field] = clamp(
        v[field],
        0,
        field === "brightness" ? 200 : 100,
      );
  if (/^#[a-f0-9]{6}$/i.test(v.tint)) normalized.tint = v.tint;
  return normalized;
}
export function appearance(scene: Scene | undefined, name: Block) {
  const { brightness, shadow, radius, depth, highlight, tint, opacity } =
    effects(scene, name);
  const filters = [];
  if (brightness !== 100) filters.push("brightness(" + brightness + "%)");
  if (shadow)
    filters.push(
      "drop-shadow(0 " +
        depth / 10 +
        "cqmin " +
        radius / 10 +
        "cqmin rgb(0 0 0 / " +
        shadow +
        "%))",
    );
  if (highlight)
    filters.push(
      "drop-shadow(0 0 " +
        Math.max(0.15, radius / 12) +
        "cqmin " +
        tint +
        Math.round((255 * highlight) / 100)
          .toString(16)
          .padStart(2, "0") +
        ")",
    );
  return { opacity: opacity / 100, filter: filters.join(" ") || "none" };
}
