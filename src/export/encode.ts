import { iosMovie } from "./iosMovie";
import { channel } from "../channel";
import {
  AudioBufferSource,
  BlobSource,
  CanvasSink,
  VideoSample,
  VideoSampleSource,
  canEncodeAudio,
  canEncodeVideo,
  Input,
  MP4,
  QTFF,
  WEBM,
  MATROSKA,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  WebMOutputFormat,
} from "mediabunny";
import { registerAacEncoder } from "@mediabunny/aac-encoder";
import { clamp, type Settings, type Track } from "../library";
import { call, mobile, native, to64, ios } from "../native";

export type Container = "mp4" | "webm";
export type Plan = {
  width: number;
  height: number;
  fps: number;
  format: Container;
  from: number;
  to: number;
  tail: number;
  sound: boolean;
  precise: boolean;
  mbps: number;
  compatible: boolean;
};
export const videoBitrate = ({ width, height, fps, mbps }: Plan) =>
  mbps
    ? mbps * 1e6
    : Math.round(clamp(width * height * fps * 0.18, 2_500_000, 100_000_000));
const rate = 48000;
let softwareAAC = false;

// Some browser/driver combinations never settle a queued encode operation.
function guarded<T>(job: Promise<T>, signal: AbortSignal, ms = 30000) {
  return new Promise<T>((resolve, reject) => {
    const abort = () => finish(() => reject(signal.reason));
    const timer = setTimeout(
      () => finish(() => reject(Error("编码超时，请尝试降低分辨率或帧率。"))),
      ms,
    );
    function finish(done: () => void) {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      done();
    }
    signal.addEventListener("abort", abort, { once: true });
    job.then(
      (value) => finish(() => resolve(value)),
      (err) => finish(() => reject(err)),
    );
    if (signal.aborted) abort();
  });
}

export async function movie(t: Track, s: Settings) {
  const file = t.media.video?.file;
  if (s.backdrop !== "video" || !file) return;
  return openVideo(file);
}
export async function openVideo(file: File) {
  if (ios) return iosMovie(file);
  const input = new Input({
    source: new BlobSource(file),
    formats: [MP4, QTFF, WEBM, MATROSKA],
  });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw Error("视频不兼容");
    const origin = await track.getFirstTimestamp();
    const length = (await track.computeDuration()) - origin;
    if (!Number.isFinite(length) || length <= 0) throw Error("时长无效");
    const sink = new CanvasSink(track, { poolSize: 3 });
    const stamp = (seconds: number) => origin + (seconds % length);
    return {
      length,
      at: async (seconds: number) =>
        (await sink.getCanvas(stamp(seconds)))?.canvas,
      frames: (plan: Pick<Plan, "from" | "fps">, count: number) =>
        sink.canvasesAtTimestamps(
          (function* () {
            for (let i = 0; i < count; i++)
              yield stamp(plan.from + i / plan.fps);
          })(),
        ),
      dispose: () => input.dispose(),
    };
  } catch {
    input.dispose();
    throw Error("背景视频无法解码，请改用 H.264 MP4、WebM 或静态背景");
  }
}

async function decode(file: File) {
  try {
    const audio = new OfflineAudioContext(2, 1, rate);
    const pcm = await audio.decodeAudioData(await file.arrayBuffer());
    if (pcm.numberOfChannels <= 2) return pcm;
    const mix = new OfflineAudioContext(2, pcm.length, rate);
    const src = mix.createBufferSource();
    src.buffer = pcm;
    src.connect(mix.destination);
    src.start();
    return await mix.startRendering();
  } catch {
    throw Error("本地音频无法解码，请尝试 WAV 或 MP3 文件");
  }
}

