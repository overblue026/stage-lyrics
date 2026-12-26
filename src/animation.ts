import { parseGIF, decompressFrame } from "gifuct-js";
import parseAPNG from "apng-js";

type Patch = {
  width: number;
  height: number;
  left: number;
  top: number;
  delay: number;
  dispose: number;
  replace: boolean;
  decode: () => Blob | Uint8ClampedArray;
};
const canvas = () => document.createElement("canvas");
function size(w: number, h: number) {
  if (!w || !h || w * h > 67108864) throw Error("动图尺寸无效或过大");
}
// Each WebP animation subframe contains ordinary WebP chunks (ALPH/VP8/VP8L).
// Decode one patch at a time, including on WebKit without ImageDecoder.
function webp(data: ArrayBuffer) {
  const b = new Uint8Array(data),
    v = new DataView(data);
  const u24 = (i: number) => v.getUint16(i, true) + (b[i + 2] << 16);
  const frames: Patch[] = [];
  const width = u24(24) + 1,
    height = u24(27) + 1;
  for (let i = 12; i + 8 <= b.length;) {
    const n = v.getUint32(i + 4, true),
      p = i + 8;
    if (p + n > b.length) throw Error("WebP 帧不完整");
    if (v.getUint32(i) === 0x414e4d46 && n >= 16) {
      const w = u24(p + 6) + 1,
        h = u24(p + 9) + 1;
      frames.push({
        width: w,
        height: h,
        left: 2 * u24(p),
        top: 2 * u24(p + 3),
        delay: u24(p + 12),
        dispose: b[p + 15] & 1,
        replace: !!(b[p + 15] & 2),
        decode: () => {
          const header = b.slice(0, 30);
          const d = new DataView(header.buffer);
          d.setUint32(4, n + 6, true);
          header[20] &= 16;
          d.setUint32(24, w - 1, true);
          d.setUint16(27, h - 1, true);
          header[29] = (h - 1) >> 16;
          return new Blob([header, b.subarray(p + 16, p + n)], {
            type: "image/webp",
          });
        },
      });
    }
    i = p + n + (n & 1);
  }
  return { width, height, frames };
}
function parse(data: ArrayBuffer): {
  width: number;
  height: number;
  frames: Patch[];
} {
  switch (new Uint8Array(data)[0]) {
    case 71: {
      const gif = parseGIF(data);
      const frames = gif.frames
        .filter((f) => "image" in f)
        .map((f) => ({
          ...f.image.descriptor,
          delay: (f.gce?.delay || 0) * 10,
          dispose:
            f.gce?.extras.disposal === 3
              ? 2
              : f.gce?.extras.disposal === 2
                ? 1
                : 0,
          replace: false,
          decode: () => decompressFrame(f, gif.gct, true).patch,
        }));
      return { width: gif.lsd.width, height: gif.lsd.height, frames };
    }
    case 82:
      return webp(data);
    default: {
      const png = parseAPNG(data);
      if (png instanceof Error) throw png;
      return {
        width: png.width,
        height: png.height,
        frames: png.frames.map((f) => ({
          ...f,
          dispose: f.disposeOp,
          replace: !f.blendOp,
          decode: () => f.imageData!,
        })),
      };
    }
  }
}
// Keep only the composition, a patch canvas, and (for restore-previous) one
// saved rectangle. A backward seek replays from the last independent frame.
export async function animation(file: File) {
  const { width, height, frames } = parse(await file.arrayBuffer());
  size(width, height);
  if (!frames.length) throw Error("没有可读的动图帧");
  const c = canvas(),
    patch = canvas(),
    saved = canvas();
  c.width = width;
  c.height = height;
  const g = c.getContext("2d")!;
  let duration = 0,
    index = -1,
    base = 0;
  const times = frames.map((f, i) => {
    size(f.width, f.height);
    if (
      f.width === width &&
      f.height === height &&
      !f.left &&
      !f.top &&
      f.replace &&
      f.dispose !== 2
    )
      base = i;
    duration += f.delay <= 10 ? 100 : f.delay;
    return { end: duration, base };
  });
  const at = async (time: number) => {
    const ms = Math.max(0, Math.round(time * 1e6) / 1000) % duration;
    let lo = 0,
      hi = times.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (ms < times[m].end) hi = m;
      else lo = m + 1;
    }
    if (index > lo || index < times[lo].base - 1) {
      g.clearRect(0, 0, width, height);
      index = times[lo].base - 1;
    }
    while (index < lo) {
      const prev = frames[index];
      if (prev?.dispose === 1 || prev?.dispose === 2) {
        g.clearRect(prev.left, prev.top, prev.width, prev.height);
        if (prev.dispose === 2) g.drawImage(saved, prev.left, prev.top);
      }
      const f = frames[index + 1],
        { width: w, height: h, left: x, top: y } = f;
      if (f.dispose === 2) {
        saved.width = w;
        saved.height = h;
        saved.getContext("2d")!.drawImage(c, x, y, w, h, 0, 0, w, h);
      }
      if (f.replace) g.clearRect(x, y, w, h);
      const data = f.decode();
      if (data instanceof Blob) {
        const bitmap = await createImageBitmap(data);
        try {
          g.drawImage(bitmap, x, y);
        } finally {
          bitmap.close();
        }
      } else {
        if (patch.width !== w || patch.height !== h) {
          patch.width = w;
          patch.height = h;
        }
        patch
          .getContext("2d")!
          .putImageData(
            new ImageData(data as Uint8ClampedArray<ArrayBuffer>, w, h),
            0,
            0,
          );
        g.drawImage(patch, x, y);
      }
      index++;
    }
    return { image: c, index };
  };
  return {
    at,
    dispose: () => {
      c.width = patch.width = saved.width = 0;
    },
  };
}
