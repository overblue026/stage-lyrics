export const shapes = ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"];
export const defaultShape = shapes[0];
export function validRatio(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{1,5}:\d{1,5}$/.test(value))
    return false;
  const [w, h] = value.split(":").map(Number);
  return w > 0 && h > 0 && w / h >= 0.1 && w / h <= 10;
}
export function aspect(value: string) {
  const [a, b] = (validRatio(value) ? value : defaultShape)
    .split(":")
    .map(Number);
  return a / b;
}
// A rational key avoids collisions between LED wall sizes close to 16:9.
export function sceneKey(value: string) {
  const [a, b] = (validRatio(value) ? value : defaultShape)
    .split(":")
    .map(Number);
  const gcd = (x: number, y: number): number => (y ? gcd(y, x % y) : x);
  const k = gcd(a, b);
  return a / k + ":" + b / k;
}
export const legacyKey = (r: number) => String(Math.round(r * 100));
export function inferRatio(book?: string) {
  try {
    const keys = Object.keys(JSON.parse(book || "{}"));
    if (keys.length !== 1) return defaultShape;
    const key = keys[0];
    if (validRatio(key)) return key;
    const preset = shapes.find((v) => legacyKey(aspect(v)) === key);
    return preset || (validRatio(key + ":100") ? key + ":100" : defaultShape);
  } catch {
    return defaultShape;
  }
}
export function pixels(shape: string, short: number): [number, number] {
  const r = aspect(shape);
  return r >= 1
    ? [Math.round((short * r) / 2) * 2, short]
    : [short, Math.round(short / r / 2) * 2];
}
