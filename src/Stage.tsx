import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useMemo,
  type CSSProperties,
} from "react";
import { LyricPlayer } from "@applemusic-like-lyrics/core";
import type { LyricLine } from "@applemusic-like-lyrics/lyric";
import { clamp, clock, type Settings, type Track } from "./library";
import type { Transport } from "./transport";
import { Backdrop } from "./Backdrop";
import { Music2 } from "lucide-react";
import "@applemusic-like-lyrics/core/style.css";
import "./stage.css";

const empty: LyricLine[] = [];
type Props = {
  track: Track;
  s: Settings;
  deck: Transport;
  locked: boolean;
  black: boolean;
  onError: (message: string) => void;
  onStudio: () => void;
};
function Fitted({ children }: { children: string }) {
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const child = el.current!,
      parent = child.parentElement!;
    const fit = () => {
      const css = getComputedStyle(parent);
      const available =
        parent.clientHeight -
        parseFloat(css.paddingTop) -
        parseFloat(css.paddingBottom);
      child.style.transform =
        "scale(" +
        Math.min(1, available / Math.max(child.scrollHeight, 1)) +
        ")";
    };
    const ro = new ResizeObserver(fit);
    ro.observe(child);
    ro.observe(parent);
    fit();
    return () => ro.disconnect();
  }, [children]);
  return (
    <div className="creditText" ref={el}>
      {children.split("\n").map((l, i) => (
        <div key={i}>{l}</div>
      ))}
    </div>
  );
}
function Lyrics({
  lines,
  s,
  deck,
}: {
  lines: LyricLine[];
  s: Settings;
  deck: Transport;
}) {
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<LyricPlayer | null>(null);
  const offset = useRef(s.offset);
  offset.current = s.offset;
  const data = useMemo(
    () =>
      lines
        .filter((l) => s.harmony || !l.isBG)
        .map((l) => ({
          ...l,
          isDuet: s.duet && l.isDuet,
          translatedLyric: s.translation ? l.translatedLyric : "",
        })),
    [lines, s.duet, s.harmony, s.translation],
  );
  useLayoutEffect(() => {
    const root = host.current!;
    const p = new LyricPlayer();
    player.current = p;
    root.appendChild(p.getElement());
    p.setAlignAnchor("center");
    p.setAlignPosition(0.5);
    p.setAlwaysPostpositionBackground(true);
    let last = performance.now(),
      tick = 0,
      seek = -1,
      playing = true,
      lastTime = -1,
      prevOffset = 0;
    const frame = (now: number) => {
      const time = Math.max(0, deck.now() * 1000 + offset.current);
      const jump = seek !== deck.seekId || prevOffset !== offset.current;
      const run = deck.phase === "playing";
      if (run !== playing) {
        if (run) p.resume();
        else p.pause();
        playing = run;
      }
      if (time !== lastTime || jump) p.setCurrentTime(time, jump);
      lastTime = time;
      seek = deck.seekId;
      prevOffset = offset.current;
      p.update(clamp(now - last, 0, 80));
      last = now;
      tick = requestAnimationFrame(frame);
    };
    tick = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(tick);
      p.dispose();
      root.replaceChildren();
      player.current = null;
    };
  }, [deck]);
  useLayoutEffect(() => {
    const p = player.current!;
    p.setLyricLines(data, Math.max(0, deck.now() * 1000 + offset.current));
    p.setCurrentTime(Math.max(0, deck.now() * 1000 + offset.current), true);
  }, [data, deck]);
  useLayoutEffect(() => {
    const p = player.current!,
      v = s.speed / 100;
    p.setEnableBlur(s.blur);
    p.setEnableScale(s.scale);
    p.setEnableSpring(s.spring);
    p.setLinePosYSpringParams({ stiffness: 90 * v * v, damping: 15 * v });
    p.setWordFadeWidth(s.fade / 100);
  }, [s.blur, s.scale, s.spring, s.speed, s.fade]);
  useLayoutEffect(() => {
    player.current?.onResize();
  }, [s.size, s.font, s.spacing, s.harmonySize, s.weight]);
  return <div ref={host} className="lyrics" aria-label="同步歌词" />;
}
export function Progress({
  deck,
  s,
  locked,
  studio = false,
}: {
  deck: Transport;
  s: Settings;
  locked: boolean;
  studio?: boolean;
}) {
  const el = useRef<HTMLDivElement>(null),
    slider = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const node = el.current!,
      input = slider.current!;
    const a = node.querySelector("time"),
      b = node.querySelector("time:last-child");
    let frame = 0,
      value = -1;
    const update = () => {
      const pos = deck.now(),
        length = deck.duration;
      const pct = length ? pos / length : 0;
      if (value !== pct || value === 0) {
        value = pct;
        input.value = String(pct * 10000);
        node.style.setProperty("--played", pct * 100 + "%");
        if (a && b) {
          a.textContent = clock(pos);
          b.textContent = studio ? clock(length) : "−" + clock(length - pos);
        }
        input.setAttribute(
          "aria-valuetext",
          clock(pos) + " / " + clock(length),
        );
      }
      frame = requestAnimationFrame(update);
    };
    update();
    return () => cancelAnimationFrame(frame);
  }, [deck, studio, s.times, deck.duration]);
  return (
    <div
      ref={el}
      className={"progress" + (studio ? " deskBar" : "")}
      style={
        {
          "--tint": studio ? "#c1aaff" : s.barColor,
          "--alpha": studio ? 1 : s.barOpacity / 100,
          "--height": studio ? "4px" : s.barHeight / 5 + "cqw",
        } as CSSProperties
      }
    >
      <div className="rail">
        <div />
        <input
          ref={slider}
          aria-label={studio ? "后台进度" : "歌曲进度"}
          disabled={locked || (!studio && !s.seek)}
          tabIndex={studio ? 0 : -1}
          type="range"
          min="0"
          max="10000"
          step="1"
          onInput={(e) =>
            deck.seek((Number(e.currentTarget.value) / 10000) * deck.duration)
          }
        />
      </div>
      {(s.times || studio) && (
        <div className="times">
          <time />
          <time />
        </div>
      )}
    </div>
  );
}
export function Stage({
  track,
  s,
  deck,
  locked,
  black,
  onError,
  onStudio,
}: Props) {
  const el = useRef<HTMLDivElement>(null);
  const [{ w, h }, set] = useState({ w: innerWidth, h: innerHeight });
  useLayoutEffect(() => {
    const root = el.current!;
    const ro = new ResizeObserver(() =>
      set({ w: root.clientWidth, h: root.clientHeight }),
    );
    ro.observe(root);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const root = el.current!;
    let idle = 0,
      hold = 0,
      x = 0,
      y = 0,
      long = false;
    function stop() {
      clearTimeout(hold);
    }
    function mouse(e?: PointerEvent) {
      if (e && Math.hypot(e.clientX - x, e.clientY - y) > 12) stop();
      clearTimeout(idle);
      root.classList.remove("idle");
      idle = window.setTimeout(() => root.classList.add("idle"), 2200);
    }
    function start(e: PointerEvent) {
      long = false;
      if ((e.target as Element).closest("input")) return;
      x = e.clientX;
      y = e.clientY;
      hold = window.setTimeout(() => {
        long = true;
        onStudio();
      }, 850);
    }
    function click(e: Event) {
      if (long) {
        long = false;
        e.stopPropagation();
        e.preventDefault();
      }
    }
    mouse();
    root.addEventListener("pointermove", mouse);
    root.addEventListener("pointerdown", start);
    root.addEventListener("pointerup", stop);
    root.addEventListener("pointercancel", stop);
    root.addEventListener("pointerleave", stop);
    root.addEventListener("click", click, true);
    return () => {
      stop();
      clearTimeout(idle);
      root.removeEventListener("pointermove", mouse);
      root.removeEventListener("pointerdown", start);
      root.removeEventListener("pointerup", stop);
      root.removeEventListener("pointercancel", stop);
      root.removeEventListener("pointerleave", stop);
      root.removeEventListener("click", click, true);
    };
  }, [onStudio]);
  const portrait =
    s.layout === "vertical" || (s.layout === "auto" && w / h < 1.08);
  const ended = deck.phase === "ended",
    full = ended && s.creditFull;
  const cover = s.showCover;
  const total = Math.min(w * (1 - s.margin / 50), h * 1.58);
  const size = portrait
    ? (Math.min(h * 0.29, w * 0.53) * s.coverSize) / 100
    : (Math.min(total * 0.398, h * 0.56) * s.coverSize) / 100;
  const left = (w - total) / 2,
    gap = total * 0.118;
  const rightWidth = total - size - gap;
  const lyricW = cover
    ? portrait
      ? w * (1 - s.margin / 50)
      : rightWidth
    : Math.min(total, (w * s.width) / 100);
  const x =
    portrait && cover
      ? (w - lyricW) / 2
      : cover || s.position === "right"
        ? w - left - lyricW
        : s.position === "left"
          ? left
          : (w - lyricW) / 2;
  const y = portrait && cover ? size * 1.33 + h * 0.055 : 0;
  const bar = s.bar === "lyrics" || (!cover && s.bar === "cover");
  const area = h - y,
    lh = area * (bar ? 0.82 : 0.92);
  const font =
    (Math.min(lyricW / (portrait ? 12 : cover ? 14.7 : 16), area * 0.056) *
      s.size) /
    100;
  const props = {
    "--font": font + "px",
    "--lyric-color": s.color,
    "--lyric-weight": s.weight,
    "--space": s.spacing * 0.004 + "em",
    "--harmony": s.harmonySize / 100,
    "--dim": s.dim / 100,
    "--credit":
      (Math.min(lyricW * 0.09, h * 0.067) * s.creditSize) / 100 + "px",
    "--fade": s.creditFade + "ms",
    fontFamily:
      s.font === "serif"
        ? "Songti SC, SimSun, Noto Serif CJK SC, serif"
        : s.font === "round"
          ? "Yuanti SC, YouYuan, ui-rounded, sans-serif"
          : "inherit",
  } as CSSProperties;
  const lines = track.media.lyrics?.lines ?? empty;
  const credit = s.credits.trim() || "演唱\n" + (track.artist || track.title);
  return (
    <div
      className={
        "stage" + (ended ? " ended" : "") + (portrait ? " portrait" : "")
      }
      ref={el}
      onContextMenu={(e) => {
        e.preventDefault();
        onStudio();
      }}
      style={props}
    >
      <Backdrop track={track} s={s} onError={onError} />
      {cover && (
        <div
          className="album"
          style={{
            width: size,
            left: portrait ? (w - size) / 2 : left,
            top: portrait ? h * 0.043 : "50%",
            transform: portrait ? "none" : "translateY(-50%)",
            opacity: full ? 0 : 1,
          }}
        >
          <button
            className="art"
            tabIndex={-1}
            aria-label="点击封面播放或暂停"
            onClick={() => deck.toggle(s.delay)}
          >
            {track.media.cover?.url ? (
              <img
                draggable="false"
                alt={track.title}
                src={track.media.cover.url}
              />
            ) : (
              <Music2 size="34%" />
            )}
          </button>
          <div className="metadata">
            <h1>{track.title}</h1>
            <p>{track.artist}</p>
          </div>
          {s.bar === "cover" && <Progress deck={deck} s={s} locked={locked} />}
        </div>
      )}
      <div
        className="verse"
        style={{
          left: x,
          width: lyricW,
          top: y + (area - lh) * (bar ? 0.3 : 0.5),
          height: lh,
        }}
      >
        <Lyrics lines={lines} s={s} deck={deck} />
      </div>
      {bar && (
        <div
          className="barRight"
          style={{
            left: x,
            width: lyricW,
            bottom: area * 0.046,
            opacity: full ? 0 : 1,
          }}
        >
          <Progress s={s} deck={deck} locked={locked} />
        </div>
      )}
      <div
        className="credits"
        style={{
          left: full ? 0 : x,
          width: full ? w : lyricW,
          top: full ? 0 : y,
          height: full ? h : area * (bar ? 0.9 : 1),
        }}
      >
        <Fitted>{credit}</Fitted>
      </div>
      {black && <div className="blackout" />}
    </div>
  );
}
