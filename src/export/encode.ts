import {
  AudioBufferSource,
  BlobSource,
  BufferTarget,
  CanvasSink,
  CanvasSource,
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
import { compositor, makeCanvas } from "./compositor";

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
};
export const videoBitrate = ({ width, height, fps }: Plan) =>
  Math.round(clamp(width * height * fps * 0.13, 1_500_000, 55_000_000));
const rate = 48000;
let softwareAAC = false;

// Some browser/driver combinations never settle a queued encode operation.
function guarded<T>(job: Promise<T>, signal: AbortSignal, ms = 30000) {
  return new Promise<T>((resolve, reject) => {
    const abort = () => finish(() => reject(signal.reason));
    const timer = setTimeout(
      () =>
        finish(() => reject(Error("编码超时，请尝试 WebM 格式或降低分辨率。"))),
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
      at: async (seconds: number) =>
        (await sink.getCanvas(stamp(seconds)))?.canvas,
      frames: (plan: Plan, count: number) =>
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
) {
  const chunk = new AudioBuffer({
    length: count,
    numberOfChannels: pcm.numberOfChannels,
    sampleRate: rate,
  });
  const start = Math.round(plan.from * rate) + at,
    end = Math.min(pcm.length, Math.round(plan.to * rate), start + count);
  if (start >= end) return chunk;
  for (let c = 0; c < pcm.numberOfChannels; c++) {
    const data = chunk.getChannelData(c);
    pcm.copyFromChannel(data.subarray(0, end - start), c, start);
    if (gain !== 1) for (let i = 0; i < data.length; i++) data[i] *= gain;
  }
  return chunk;
}

export async function encode(
  t: Track,
  s: Settings,
  duration: number,
  plan: Plan,
  signal: AbortSignal,
  report: (percent: number, step: string, frame?: HTMLCanvasElement) => void,
  file?: FileSystemFileHandle,
) {
  const { width, height, format, fps, from, to, tail, sound } = plan;
  const mp4 = format === "mp4";
  const options = {
    width,
    height,
    frameRate: fps,
    bitrate: videoBitrate(plan),
  };
  const codec = mp4
    ? "avc"
    : (await canEncodeVideo("vp9", options))
      ? "vp9"
      : "vp8";
  if (!window.VideoEncoder || !(await canEncodeVideo(codec, options))) {
    throw Error(
      mp4
        ? "本机无法编码此规格的 H.264，请改用 WebM 或降低分辨率。"
        : "本机无法编码此规格的 WebM，请换用新版 Chrome / Edge 或降低分辨率。",
    );
  }
  const audioFile = t.media.audio?.file;
  if (sound && !audioFile) throw Error("还没有本地音频，可先关闭音轨导出。");
  signal.throwIfAborted();
  report(0, sound ? "解码本地音频" : "准备画面");
  const pcm =
    sound && audioFile
      ? await guarded(decode(audioFile), signal, 90000)
      : undefined;
  const audioCodec = mp4 ? "aac" : "opus";
  // Keep single-channel AAC below the software encoder's per-channel limit.
  const audioBitrate = pcm?.numberOfChannels === 1 ? 96000 : 192000;
  if (pcm) {
    const config = {
      numberOfChannels: pcm.numberOfChannels,
      sampleRate: rate,
      bitrate: audioBitrate,
    };
    if (mp4 && !softwareAAC && !(await canEncodeAudio("aac", config))) {
      registerAacEncoder();
      softwareAAC = true;
    }
    if (!(await canEncodeAudio(audioCodec, config)))
      throw Error("音频编码器不可用，请尝试另一个格式。");
  }
  signal.throwIfAborted();
  const canvas = makeCanvas(width, height);
  const draw = await compositor(canvas, t, s, duration);
  const background = await movie(t, s);
  const length = to - from + tail,
    count = Math.ceil(length * fps - 1e-7);
  const frames = background?.frames(plan, count);
  let out: Output | undefined, stream: FileSystemWritableFileStream | undefined;
  try {
    signal.throwIfAborted();
    if (file) stream = await file.createWritable();
    // The temporary disk write is committed only after a successful mux.
    const target = stream
      ? new StreamTarget(
          new WritableStream({ write: (chunk) => stream!.write(chunk) }),
          { chunked: true },
        )
      : new BufferTarget();
    out = new Output({
      format: mp4
        ? new Mp4OutputFormat({ fastStart: stream ? false : "in-memory" })
        : new WebMOutputFormat(),
      target,
    });
    const video = new CanvasSource(canvas, {
      codec,
      bitrate: options.bitrate,
      keyFrameInterval: 2,
    });
    out.addVideoTrack(video, { frameRate: fps });
    const audio = pcm
      ? new AudioBufferSource({ codec: audioCodec, bitrate: audioBitrate })
      : undefined;
    if (audio) out.addAudioTrack(audio);
    await guarded(out.start(), signal);
    let last = -Infinity,
      nextSample = 0;
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted();
      const sec = i / fps;
      const shot = frames
        ? (await guarded(frames.next(), signal)).value
        : undefined;
      if (frames && !shot)
        throw Error("背景视频缺少画面，请检查文件或改用其他背景。");
      draw(from + sec, to, shot?.canvas);
      await guarded(video.add(sec, Math.min(1 / fps, length - sec)), signal);
      if (
        pcm &&
        audio &&
        (i % Math.max(1, Math.floor(fps / 4)) === 0 || i === count - 1)
      ) {
        const until = Math.round(Math.min((i + 1) / fps, length) * rate);
        if (until > nextSample)
          await guarded(
            audio.add(
              audioChunk(
                pcm,
                nextSample,
                until - nextSample,
                plan,
                s.volume / 100,
              ),
            ),
            signal,
          );
        nextSample = until;
      }
      if (performance.now() - last > 110 || i === count - 1) {
        last = performance.now();
        report(Math.min(99, ((i + 1) / count) * 100), "正在合成", canvas);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    signal.throwIfAborted();
    report(99, "封装视频");
    await guarded(out.finalize(), signal, 90000);
    signal.throwIfAborted();
    if (stream) {
      await stream.close();
      stream = undefined;
      return;
    }
    return new Blob([(target as BufferTarget).buffer!], {
      type: "video/" + format,
    });
  } finally {
    if (out?.state === "started") void out.cancel().catch(() => {});
    if (stream) await stream.abort().catch(() => {});
    void frames?.return().catch(() => {});
    background?.dispose();
    canvas.width = canvas.height = 1;
  }
}
