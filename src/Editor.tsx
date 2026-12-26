import { Range } from "./Range";
import { aspect, sceneKey, legacyKey } from "./aspect";
import { RatioFields } from "./RatioFields";
import { createPortal } from "react-dom";
import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { Undo2, Redo2, X, Check, Scan } from "lucide-react";
import { Stage } from "./Stage";
import { type Track, type Settings, clamp } from "./library";
import { type Transport } from "./transport";
import {
  effects,
  neutral,
  type Effects,
  layouts,
  sceneFor,
  initialScene,
  mapQ,
  fit,
  bounds,
  square,
  convex,
  type Point,
  type Quad,
  type Scene,
  type Block,
} from "./geometry";
import "./editor.css";

type Props = {
  s: Settings;
  track: Track;
  deck: Transport;
  tune: (v: Partial<Settings>) => void;
};
const pct = (x: number) => Math.round(x * 1000) / 10;
const quiet = () => {};
export function LayoutButton(p: Props) {
  const [open, set] = useState(false);
  return (
    <>
      <button
        className="editCanvas"
        aria-label="编辑双区块画布"
        onClick={() => set(true)}
      >
        <Scan size={17} />
        编辑画布
      </button>
      {open &&
        createPortal(<Editor {...p} close={() => set(false)} />, document.body)}
    </>
  );
}
type Snapshot = {
  book: ReturnType<typeof layouts>;
  fontSize: number;
  shape: string;
};
type CanvasHistory = {
  past: Snapshot[];
  future: Snapshot[];
  value: Snapshot;
  before?: Snapshot;
};

// Commit at gesture boundaries, never on a timer or a preview render. Keep
// the redo stack intact if a click or a round trip leaves the canvas unchanged.
function useCanvasHistory(s: Settings) {
  const [state, set] = useState<CanvasHistory>(() => ({
    past: [],
    future: [],
    value: { book: layouts(s.layouts), fontSize: s.size, shape: s.canvasRatio },
  }));
  const record = (h: CanvasHistory, next: Snapshot): CanvasHistory => {
    const before = h.before ?? h.value;
    const compare = (v: Snapshot) =>
      JSON.stringify(
        [
          v.shape,
          v.fontSize,
          sceneFor(v.book, v.shape) ?? initialScene(s, aspect(v.shape)),
        ],
        (_, n) => (typeof n === "number" ? Math.round(n * 1e8) : n),
      );
    // A reset must also clear an explicitly saved (but visually default) layout.
    const reset =
      !!sceneFor(before.book, before.shape) && !sceneFor(next.book, next.shape);
    if (!reset && compare(before) === compare(next))
      return { ...h, before: undefined, value: before };
    return { past: [...h.past.slice(-49), before], value: next, future: [] };
  };
  const begin = () => set((h) => (h.before ? h : { ...h, before: h.value }));
  const edit = (next: Snapshot) =>
    set((h) => (h.before ? { ...h, value: next } : record(h, next)));
  const finish = () => set((h) => (h.before ? record(h, h.value) : h));
  const undo = () =>
    set((h) =>
      !h.before && h.past.length
        ? {
            past: h.past.slice(0, -1),
            value: h.past.at(-1)!,
            future: [...h.future, h.value],
          }
        : h,
    );
  const redo = () =>
    set((h) =>
      !h.before && h.future.length
        ? {
            future: h.future.slice(0, -1),
            value: h.future.at(-1)!,
            past: [...h.past, h.value],
          }
        : h,
    );
  return { ...state, begin, edit, finish, undo, redo };
}

