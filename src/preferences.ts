import { mobile } from "./native";
export function preference<T>(k: string, init: T): T {
  try {
    return JSON.parse(localStorage.getItem("stage21." + k) ?? "null") ?? init;
  } catch {
    return init;
  }
}
export function remember(k: string, v: unknown) {
  try {
    localStorage.setItem("stage21." + k, JSON.stringify(v));
  } catch {}
}
export const scales = [100, 115, 125, 150, 175, 200];
export const defaultScale = screen.width >= 2500 ? 175 : 150;
export function setScale(size: number) {
  if (mobile || !scales.includes(size)) return;
  document.documentElement.classList.add("desktop");
  document.documentElement.style.setProperty("--ui", String(size / 100));
  document.documentElement.dataset.scale = String(size);
  remember("scale", size);
  window.dispatchEvent(new Event("scale-change"));
}
export function initScale() {
  if (mobile) return;
  const previous = preference("scale", defaultScale);
  // 2.1 persisted the old default during startup, even without user input.
  const legacyDefault = screen.width >= 2500 ? 150 : 125;
  const migrate = !preference("scale211", false) && previous === legacyDefault;
  setScale(migrate || !scales.includes(previous) ? defaultScale : previous);
  remember("scale211", true);
  document.addEventListener("keydown", (e) => {
    if (
      !e.ctrlKey ||
      e.altKey ||
      ![
        "Minus",
        "Equal",
        "Digit0",
        "NumpadAdd",
        "NumpadSubtract",
        "Numpad0",
      ].includes(e.code)
    )
      return;
    e.preventDefault();
    const dir = ["Minus", "NumpadSubtract"].includes(e.code) ? -1 : 1;
    const i = scales.indexOf(preference("scale", defaultScale));
    setScale(
      e.code.endsWith("0")
        ? defaultScale
        : scales[Math.min(scales.length - 1, Math.max(0, i + dir))],
    );
  });
}
