import { useLayoutEffect, useRef, useState } from "react";
import { Stage } from "../Stage";
import { Transport } from "../transport";
import type { Track, Settings } from "../library";
const quiet = () => {};
export function Preview({
  t,
  s,
  width,
  height,
  sec,
  duration,
  end,
  play,
}: {
  t: Track;
  s: Settings;
  width: number;
  height: number;
  sec: number;
  duration: number;
  end: number;
  play: boolean;
}) {
  const [deck] = useState(() => new Transport());
  const root = useRef<HTMLDivElement>(null);
  const [scale, set] = useState(1);
  const cursor = useRef(sec);
  deck.duration = duration;
  if (
    (!play && sec !== cursor.current) ||
    Math.abs(sec - cursor.current) > 0.4 ||
    sec < cursor.current
  )
    deck.seekId++;
  cursor.current = sec;
  deck.now = () => Math.min(cursor.current, end);
  deck.phase = sec > end ? "ended" : play ? "playing" : "paused";
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([item]) =>
      set(
        Math.min(
          item.contentRect.width / width,
          item.contentRect.height / height,
        ),
      ),
    );
    ro.observe(root.current!.parentElement!);
    return () => ro.disconnect();
  }, [width, height]);
  useLayoutEffect(() => {
    const v = root.current?.querySelector("video");
    if (!v) return;
    function sync() {
      if (!v || !v.duration) return;
      if (Math.abs(v.currentTime - (sec % v.duration)) > 0.14)
        v.currentTime = sec % v.duration;
      if (play) void v.play().catch(() => {});
      else v.pause();
    }
    sync();
    v.addEventListener("loadedmetadata", sync);
    return () => v.removeEventListener("loadedmetadata", sync);
  }, [sec, t, play]);
  return (
    <div
      ref={root}
      style={{
        position: "absolute",
        width,
        height,
        transform: "scale(" + scale + ")",
        pointerEvents: "none",
      }}
    >
      <Stage
        track={t}
        s={s}
        locked
        black={false}
        onStudio={quiet}
        onError={quiet}
        deck={deck}
      />
    </div>
  );
}
