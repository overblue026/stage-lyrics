import { aspect } from "./aspect";
import { lyricTime } from "./lyricTime";
import {
  appearance,
  layouts,
  warp,
  lyricPlane,
  albumAspect,
  fit,
  sceneFor,
} from "./geometry";
import { controlled, subscribeFrame, liveFrames } from "./frames";
import { stageLayout } from "./layout";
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
import { TimedMedia } from "./TimedMedia";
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
    if (controlled()) p.setEnableAutoSeekDetection(false);
    root.appendChild(p.getElement());
    p.setAlignAnchor("center");
    p.setAlignPosition(0.5);
    p.setAlwaysPostpositionBackground(true);
    let last = controlled() ? 0 : performance.now(),
      seek = -1,
      // A freshly mounted AMLL player is paused, even when the transport
      // already runs (export, live layout edit or a newly attached display).
      playing: boolean | undefined,
      lastTime = -1,
      prevOffset = 0;
    const frame = (now: number) => {
      const signed = lyricTime(deck.now(), offset.current);
      const time = Math.max(0, signed);
      const run = deck.phase === "playing" && signed >= 0;
      const jump =
        seek !== deck.seekId ||
        prevOffset !== offset.current ||
        (playing === false && run);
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
    };
    const off = controlled() ? subscribeFrame(frame) : liveFrames(root, frame);
    return () => {
      off();
      p.dispose();
      root.replaceChildren();
      player.current = null;
    };
  }, [deck]);
  useLayoutEffect(() => {
    const p = player.current!;
    Object.assign(p, {
      motion: {
        sustain: s.sustain,
        glow: s.glow,
        lift: s.lift,
        enlarge: s.enlarge,
      },
    });
    p.setLyricLines(data, Math.max(0, lyricTime(deck.now(), offset.current)));
    p.setCurrentTime(Math.max(0, lyricTime(deck.now(), offset.current)), true);
  }, [data, deck, s.sustain, s.glow, s.lift, s.enlarge]);
  useLayoutEffect(() => {
    const p = player.current!,
      v = s.speed / 100;
    p.setEnableBlur(s.blur);
    p.setEnableScale(s.scale);
    p.setEnableSpring(s.spring);
    p.setLinePosYSpringParams({ stiffness: 90 * v * v, damping: 15 * v });
    p.setWordFadeWidth(s.fade / 100);
  }, [
    s.blur,
    s.scale,
    s.spring,
    s.speed,
    s.fade,
    s.sustain,
    s.glow,
    s.lift,
    s.enlarge,
  ]);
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
    let value = -1,
      prev = -1,
      total = -1,
      remaining = -1;
    const update = () => {
      const pos = deck.now(),
        length = deck.duration;
      const pct = length ? pos / length : 0;
      if (value !== pct || total !== Math.floor(length)) {
        value = pct;
        input.value = String(pct * 10000);
        node.style.setProperty("--played", pct * 100 + "%");
        const second = Math.floor(pos),
          end = Math.floor(length),
          right = studio ? end : Math.floor(length - pos);
        if (a && prev !== second) a.textContent = clock(pos);
        if (b && remaining !== right)
          b.textContent = studio ? clock(length) : "−" + clock(length - pos);
        if (prev !== second || total !== end)
          input.setAttribute(
            "aria-valuetext",
            clock(pos) + " / " + clock(length),
          );
        prev = second;
        total = end;
        remaining = right;
      }
    };
    update();
    return controlled()
      ? subscribeFrame((_, step) => {
          if (step.paint) update();
        })
      : liveFrames(node, update);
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
  const [bounds, set] = useState({ w: innerWidth, h: innerHeight });
  // A single CSS coordinate system keeps AMLL line breaking, safe bounds and
  // perspective identical. Only the viewport scale varies between outputs.
  const ratio = aspect(s.canvasRatio);
  const h = Math.min(1080 / Math.min(1, ratio), 4096, 4096 / ratio),
    w = h * ratio;
  const scale = Math.min(bounds.w / w, bounds.h / h);
  const viewport = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = viewport.current!;
    set({ w: root.clientWidth, h: root.clientHeight });
    const ro = new ResizeObserver(([entry]) => {
      const { width: w, height: h } = entry.contentRect;
      if (w && h) set({ w, h });
    });
    ro.observe(root);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const root = viewport.current!;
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
  const ended = deck.phase === "ended",
    full = ended && s.creditFull;
  const {
    portrait,
    cover,
    size,
    left,
    x,
    y,
    lyricW,
    bar,
    area,
    lh,
    font,
    family,
    verseTop,
    creditSize,
  } = stageLayout(w, h, s);
  const scene = useMemo(
    () => sceneFor(layouts(s.layouts), s.canvasRatio),
    [s.layouts, s.canvasRatio],
  );
  const albumLook = appearance(scene, "album");
  const albumTransform = scene
    ? warp(
        fit(scene.album, scene.safe),
        w,
        h,
        size,
        size * albumAspect(portrait, s),
      )
    : {};
  const groupH = bar ? h - verseTop - area * 0.035 : lh;
  const plane = scene
    ? lyricPlane(fit(scene.verse, scene.safe), w, h, lyricW, groupH)
    : undefined;
  const textWidth = plane?.width ?? lyricW;
  const typeScale = plane?.scale ?? 1;
  const group: CSSProperties = plane
    ? {
        position: "absolute",
        width: textWidth,
        height: plane.height,
        ...plane.transform,
        pointerEvents: "none",
        ...appearance(scene, "verse"),
      }
    : { display: "contents" };
  const props = {
    width: w,
    height: h,
    left: "50%",
    top: "50%",
    transform: "translate(-50%,-50%) scale(" + scale + ")",
    ...(scale === 1 && bounds.w === w && bounds.h === h
      ? { left: 0, top: 0, transform: "none" }
      : {}),
    "--font": font * typeScale + "px",
    "--lyric-color": s.color,
    "--lyric-weight": s.weight,
    "--space": s.spacing * 0.004 + "em",
    "--harmony": s.harmonySize / 100,
    "--dim": s.dim / 100,
    "--unlit": s.contrast / 100,
    "--credit": creditSize * (full ? 1 : typeScale) + "px",
    "--fade": s.creditFade + "ms",
    fontFamily: family,
  } as CSSProperties;
  const lines = track.media.lyrics?.lines ?? empty;
  const credit = s.credits.trim() || "演唱\n" + (track.artist || track.title);
  return (
    <div
      className="stageViewport"
      ref={viewport}
      data-ratio={s.canvasRatio}
      onContextMenu={(e) => {
        e.preventDefault();
        onStudio();
      }}
    >
      <div
        className={
          "stage" +
          (s.centerText ? " centered" : "") +
          (ended ? " ended" : "") +
          (portrait ? " portrait" : "")
        }
        style={props}
      >
        <Backdrop deck={deck} track={track} s={s} onError={onError} />
        {cover && (
          <div
            className="album"
            style={{
              width: size,
              left: portrait ? (w - size) / 2 : left,
              top: portrait ? h * 0.043 : "50%",
              transform: portrait ? "none" : "translateY(-50%)",
              ...albumTransform,
              ...albumLook,
              opacity: full ? 0 : albumLook.opacity,
            }}
          >
            <button
              className="art"
              tabIndex={-1}
              aria-label="点击封面播放或暂停"
              onClick={() => deck.toggle(s.delay)}
            >
              {track.media.cover?.animated ? (
                <TimedMedia
                  deck={deck}
                  media={track.media.cover}
                  onError={onError}
                />
              ) : track.media.cover?.url ? (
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
            {s.bar === "cover" && (
              <Progress deck={deck} s={s} locked={locked} />
            )}
          </div>
        )}
        <div className="lyricGroup" style={group}>
          <div
            className="verse"
            style={{
              left: scene ? 0 : x,
              width: textWidth,
              top: scene ? 0 : verseTop,
              height: plane ? plane.height * (lh / groupH) : lh,
            }}
          >
            <Lyrics lines={lines} s={s} deck={deck} />
          </div>
          {bar && (
            <div
              className="barRight"
              style={{
                left: scene ? 0 : x,
                width: textWidth,
                bottom: scene ? 0 : area * 0.046,
                pointerEvents: "auto",
                opacity: full ? 0 : 1,
              }}
            >
              <Progress s={s} deck={deck} locked={locked} />
            </div>
          )}
          {scene && !full && (
            <div
              className="credits"
              style={{ inset: 0, bottom: bar ? "12%" : 0 }}
            >
              <Fitted>{credit}</Fitted>
            </div>
          )}
        </div>
        {(!scene || full) && (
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
        )}
        {black && <div className="blackout" />}
      </div>
    </div>
  );
}
