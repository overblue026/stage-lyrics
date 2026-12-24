import { createPortal } from "react-dom";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Film,
  Download,
  X,
  Check,
  Monitor,
  Smartphone,
  Square,
  SlidersHorizontal,
  LoaderCircle,
  ChevronRight,
} from "lucide-react";
import { clock, clamp, type Track, type Settings } from "../library";
import type { Transport } from "../transport";
import { compositor } from "./compositor";
import {
  encode,
  videoBitrate,
  movie,
  type Container,
  type Plan,
} from "./encode";
import "./export.css";

type Props = {
  track: Track;
  settings: Settings;
  deck: Transport;
  disabled: boolean;
};
const shapes = ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "自定义"];
const levels = [480, 720, 1080, 1440, 2160];
const dims = (shape: string, short: number): [number, number] => {
  const [a, b] = shape.split(":").map(Number);
  const side = (r: number) => Math.round((r * short) / Math.min(a, b) / 2) * 2;
  return [side(a), side(b)];
};
const acceptable = (w: number, h: number) =>
  Number.isInteger(w) &&
  Number.isInteger(h) &&
  !(w % 2 || h % 2) &&
  [w, h].every((n) => n >= 128 && n <= 4096) &&
  w * h <= 4096 * 2160;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const volume = (p: Plan) =>
  Math.ceil(
    ((videoBitrate(p) + (p.sound ? 192000 : 0)) * (p.to - p.from + p.tail)) /
      8e6,
  );
const trim = (n: number) => Math.round(n * 1000) / 1000;

export function ExportButton(props: Props) {
  const [open, set] = useState(false);
  return (
    <>
      <button
        className="exportBtn"
        disabled={props.disabled || !props.deck.duration}
        onClick={() => set(true)}
      >
        <Film />
        导出视频
      </button>
      {open &&
        createPortal(
          <ExportDialog {...props} close={() => set(false)} />,
          document.body,
        )}
    </>
  );
}

