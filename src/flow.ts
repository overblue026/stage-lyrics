import { preset, type Track } from "./library";
export function backdropPalette(t: Track, img?: HTMLImageElement) {
  const built = preset(t);
  if (!img || t.media.cover?.url === built?.art)
    return built?.id === "midnight" ? rain : gold;
  return extract(img);
}
export function paintFlow(
  g: CanvasRenderingContext2D,
  frame: ImageData,
  palette: RGB[],
  t: number,
) {
  const w = frame.width,
    h = frame.height;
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
          y + 0.095 * Math.sin(5 * x + t) + 0.06 * Math.cos(x * 8 + y * 4 + t);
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
}
export type RGB = number[];
// The bundled palettes use the album's sky, fabric, shadow and highlight colours.
export const gold = [
  [35, 30, 55],
  [175, 74, 52],
  [247, 166, 88],
  [111, 34, 61],
  [41, 59, 107],
  [24, 16, 39],
];
export const rain = [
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
