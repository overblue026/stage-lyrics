// Keep negative time until the renderer decides whether to run word animations.
export const lyricTime = (seconds: number, offset: number) =>
  Math.round(seconds * 1000) + offset;
export const limitOffset = (n: number) =>
  Math.min(60000, Math.max(-60000, Math.round(n)));