function ExportDialog({
  track,
  settings: initial,
  deck,
  close,
}: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null),
    preview = useRef<HTMLCanvasElement>(null);
  const cancel = useRef<AbortController | null>(null);
  const [settings] = useState(initial);
  const [shape, setShape] = useState("16:9"),
    [quality, setQuality] = useState(1080);
  const [custom, dimensions] = useState([1920, 1080]);
  const [fps, rate] = useState(30),
    [format, container] = useState<Container>("mp4");
  const [length] = useState(() => trim(deck.duration));
  const [from, begin] = useState(0),
    [to, end] = useState(length);
  const [at, time] = useState(() => Math.min(length, deck.now()));
  const [tail, credits] = useState(0);
  const canSound = !!track.media.audio?.file;
  const [sound, audio] = useState(canSound);
  const [center, align] = useState(settings.centerText);
  const s = useMemo(
    () => ({ ...settings, centerText: center }),
    [settings, center],
  );
  const [direct, disk] = useState<boolean | null>(null);
  const [progress, report] = useState<{ percent: number; step: string } | null>(
    null,
  );
  const [status, say] = useState(""),
    [fail, error] = useState(""),
    [previewError, warn] = useState("");
  const [result, done] = useState<{ url: string; name: string } | null>(null);
  const [width, height] = shape === "自定义" ? custom : dims(shape, quality);
  const plan = { width, height, fps, format, from, to, tail, sound };
  const size = volume(plan);
  const writable = typeof window.showSaveFilePicker === "function";
  const stream = writable && (direct ?? size > 400);
  const running = progress !== null;
  const valid = acceptable(width, height);
  const badSize = !valid
    ? "宽高应为 128 至 4096 的偶数，总像素不超过 4096 × 2160。"
    : "";
  const badTime =
    from < 0 || to > length || to - from + 1e-8 < 1 / fps
      ? "请检查起点和终点，导出区间至少需要一帧。"
      : "";
  const issue =
    badSize ||
    badTime ||
    (!stream && size > 1400
      ? "文件较大，请直接写入磁盘、缩短片段或降低分辨率。"
      : "");
  const range = (start: number, stop: number) => {
    resetMessage();
    begin(start);
    end(stop);
    time(clamp(at, start, stop));
  };
  const choose = (v: string) => {
    if (v === "自定义") dimensions([width, height]);
    else if (!acceptable(...dims(v, quality))) setQuality(1080);
    setShape(v);
  };
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => {
      cancel.current?.abort();
      el.close();
    };
  }, []);
  useEffect(
    () => () => {
      if (result) URL.revokeObjectURL(result.url);
    },
    [result],
  );
  useEffect(() => {
    if (!running) return;
    const check = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", check);
    return () => window.removeEventListener("beforeunload", check);
  }, [running]);
  const render = useRef<ReturnType<typeof compositor> | null>(null);
  const video = useRef<ReturnType<typeof movie> | null>(null);
  useLayoutEffect(() => {
    if (!valid) return;
    const c = preview.current!;
    c.width = width;
    c.height = height;
    const renderer = compositor(c, track, s, length);
    const source = movie(track, s);
    // The slider effect will display any loading errors.
    renderer.catch(() => {});
    source.catch(() => {});
    render.current = renderer;
    video.current = source;
    return () => {
      source.then((v) => v?.dispose()).catch(() => {});
    };
  }, [track, s, width, height, length, valid]);
  useEffect(() => {
    if (running || !valid) return;
    let skip = false;
    const update = async () => {
      try {
        const [draw, bg] = await Promise.all([render.current!, video.current!]);
        if (skip) return;
        const img = await bg?.at(at);
        if (!skip && !cancel.current) {
          draw(at, tail > 0 && at >= to && at <= to + tail ? to : length, img);
          warn("");
        }
      } catch (e) {
        if (!skip) warn(message(e));
      }
    };
    const id = setTimeout(update, 35);
    return () => {
      skip = true;
      clearTimeout(id);
    };
  }, [at, to, tail, length, running, width, height, s, valid]);
  const resetMessage = () => {
    say("");
    error("");
    done(null);
  };
  async function start() {
    if (issue || cancel.current) return;
    resetMessage();
    const name =
      (track.title || "Stage Lyrics").replace(/[\\/:*?"<>|]/g, "_") +
      "-" +
      width +
      "x" +
      height +
      "." +
      format;
    const abort = new AbortController();
    cancel.current = abort;
    report({ percent: 0, step: "准备合成" });
    try {
      const handle = stream
        ? await window.showSaveFilePicker({
            suggestedName: name,
            types: [
              {
                description: format.toUpperCase() + " 视频",
                accept:
                  format === "mp4"
                    ? { "video/mp4": [".mp4"] }
                    : { "video/webm": [".webm"] },
              },
            ],
          })
        : undefined;
      const result = await encode(
        track,
        s,
        length,
        plan,
        abort.signal,
        (percent, step, c) => {
          if (abort.signal.aborted) return;
          if (c) preview.current?.getContext("2d")?.drawImage(c, 0, 0);
          report({ percent, step });
        },
        handle,
      );
      if (result) {
        const url = URL.createObjectURL(result);
        done({ url, name });
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        a.click();
        say("合成完成，已发起下载");
      } else say("已保存到 " + handle?.name);
    } catch (e) {
      if (abort.signal.aborted || (e as Error).name === "AbortError")
        say("已取消导出");
      else error("导出失败 · " + message(e));
    } finally {
      cancel.current = null;
      report(null);
    }
  }
  const stop = () => {
    if (running) cancel.current?.abort();
    else close();
  };
  const previewEnd = Math.max(length, to + tail);
  const previewTime = clamp(at, 0, previewEnd);
  return (
    <dialog
      className="render-modal"
      aria-label="合成导出"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        stop();
      }}
    >
      <div className="render-head">
        <div>
          <Film />
          <strong>合成导出</strong>
          <span>{track.title}</span>
        </div>
        <button aria-label={running ? "取消合成" : "关闭导出"} onClick={stop}>
          <X />
        </button>
      </div>
      <div className="render-body">
        <div className="render-left">
          <div className="render-view">
            <canvas ref={preview} hidden={!valid} aria-label="合成预览" />
            {!valid && <span>请检查分辨率</span>}
          </div>
          {running ? (
            <div className="render-progress" role="status">
              <div>
                {progress.step}
                <b>{Math.floor(progress.percent)}%</b>
              </div>
              <progress max={100} value={progress.percent} />
            </div>
          ) : (
            <>
              <div className="render-scrub">
                <span>{clock(previewTime)}</span>
                <input
                  type="range"
                  aria-label="预览时间"
                  min={0}
                  max={previewEnd}
                  step=".01"
                  value={previewTime}
                  onChange={(e) => time(Number(e.target.value))}
                />
                <span>{clock(previewEnd)}</span>
              </div>
              <div className="render-range">
                <button
                  onClick={() => range(trim(at), to)}
                  disabled={to - trim(at) < 1 / fps}
                >
                  设为起点
                </button>
                <button
                  onClick={() => range(from, Math.min(length, trim(at)))}
                  disabled={trim(at) - from < 1 / fps || at > length}
                >
                  设为终点
                </button>
                <button onClick={() => range(0, length)}>恢复整首</button>
              </div>
            </>
          )}
          <div className="render-note" role="status">
            {issue || previewError || fail ? (
              <span className="render-error">
                {issue || previewError || fail}
              </span>
            ) : status ? (
              <span className="render-ok">
                <Check />
                {status}
              </span>
            ) : running ? (
              "请保持窗口打开。合成使用独立时间轴，不录制屏幕。"
            ) : canSound ? (
              "按当前舞台布局和歌词偏移合成，不包含起播等待。"
            ) : (
              "当前曲目没有音频，将生成无声视频。可在「曲目」中导入本地音频。"
            )}
            {result && (
              <a download={result.name} href={result.url}>
                再次下载
              </a>
            )}
          </div>
        </div>
        <fieldset
          className="render-options"
          disabled={running}
          onChange={resetMessage}
        >
          <h4>画幅比例</h4>
          <div className="render-shapes">
            {shapes.map((v, i) => {
              const Icon = [Monitor, Smartphone, Square][i];
              return (
                <button
                  key={v}
                  aria-pressed={shape === v}
                  onClick={() => {
                    resetMessage();
                    choose(v);
                  }}
                >
                  {Icon && <Icon />}
                  {v}
                </button>
              );
            })}
          </div>
          {shape === "自定义" ? (
            <div className="render-pair">
              {["宽度", "高度"].map((v, i) => (
                <label key={v}>
                  {v}（像素）
                  <input
                    aria-label={v}
                    type="number"
                    min={128}
                    max={4096}
                    step="2"
                    value={custom[i] || ""}
                    onChange={(e) =>
                      dimensions(
                        custom.map((a, j) =>
                          i === j ? Number(e.target.value) : a,
                        ),
                      )
                    }
                  />
                </label>
              ))}
            </div>
          ) : (
            <label className="render-line">
              分辨率
              <select
                aria-label="分辨率"
                value={quality}
                onChange={(e) => setQuality(Number(e.target.value))}
              >
                {levels
                  .filter((q) => acceptable(...dims(shape, q)))
                  .map((q) => (
                    <option value={q} key={q}>
                      {dims(shape, q).join(" × ")}
                      {q === 2160 && ["16:9", "9:16"].includes(shape)
                        ? " · 4K"
                        : ""}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <div className="render-pair">
            <label>
              视频格式
              <select
                aria-label="视频格式"
                value={format}
                onChange={(e) => container(e.target.value as Container)}
              >
                <option value="mp4">MP4 · H.264</option>
                <option value="webm">WebM</option>
              </select>
            </label>
            <label>
              帧率
              <select
                aria-label="帧率"
                value={fps}
                onChange={(e) => rate(Number(e.target.value))}
              >
                {[24, 25, 30, 50, 60].map((f) => (
                  <option value={f} key={f}>
                    {f} fps
                  </option>
                ))}
              </select>
            </label>
          </div>
          <hr />
          <div className="render-pair">
            <label>
              起点（秒）
              <input
                type="number"
                min={0}
                max={length}
                step=".001"
                value={from}
                onChange={(e) => {
                  begin(Number(e.target.value));
                  time(Number(e.target.value));
                }}
              />
            </label>
            <label>
              终点（秒）
              <input
                type="number"
                min={0}
                max={length}
                step=".001"
                value={to}
                onChange={(e) => {
                  end(Number(e.target.value));
                  time(Number(e.target.value));
                }}
              />
            </label>
          </div>
          <label className="render-line">
            追加结束字幕
            <select
              aria-label="追加结束字幕"
              value={tail}
              onChange={(e) => {
                const n = Number(e.target.value);
                credits(n);
                time(n ? to + n : Math.min(to, at));
              }}
            >
              {[0, 3, 5, 8, 10].map((n) => (
                <option key={n} value={n}>
                  {n ? n + " 秒" : "不追加"}
                </option>
              ))}
            </select>
          </label>
          <label className="render-check">
            <input
              type="checkbox"
              checked={center}
              onChange={(e) => align(e.target.checked)}
            />
            歌词文字居中
          </label>
          <label className="render-check">
            <input
              type="checkbox"
              disabled={!canSound}
              checked={sound}
              onChange={(e) => audio(e.target.checked)}
            />
            包含歌曲音频{canSound ? " · " + s.volume + "%" : "（未导入）"}
          </label>
          {writable && (
            <label className="render-check">
              <input
                type="checkbox"
                checked={stream}
                onChange={(e) => disk(e.target.checked)}
              />
              直接写入磁盘，适合大文件
            </label>
          )}
        </fieldset>
      </div>
      <div className="render-foot">
        <div>
          <SlidersHorizontal />
          {issue
            ? "调整输出参数"
            : width +
              " × " +
              height +
              "　·　" +
              trim(to - from + tail) +
              " 秒　·　约 " +
              size +
              " MB"}
        </div>
        {running ? (
          <button onClick={stop} className="render-cancel">
            <LoaderCircle />
            取消导出
          </button>
        ) : (
          <button
            className="render-go"
            onClick={start}
            disabled={!!issue || !!previewError}
          >
            <Download />
            开始合成
            <ChevronRight />
          </button>
        )}
      </div>
    </dialog>
  );
}
