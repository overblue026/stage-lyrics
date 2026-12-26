import { preference, remember } from "../preferences";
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
import { call, mobile, ios } from "../native";
import { Preview } from "./Preview";
import { encode, videoBitrate, type Container, type Plan } from "./encode";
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
        onClick={() => {
          props.deck.hold();
          set(true);
        }}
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
  const dialog = useRef<HTMLDialogElement>(null);
  const thumbnail = useRef<HTMLCanvasElement>(null);
  const cancel = useRef<AbortController | null>(null);
  const [settings] = useState(initial);
  const [pref] = useState(() =>
    preference("export", {
      shape: "16:9",
      quality: 1080,
      custom: [1920, 1080],
      fps: mobile ? 30 : 60,
      format: "mp4",
      precise: false,
      mbps: 0,
      compatible: false,
    }),
  );
  const [shape, setShape] = useState(pref.shape),
    [quality, setQuality] = useState(pref.quality);
  const [custom, dimensions] = useState(pref.custom);
  const [fps, rate] = useState(pref.fps),
    [format, container] = useState<Container>(
      ios ? "mp4" : (pref.format as Container),
    );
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
  const [precise, mode] = useState(pref.precise),
    [mbps, qualityRate] = useState(pref.mbps),
    [play, playing] = useState(false);
  const [progress, report] = useState<{ percent: number; step: string } | null>(
    null,
  );
  const [status, say] = useState(""),
    [fail, error] = useState("");
  const [width, height] = shape === "自定义" ? custom : dims(shape, quality);
  const [compatible, fallback] = useState(pref.compatible);
  useEffect(
    () =>
      remember("export", {
        shape,
        quality,
        custom,
        fps,
        format,
        precise,
        mbps,
        compatible,
      }),
    [shape, quality, custom, fps, format, precise, mbps, compatible],
  );
  const [available, support] = useState<boolean | null>(mobile ? null : true);
  const plan = {
    compatible,
    width,
    height,
    fps,
    format,
    from,
    to,
    tail,
    sound,
    precise,
    mbps,
  };
  const size = volume(plan);
  const running = progress !== null;
  const valid = acceptable(width, height);
  const badSize = !valid
    ? "宽高应为 128 至 4096 的偶数，总像素不超过 4096 × 2160。"
    : "";
  const badTime =
    from < 0 || to > length || to - from + 1e-8 < 1 / fps
      ? "请检查起点和终点，导出区间至少需要一帧。"
      : "";
  useEffect(() => {
    if (!mobile || !valid) return;
    let cancelled = false;
    support(null);
    call("capable", { width, height, fps, format })
      .then((x) => {
        if (!cancelled) support(x);
      })
      .catch(() => {
        if (!cancelled) support(false);
      });
    return () => {
      cancelled = true;
    };
  }, [width, height, fps, format, valid]);
  const issue =
    badSize ||
    badTime ||
    (available === null
      ? "正在检查本机编码器…"
      : available
        ? ""
        : "本机编码器不支持此组合，请降低分辨率、帧率或切换格式。");
  useLayoutEffect(() => {
    if (!running) return;
    document.documentElement.classList.add("encoding");
    document.dispatchEvent(new Event("stage-encoding"));
    const movies = Array.from(
      document.querySelectorAll<HTMLVideoElement>(".backdrop video"),
    ).filter((v) => !v.paused);
    movies.forEach((v) => v.pause());
    return () => {
      document.documentElement.classList.remove("encoding");
      document.dispatchEvent(new Event("stage-encoding"));
      movies.forEach((v) => {
        if (v.isConnected) void v.play().catch(() => {});
      });
    };
  }, [running]);
  const limit = running ? Math.min(1, 540 / Math.max(width, height)) : 1;
  useEffect(() => {
    if (!play) return;
    const start = performance.now(),
      cue = at >= to + tail || at < from ? from : at;
    let handle = 0;
    const tick = () => {
      const t = cue + (performance.now() - start) / 1000;
      time(Math.min(t, to + tail));
      if (t >= to + tail) playing(false);
      else handle = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(handle);
  }, [play, from, to, tail]);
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
    deck.exporting = true;
    return () => {
      deck.exporting = false;
      cancel.current?.abort();
      el.close();
    };
  }, []);
  useEffect(() => {
    if (!running) return;
    const check = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", check);
    return () => window.removeEventListener("beforeunload", check);
  }, [running]);
  const resetMessage = () => {
    say("");
    error("");
  };
  async function start() {
    playing(false);
    if (issue || cancel.current) return;
    deck.hold();
    if (dialog.current) dialog.current.scrollTop = 0;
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
      const saved = await encode(
        track,
        s,
        length,
        plan,
        abort.signal,
        (percent, step, sec) => {
          if (!abort.signal.aborted) {
            report({ percent, step });
            if (sec !== undefined) time(sec);
          }
        },
        name,
        (frame) => {
          const canvas = thumbnail.current;
          if (canvas)
            canvas
              .getContext("2d")
              ?.drawImage(frame, 0, 0, canvas.width, canvas.height);
        },
      );
      say("已保存到 " + saved);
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
      className={"render-modal" + (running ? " busy" : "")}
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
            {running && (
              <div className="render-still">
                {mobile ? (
                  <>
                    <Film />
                    <strong>本机合成中</strong>
                    <span>
                      {width} × {height} · {fps} fps
                    </span>
                  </>
                ) : (
                  <canvas
                    ref={thumbnail}
                    width={Math.round(width * limit)}
                    height={Math.round(height * limit)}
                  />
                )}
              </div>
            )}
            {valid && !running && (
              <Preview
                t={track}
                s={s}
                width={Math.round(width * limit)}
                height={Math.round(height * limit)}
                sec={at}
                duration={length}
                end={tail > 0 && at >= to && at <= to + tail ? to : length}
                play={play}
              />
            )}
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
                <button onClick={() => playing(!play)}>
                  {play ? "暂停" : "试看"}
                </button>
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
            {issue || fail ? (
              <span className="render-error">{issue || fail}</span>
            ) : status ? (
              <span className="render-ok">
                <Check />
                {status}
              </span>
            ) : running ? (
              "演出已暂停，合成结束后请手动恢复。请保持应用在前台。"
            ) : canSound ? (
              "按当前舞台布局和歌词偏移合成，不包含起播等待。"
            ) : (
              "当前曲目没有音频，将生成无声视频。可在「曲目」中导入本地音频。"
            )}
          </div>
        </div>
        <fieldset
          className="render-options"
          disabled={running}
          onChange={resetMessage}
        >
          <div className="modes render-shapes" style={{ marginBottom: 18 }}>
            {["快速合成", "精确逐帧"].map((v, i) => (
              <button
                key={v}
                aria-pressed={Number(precise) === i}
                onClick={() => {
                  resetMessage();
                  mode(!!i);
                }}
              >
                {v}
              </button>
            ))}
          </div>
          <p className="render-tip">
            {precise
              ? "全速逐帧合成，低帧率时额外计算字效和弹簧过渡。"
              : "按设备可用速度合成，保留全部输出帧和逐字动效。"}
          </p>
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
                {!ios && <option value="webm">WebM</option>}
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
          <label className="render-line">
            目标码率
            <select
              aria-label="目标码率"
              value={mbps}
              onChange={(e) => qualityRate(+e.target.value)}
            >
              {[0, 6, 12, 24, 35, 50, 80, 100].map((v) => (
                <option value={v} key={v}>
                  {v ? v + " Mbps" : "自动"}
                </option>
              ))}
            </select>
          </label>
          {!mobile && (
            <label className="render-check">
              <input
                type="checkbox"
                checked={compatible}
                onChange={(e) => fallback(e.target.checked)}
              />
              兼容模式 · 关闭共享纹理和硬件优先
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
          <button className="render-go" onClick={start} disabled={!!issue}>
            <Download />
            开始合成
            <ChevronRight />
          </button>
        )}
      </div>
    </dialog>
  );
}