function Editor({
  s,
  track,
  deck,
  tune,
  close,
}: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null),
    screen = useRef<HTMLDivElement>(null);
  const history = useCanvasHistory(s);
  const { value, begin, edit, finish, undo, redo } = history;
  const { book, fontSize, shape } = value;
  const ratio = aspect(shape),
    key = sceneKey(shape);
  const [name, pick] = useState<Block>(s.showCover ? "album" : "verse");
  const [lines, guides] = useState<Point>([-1, -1]);
  const [snap, magnet] = useState(true);
  const [flat, hide] = useState(false);
  const scene = sceneFor(book, shape) ?? initialScene(s, ratio);
  const draft = {
    ...s,
    size: fontSize,
    canvasRatio: shape,
    layouts: JSON.stringify({ ...book, [key]: scene }),
  };
  const q = scene[name],
    box = bounds(q);
  const look = effects(scene, name);
  const adjust = (v: Partial<Effects>) =>
    change({
      ...scene,
      effects: { ...scene.effects, [name]: { ...look, ...v } },
    });
  const slopeX = pct((q[2][1] - q[1][1] - (q[3][1] - q[0][1])) / box.h);
  const slopeY = pct((q[2][0] - q[3][0] - (q[1][0] - q[0][0])) / box.w);
  const incline = (x: number, y: number) =>
    update(tilt(square(box.x, box.y, box.w, box.h), x / 100, y / 100));
  const drag = useRef<{
    at: Point;
    scene: Scene;
    block: Block;
    mode: number;
    id: number;
  } | null>(null);
  const pointers = useRef(new Map<number, Point>()),
    pinch = useRef(0);
  const [size, resize] = useState([640, 360]);
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    // The last undo disables its button and may move focus to document.body.
    // Keep shortcuts available until this modal is closed.
    const keys = (e: KeyboardEvent) => {
      if (
        !el.open ||
        !(e.ctrlKey || e.metaKey) ||
        e.altKey ||
        e.defaultPrevented ||
        (e.target as HTMLElement).matches?.(
          "input:not([type=range]),textarea,[contenteditable]",
        )
      )
        return;
      if (e.code === "KeyZ" || e.code === "KeyY") {
        e.preventDefault();
        if (e.code === "KeyY" || e.shiftKey) redo();
        else undo();
      }
    };
    window.addEventListener("keydown", keys);
    const observer = new ResizeObserver(([entry]) =>
      resize([entry.contentRect.width, entry.contentRect.height]),
    );
    observer.observe(screen.current!.parentElement!);
    return () => {
      window.removeEventListener("keydown", keys);
      observer.disconnect();
      el.close();
    };
  }, []);
  const W = Math.min(size[0], size[1] * ratio);
  const save = () => {
    tune({ size: fontSize, canvasRatio: shape, layouts: JSON.stringify(book) });
    close();
  };
  // Evaluate all slider deltas against the same geometry, even if an
  // intermediate frame hits a safe edge and is clamped.
  const adjusting = useRef<((v: number) => void) | null>(null);
  const change = (v: Scene) => {
    if (!convex(v.album) || !convex(v.verse)) return;
    const next = {
      ...v,
      album: fit(v.album, v.safe),
      verse: fit(v.verse, v.safe),
    };
    edit({ ...value, book: { ...book, [key]: next } });
  };
  const update = (quad: Quad) => change({ ...scene, [name]: quad });
  const pos = (e: PointerEvent): Point => {
    const r = screen.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };
  const start = (e: PointerEvent, block: Block, mode: number) => {
    if (
      flat ||
      e.button !== 0 ||
      pointers.current.size >= 2 ||
      adjusting.current
    )
      return;
    e.preventDefault();
    e.stopPropagation();
    const pt = pos(e);
    pointers.current.set(e.pointerId, pt);
    screen.current!.setPointerCapture(e.pointerId);
    if (drag.current) {
      const [x, y] = pointers.current.get(drag.current.id)!;
      drag.current.scene = scene;
      drag.current.at = [x, y];
      pinch.current = Math.max(0.02, Math.hypot(pt[0] - x, pt[1] - y));
      return;
    }
    pick(block);
    begin();
    drag.current = { at: pt, scene, block, mode, id: e.pointerId };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    const last = pointers.current.get(e.pointerId);
    if (!d || !last) return;
    const pt = pos(e);
    if (pt[0] === last[0] && pt[1] === last[1]) return;
    pointers.current.set(e.pointerId, pt);
    const original = d.scene[d.block],
      r = bounds(original),
      other = bounds(d.scene[d.block === "album" ? "verse" : "album"]);
    const [l, t, rr, bt] = d.scene.safe;
    const hint: Point = [-1, -1];
    const near = (src: number[], axis: 0 | 1, targets: number[]) => {
      let best = 7 / (axis ? W / ratio : W),
        delta = 0;
      if (snap && !e.altKey)
        for (const v of src)
          for (const k of targets)
            if (Math.abs(v - k) < best) {
              best = Math.abs(v - k);
              delta = k - v;
              hint[axis] = k;
            }
      return delta;
    };
    const gx = [
      0.5,
      l,
      1 - rr,
      (l + 1 - rr) / 2,
      ...(s.showCover ? [other.x, other.cx, other.x + other.w] : []),
    ];
    const gy = [
      0.5,
      t,
      1 - bt,
      (t + 1 - bt) / 2,
      ...(s.showCover ? [other.y, other.cy, other.y + other.h] : []),
    ];
    let dx = pt[0] - d.at[0],
      dy = pt[1] - d.at[1],
      next: Quad;
    if (pointers.current.size > 1) {
      const [a, b] = [...pointers.current.values()];
      const k = clamp(
        Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.current,
        0.15,
        4,
      );
      next = mapQ(original, ([x, y]) => [
        r.cx + (x - r.cx) * k,
        r.cy + (y - r.cy) * k,
      ]);
    } else if (Math.hypot(dx * W, (dy * W) / ratio) < 0.5) {
      next = original;
    } else if (d.mode === -1) {
      dx += near([r.cx + dx, r.x + dx, r.x + r.w + dx], 0, gx);
      dy += near([r.cy + dy, r.y + dy, r.y + r.h + dy], 1, gy);
      next = mapQ(original, ([x, y]) => [x + dx, y + dy]);
    } else {
      const [x, y] = original[d.mode];
      next = mapQ(original, (p, i) =>
        i === d.mode
          ? [
              clamp(x + dx + near([x + dx], 0, gx), l, 1 - rr),
              clamp(y + dy + near([y + dy], 1, gy), t, 1 - bt),
            ]
          : p,
      );
    }
    guides(hint);
    if (convex(next)) change({ ...d.scene, [d.block]: next });
  };
  const end = (e: PointerEvent) => {
    if (!drag.current || !pointers.current.has(e.pointerId)) return;
    if (e.type === "pointerup") move(e);
    pointers.current.delete(e.pointerId);
    guides([-1, -1]);
    if (pointers.current.size) {
      const [id, at] = [...pointers.current][0];
      drag.current = { ...drag.current, id, at, scene, mode: -1 };
      return;
    }
    drag.current = null;
    finish();
  };
  const tilt = (v: Quad, h: number, y = 0) => {
    const { x, y: top, w, h: H } = bounds(v);
    return mapQ(v, ([px, py], i) => [
      px +
        (i === 0 || i === 1 ? Math.max(y, 0) : Math.max(-y, 0)) *
          (x + w / 2 - px),
      py +
        (i === 0 || i === 3 ? Math.max(h, 0) : Math.max(-h, 0)) *
          (top + H / 2 - py),
    ]);
  };
  const preset = (i: number) => {
    const one = (v: Quad, k: number) => {
      const { x, y, w, h } = bounds(v);
      return tilt(square(x, y, w, h), k, i === 3 ? 0.16 : 0);
    };
    change({
      ...scene,
      album: one(scene.album, [0, -0.26, 0.26, -0.35, 0][i]),
      verse: one(scene.verse, [0, 0.26, -0.26, 0.35, 0.32][i]),
    });
  };
  const scaled = (k: number) =>
    update(
      mapQ(q, ([x, y]) => [
        box.cx + (x - box.cx) * k,
        box.cy + (y - box.cy) * k,
      ]),
    );
  const ctrl = (
    title: string,
    val: number,
    min: number,
    max: number,
    on: (v: number) => void,
  ) => (
    <Range
      key={title}
      label={title}
      value={val}
      min={min}
      max={max}
      step={title === "字号" ? 1 : 0.1}
      unit="%"
      begin={() => {
        adjusting.current = on;
        begin();
      }}
      preview={(v) => (adjusting.current ?? on)(v)}
      commit={(v) => (adjusting.current ?? on)(v)}
      end={() => {
        adjusting.current = null;
        finish();
      }}
    />
  );
  return (
    <dialog
      ref={dialog}
      className="canvasEdit"
      aria-label="画布编辑"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header>
        <strong>
          <Scan />
          画布编辑
        </strong>
        <RatioFields
          key={shape}
          label="画布比例"
          value={shape}
          change={(v) => {
            if (v === shape) return;
            const next =
              sceneFor(book, shape) && !sceneFor(book, v)
                ? { ...book, [sceneKey(v)]: scene }
                : book;
            edit({ ...value, shape: v, book: next });
          }}
        />
        <button
          title="撤销"
          disabled={!!history.before || !history.past.length}
          onClick={undo}
        >
          <Undo2 />
        </button>
        <button
          title="重做"
          disabled={!!history.before || !history.future.length}
          onClick={redo}
        >
          <Redo2 />
        </button>
        <button onClick={() => hide(!flat)}>{flat ? "编辑" : "预览"}</button>
        <button className="apply" onClick={save}>
          <Check />
          应用
        </button>
        <button onClick={close} title="取消">
          <X />
        </button>
      </header>
      <div className="board">
        <div
          ref={screen}
          className="model"
          style={{ width: W, height: W / ratio }}
          onPointerMove={move}
          onPointerCancel={end}
          onLostPointerCapture={end}
          onPointerUp={end}
        >
          <Stage
            track={track}
            deck={deck}
            locked
            black={false}
            s={draft}
            onError={quiet}
            onStudio={quiet}
          />
          {!flat && (
            <>
              <div
                className="safeBox"
                style={{
                  inset: scene.safe
                    .map((_, i) => scene.safe[(i + 1) % 4] * 100 + "%")
                    .join(" "),
                }}
              />
              <svg
                viewBox="0 0 1000 1000"
                preserveAspectRatio="none"
                className="zones"
              >
                {([name === "album" ? "verse" : "album", name] as Block[]).map(
                  (n) =>
                    (s.showCover || n === "verse") && (
                      <polygon
                        key={n}
                        data-block={n}
                        points={scene[n]
                          .map(([x, y]) => [x * 1000, y * 1000].join(","))
                          .join(" ")}
                        className={n === name ? "on" : ""}
                        onPointerDown={(e) => start(e, n, -1)}
                      />
                    ),
                )}
                {lines.map(
                  (p, i) =>
                    p >= 0 && (
                      <line
                        key={i}
                        x1={i ? 0 : p * 1000}
                        x2={i ? 1000 : p * 1000}
                        y1={i ? p * 1000 : 0}
                        y2={i ? p * 1000 : 1000}
                      />
                    ),
                )}
              </svg>
              {q.map(([x, y], i) => (
                <button
                  className="pin"
                  aria-label={"透视角 " + (i + 1)}
                  key={i}
                  style={{ left: x * 100 + "%", top: y * 100 + "%" }}
                  onPointerDown={(e) => start(e, name, i)}
                />
              ))}
            </>
          )}
        </div>
      </div>
      <aside>
        <div className="switches">
          {s.showCover && (
            <button
              aria-pressed={name === "album"}
              onClick={() => pick("album")}
            >
              专辑信息
            </button>
          )}
          <button aria-pressed={name === "verse"} onClick={() => pick("verse")}>
            歌词
          </button>
        </div>

        <label>
          <input
            type="checkbox"
            checked={snap}
            onChange={(e) => magnet(e.target.checked)}
          />
          自动吸附
        </label>
        <h4>位置尺寸</h4>
        {name === "verse" &&
          ctrl("字号", fontSize, 65, 150, (v) => {
            edit({ ...value, fontSize: v });
          })}
        {ctrl("水平", pct(box.cx), 0, 100, (v) =>
          update(mapQ(q, ([x, y]) => [x + v / 100 - box.cx, y])),
        )}
        {ctrl("垂直", pct(box.cy), 0, 100, (v) =>
          update(mapQ(q, ([x, y]) => [x, y + v / 100 - box.cy])),
        )}
        {ctrl("宽度", pct(box.w), 7, 100, (v) => scaled(v / 100 / box.w))}
        {ctrl("高度", pct(box.h), 7, 100, (v) =>
          update(
            mapQ(q, ([x, y]) => [x, box.cy + ((y - box.cy) * v) / 100 / box.h]),
          ),
        )}
        <div className="switches">
          <button
            onClick={() => update(mapQ(q, ([x, y]) => [x + 0.5 - box.cx, y]))}
          >
            水平居中
          </button>
          <button
            onClick={() => update(mapQ(q, ([x, y]) => [x, y + 0.5 - box.cy]))}
          >
            垂直居中
          </button>
        </div>
        <h4>透视预设</h4>
        <div className="modes">
          {["平面", "内收", "外展", "环绕", "封面突出"].map((v, i) => (
            <button key={v} onClick={() => preset(i)}>
              {v}
            </button>
          ))}
        </div>
        {ctrl("左右远近", slopeX, -70, 70, (v) => incline(v, slopeY))}
        {ctrl("上下倾斜", slopeY, -70, 70, (v) => incline(slopeX, v))}
        <h4>光影 · {name === "album" ? "专辑信息" : "歌词"}</h4>
        {ctrl("不透明度", look.opacity, 0, 100, (opacity) =>
          adjust({ opacity }),
        )}
        {ctrl("亮度", look.brightness, 0, 200, (brightness) =>
          adjust({ brightness }),
        )}
        {ctrl("阴影", look.shadow, 0, 100, (shadow) => adjust({ shadow }))}
        {ctrl("阴影距离", look.depth, 0, 60, (depth) => adjust({ depth }))}
        {ctrl("高亮光晕", look.highlight, 0, 100, (highlight) =>
          adjust({ highlight }),
        )}
        {ctrl("柔化范围", look.radius, 0, 60, (radius) => adjust({ radius }))}
        <label>
          高亮颜色
          <input
            type="color"
            value={look.tint}
            onChange={(e) => adjust({ tint: e.target.value })}
          />
        </label>
        <div className="switches">
          <button
            onClick={() =>
              adjust({ ...neutral, shadow: 74, depth: 7, brightness: 110 })
            }
          >
            深影
          </button>
          <button
            onClick={() =>
              adjust({
                ...neutral,
                highlight: 62,
                tint: "#e1d6ff",
                shadow: 30,
                brightness: 116,
              })
            }
          >
            柔光
          </button>
          <button onClick={() => adjust(neutral)}>还原</button>
        </div>
        <h4>安全边界</h4>
        {["左", "上", "右", "下"].map((title, i) =>
          ctrl(title, pct(scene.safe[i]), 0, 35, (v) => {
            const safe = [...scene.safe] as Scene["safe"];
            safe[i] = v / 100;
            change({ ...scene, safe });
          }),
        )}
        <button
          className="reset"
          onClick={() => {
            const next = { ...book };
            delete next[key];
            delete next[legacyKey(ratio)];
            edit({ ...value, book: next });
          }}
        >
          重置画幅
        </button>
      </aside>
    </dialog>
  );
}
