// Rasterize the same six waveform strokes as the Android launcher icon.
// RGB PNG files work directly in an app bundle with no external image tools.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync, crc32 } from "node:zlib";
const strokes = [
  [26, 48, 60],
  [40, 35, 73],
  [54, 25, 83],
  [68, 44, 64],
  [82, 48, 60],
  [68, 29, 29.5],
];
const u32 = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};
const chunk = (name, data) => {
  const bytes = Buffer.concat([Buffer.from(name), data]);
  return Buffer.concat([u32(data.length), bytes, u32(crc32(bytes))]);
};
function icon(file, size) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  let offset = 0;
  for (let j = 0; j < size; j++) {
    offset++;
    for (let i = 0; i < size; i++) {
      const x = ((i + 0.5) * 108) / size,
        y = ((j + 0.5) * 108) / size;
      const glow = Math.exp(-((x - 18) ** 2 + (y + 20) ** 2) / 6500);
      const color = [20 + 65 * glow, 12 + 36 * glow, 39 + 113 * glow];
      for (const [cx, top, bottom] of strokes) {
        const d = Math.hypot(x - cx, Math.max(top - y, y - bottom, 0));
        const alpha = Math.min(1, Math.max(0, ((4.4 - d) * size) / 108 + 0.5));
        const fill =
          top === 29 ? [255, 199, 163] : [230 - y * 0.49, 221 - y * 0.63, 255];
        for (let k = 0; k < 3; k++)
          color[k] = color[k] * (1 - alpha) + fill[k] * alpha;
      }
      for (const c of color) raw[offset++] = Math.round(c);
    }
  }
  const header = Buffer.concat([
    u32(size),
    u32(size),
    Buffer.from([8, 2, 0, 0, 0]),
  ]);
  const image = Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  writeFileSync(join(process.argv[2], file + ".png"), image);
}
for (const [file, size] of [
  ["Icon60@2x", 120],
  ["Icon60@3x", 180],
  ["Icon76", 76],
  ["Icon76@2x", 152],
  ["Icon83.5@2x", 167],
])
  icon(file, size);
