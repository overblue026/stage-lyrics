import type { Plan } from "./encode";

// WebKit may play a local H.264 file without exposing a WebCodecs decoder.
// Seek against the clip clock and copy decoded images into the same stage canvas.
export async function iosMovie(file: File) {
  const movie = document.createElement("video");
  movie.playsInline = true;
  movie.muted = true;
  movie.preload = "auto";
  const url = URL.createObjectURL(file);
  const dispose = () => {
    movie.removeAttribute("src");
    movie.load();
    URL.revokeObjectURL(url);
  };
  const event = (name: string) =>
    new Promise<void>((resolve, reject) => {
      const finish = (err?: Error) => {
        clearTimeout(timer);
        movie.removeEventListener(name, ok);
        movie.removeEventListener("error", fail);
        if (err) reject(err);
        else resolve();
      };
      const ok = () => finish();
      const fail = () =>
        finish(new Error("背景视频无法解码，请使用 H.264 MP4"));
      const timer = setTimeout(fail, 14000);
      movie.addEventListener(name, ok);
      movie.addEventListener("error", fail);
    });
  const loaded = event("loadedmetadata");
  movie.src = url;
  movie.load();
  try {
    await loaded;
    if (!Number.isFinite(movie.duration) || movie.duration <= 0)
      throw Error("无法读取背景视频时长");
  } catch (e) {
    dispose();
    throw e;
  }
  const canvas = document.createElement("canvas");
  canvas.width = movie.videoWidth;
  canvas.height = movie.videoHeight;
  const ctx = canvas.getContext("2d", { alpha: false })!;
  const at = async (t: number) => {
    const time = t % movie.duration;
    if (movie.readyState < 2 || Math.abs(movie.currentTime - time) > 0.0001) {
      const done = event("seeked");
      movie.currentTime = time;
      await done;
    }
    ctx.drawImage(movie, 0, 0);
    return canvas;
  };
  return {
    at,
    dispose,
    async *frames(p: Pick<Plan, "from" | "fps">, count: number) {
      for (let i = 0; i < count; i++)
        yield { canvas: await at(p.from + i / p.fps) };
    },
  };
}
