// Shared with the inline worker. The argument is absolute animation time.
export function pixels(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  palette: number[][],
  t: number,
) {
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
      data[idx] = r / s;
      data[idx + 1] = a / s;
      data[idx + 2] = b / s;
      data[idx + 3] = 255;
    }
  }
}