// Match sample numbers to the same clip origin as the video, including a silent end card.
function audioChunk(
  pcm: AudioBuffer,
  at: number,
  count: number,
  plan: Plan,
  gain: number,
  reuse?: AudioBuffer,
) {
  const chunk =
    reuse?.length === count
      ? reuse
      : new AudioBuffer({
          length: count,
          numberOfChannels: pcm.numberOfChannels,
          sampleRate: rate,
        });
  const start = Math.round(plan.from * rate) + at,
    end = Math.min(pcm.length, Math.round(plan.to * rate), start + count);
  for (let c = 0; c < pcm.numberOfChannels; c++) {
    const data = chunk.getChannelData(c);
    if (end - start < count) data.fill(0);
    if (start < end)
      pcm.copyFromChannel(data.subarray(0, end - start), c, start);
    if (gain !== 1) for (let i = 0; i < data.length; i++) data[i] *= gain;
  }
  return chunk;
}

type Report = (percent: number, step: string, sec?: number) => void;
async function desktopOutput(
  plan: Plan,
  pcm: AudioBuffer | undefined,
  output: string,
) {
  const { width, height, fps } = plan;
  const config = { width, height, frameRate: fps, bitrate: videoBitrate(plan) };
  const mp4 = plan.format === "mp4";
  const codec = mp4
    ? "avc"
    : (await canEncodeVideo("vp9", config))
      ? "vp9"
      : "vp8";
  if (!window.VideoEncoder || !(await canEncodeVideo(codec, config)))
    throw Error("当前设备不支持此编码规格，请降低分辨率或改用另一种格式");
  const hw =
    !plan.compatible &&
    (await canEncodeVideo(codec, {
      ...config,
      hardwareAcceleration: "prefer-hardware",
    }));
  const audioCodec = mp4 ? "aac" : "opus";
  const bitrate = pcm?.numberOfChannels === 1 ? 96000 : 192000;
  if (pcm) {
    const info = {
      sampleRate: rate,
      numberOfChannels: pcm.numberOfChannels,
      bitrate,
    };
    if (mp4 && !softwareAAC && !(await canEncodeAudio("aac", info))) {
      registerAacEncoder();
      softwareAAC = true;
    }
    if (!(await canEncodeAudio(audioCodec, info)))
      throw Error("音频编码器不可用");
  }
  const target = new StreamTarget(
    new WritableStream({
      write: async (c) => {
        await call("append", { output, pos: c.position, data: c.data });
      },
    }),
    { chunked: true, chunkSize: 2 ** 20 },
  );
  const out = new Output({
    format: mp4
      ? new Mp4OutputFormat({ fastStart: false })
      : new WebMOutputFormat(),
    target,
  });
  const video = new VideoSampleSource({
    codec,
    bitrate: config.bitrate,
    hardwareAcceleration: hw ? "prefer-hardware" : "no-preference",
    keyFrameInterval: 2,
  });
  out.addVideoTrack(video, { frameRate: fps });
  const audio = pcm
    ? new AudioBufferSource({ codec: audioCodec, bitrate })
    : null;
  if (audio) out.addAudioTrack(audio);
  await out.start();
  return { out, audio, video, hw };
}
async function phoneAudio(
  pcm: AudioBuffer,
  p: Plan,
  gain: number,
  signal: AbortSignal,
  report: Report,
) {
  const total = Math.round((p.to - p.from + p.tail) * rate);
  const audio = new Int16Array(rate * 2);
  const buffer = new AudioBuffer({
    length: rate,
    numberOfChannels: pcm.numberOfChannels,
    sampleRate: rate,
  });
  for (let pos = 0; pos < total; pos += rate) {
    signal.throwIfAborted();
    const part = audioChunk(
      pcm,
      pos,
      Math.min(rate, total - pos),
      p,
      gain,
      buffer,
    );
    const l = part.getChannelData(0),
      r = part.numberOfChannels === 1 ? l : part.getChannelData(1);
    for (let j = 0; j < l.length; j++) {
      audio[2 * j] = Math.round(clamp(l[j], -1, 1) * 32767);
      audio[2 * j + 1] = Math.round(clamp(r[j], -1, 1) * 32767);
    }
    await call("pcm", {
      bytes: to64(new Uint8Array(audio.buffer, 0, part.length * 4)),
    });
    report(
      0,
      "准备音轨 · " + Math.round(((pos + part.length) * 100) / total) + "%",
    );
  }
}

