import { pixels } from "./texture";
import { preset, type Track } from "./library";
const prepared = new WeakMap<Track, RGB[]>();
export async function preparePalette(t: Track) {
  const cover = t.media.cover;
  if (!cover?.file || !cover.url) return;
  const img = new Image();
  img.src = cover.url;
  try {
    await img.decode();
    prepared.set(t, extract(img));
  } catch {
    prepared.set(t, rain);
  }
}
export function backdropPalette(t: Track, img?: HTMLImageElement) {
  const cached = prepared.get(t);
  if (cached) return cached;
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
  pixels(frame.data, w, h, palette, t);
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