// The stage never plays the audio, reads lyric files or opens the library.
export function renderTrack(t: Track, s: Settings) {
  const media: Track["media"] = {};
  if (t.media.lyrics?.lines) media.lyrics = { lines: t.media.lyrics.lines };
  const used = new Set<keyof Track["media"]>();
  const hasBackground =
    s.backdrop === "solid" ||
    (s.backdrop === "sequence" && t.cues?.length) ||
    ((s.backdrop === "video" || s.backdrop === "image") &&
      t.media[s.backdrop]?.file);
  if (s.showCover || !hasBackground) used.add("cover");
  if (s.backdrop === "video" || s.backdrop === "image") used.add(s.backdrop);
  if (s.backdrop === "sequence")
    for (const cue of t.cues ?? []) used.add(cue.id);
  for (const id of used) {
    const m = t.media[id];
    if (!m) continue;
    media[id] = {
      file: m.file,
      url: m.file ? undefined : m.url,
      animated: m.animated,
    };
  }
  return {
    ...t,
    paths: {},
    options: {},
    media,
    cues: s.backdrop === "sequence" ? t.cues : undefined,
  };
}
declare global {
  interface Window {
    __stageStats?: Record<string, number>;
  }
}
export async function encode(
  track: Track,
  s: Settings,
  duration: number,
  plan: Plan,
  signal: AbortSignal,
  report: Report,
  name: string,
  thumbnail?: (frame: VideoFrame) => void,
) {
  if (!native) throw Error("请在 Stage Lyrics 客户端使用合成导出");
  const { width, height, from, to, fps, tail } = plan;
  const length = to - from + tail,
    count = Math.ceil(length * fps - 1e-7);
  signal.throwIfAborted();
  const key = crypto.randomUUID();
  const selected = await call("destination", { name, format: plan.format });
  if (!selected) {
    throw new DOMException("取消", "AbortError");
  }
  const startedAt = performance.now();
  let diagnostics = false;
  try {
    diagnostics = localStorage.getItem("stage21.diagnostics") === "true";
  } catch {}
  const stats: Record<string, number> = {};
  if (diagnostics) window.__stageStats = undefined;
  const bus = channel(key);
  const output = selected.output;
  let committed = false,
    started = false;
  let pipeline: Awaited<ReturnType<typeof desktopOutput>> | undefined;
  let receive: ((frame: VideoFrame | undefined) => void) | undefined;
  let fail: ((e: Error) => void) | undefined;
  const input = (event: MessageEvent) => {
    const d = event.data;
    if (event.source !== window || d?.surface !== key) return;
    if (d.error) {
      fail?.(Error(d.error));
      return;
    }
    if (typeof VideoFrame !== "undefined" && d.frame instanceof VideoFrame) {
      if (receive && !signal.aborted) {
        const done = receive;
        receive = undefined;
        done(d.frame);
      } else d.frame.close();
    }
  };
  window.addEventListener("message", input);
  try {
    signal.throwIfAborted();
    report(0, "准备本地素材");
    let pcm =
      plan.sound && track.media.audio?.file
        ? await guarded(decode(track.media.audio.file), signal, 90000)
        : undefined;
    if (!mobile) pipeline = await desktopOutput(plan, pcm, output);
    if (mobile && pcm) {
      await phoneAudio(pcm, plan, s.volume / 100, signal, report);
      pcm = undefined;
    }
    signal.throwIfAborted();
    const prepared = performance.now();
    const ready = new Promise<void>((resolve, reject) => {
      fail = reject;
      bus.onmessage = ({ data }) => {
        if (data.boot)
          bus.postMessage({
            job: {
              track: renderTrack(track, s),
              diagnostics,
              workAhead: mobile || !!pipeline?.hw,
              s,
              duration,
              plan,
            },
          });
        if (data.stats && diagnostics) Object.assign(stats, data.stats);
        if (data.ready) resolve();
        if (data.error) fail?.(Error(data.error));
      };
    });
    // A decoder can report failure while the native window is still opening.
    void ready.catch(() => {});
    started = true;
    const mode = await guarded(
      call("openSurface", {
        key,
        ...plan,
        count,
        output,
        bitrate: videoBitrate(plan),
      }),
      signal,
      60000,
    );
    await guarded(ready, signal, ios ? 180000 : 30000);
    const t0 = performance.now();
    let buffer: AudioBuffer | undefined;
    let next = 0,
      reported = -Infinity,
      previewed = -Infinity;
    const step =
      mode + (pipeline ? (pipeline.hw ? " · 硬件优先" : " · 兼容编码") : "");
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted();
      const tick = i / fps;
      const wait = new Promise<VideoFrame | undefined>((resolve, reject) => {
        fail = reject;
        receive = resolve;
        // Register the frame number before letting the dedicated stage change.
        call("expect", { index: i })
          .then(() => {
            if (mobile) resolve(undefined);
          })
          .catch(reject);
        if (!ios) bus.postMessage({ index: i });
      });
      const videoFrame = await guarded(wait, signal, i === 0 ? 45000 : 20000);
      receive = undefined;
      if (pipeline && videoFrame) {
        let sample: VideoSample | undefined;
        try {
          if (performance.now() - previewed > 800 || i === count - 1) {
            previewed = performance.now();
            thumbnail?.(videoFrame);
          }
          sample = new VideoSample(videoFrame, {
            timestamp: tick,
            duration: Math.min(1 / fps, length - tick),
          });
          await guarded(pipeline.video.add(sample), signal);
        } finally {
          sample?.close();
          videoFrame.close();
        }
        if (
          pcm &&
          pipeline.audio &&
          (i % Math.ceil(fps / 4) === 0 || i === count - 1)
        ) {
          const until = Math.round(Math.min((i + 1) / fps, length) * rate);
          if (until > next) {
            buffer = audioChunk(
              pcm,
              next,
              until - next,
              plan,
              s.volume / 100,
              buffer,
            );
            await guarded(pipeline.audio.add(buffer), signal);
          }
          next = until;
        }
      }
      const elapsed = (performance.now() - t0) / 1000;
      if (elapsed - reported > 0.25 || i === count - 1) {
        const speed = (i + 1) / Math.max(0.01, elapsed);
        reported = elapsed;
        report(
          Math.min(99, ((i + 1) / count) * 100),
          step +
            " · " +
            speed.toFixed(1) +
            " fps · " +
            (speed / fps).toFixed(2) +
            "× · 剩余约 " +
            Math.ceil((count - 1 - i) / speed) +
            " 秒",
          from + tick,
        );
      }
    }
    const captured = performance.now();
    report(99, "封装并保存视频");
    if (pipeline) await guarded(pipeline.out.finalize(), signal, 120000);
    signal.throwIfAborted();
    await call("commit", { output });
    committed = true;
    const finished = performance.now(),
      ms = finished - startedAt;
    if (diagnostics) {
      Object.assign(stats, {
        prepareMs: prepared - startedAt,
        stageMs: t0 - prepared,
        captureEncodeMs: Math.max(
          0,
          captured - t0 - (stats.animationMs || 0) - (stats.backgroundMs || 0),
        ),
        saveMs: finished - captured,
        totalMs: ms,
        fps: (count * 1000) / ms,
        realtime: (length * 1000) / ms,
      });
      window.__stageStats = stats;
      console.info("Stage Lyrics export", stats);
    }
    return (
      String(selected.name) +
      " · 共用时 " +
      (ms / 1000).toFixed(1) +
      " 秒 · " +
      ((length * 1000) / ms).toFixed(2) +
      "×"
    );
  } finally {
    if (pipeline?.out.state === "started")
      void pipeline.out.cancel().catch(() => {});
    receive = undefined;
    window.removeEventListener("message", input);
    bus.close();
    if (started) await call("closeSurface").catch(() => {});
    if (!committed) await call("discard", { output }).catch(() => {});
  }
}
