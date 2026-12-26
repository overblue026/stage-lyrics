import { defaultShape, inferRatio, validRatio } from "./aspect";
import {
  parseTTML,
  parseLrcLike,
  parseYrc,
  type LyricLine,
} from "@applemusic-like-lyrics/lyric";
import catalog from "./catalog.json";
import one from "./assets/afterglow.ttml?raw";
import two from "./assets/midnight.ttml?raw";
import cover1 from "./assets/afterglow.jpg";
import cover2 from "./assets/midnight.jpg";

export const defaults = {
  showCover: true,
  centerText: false,
  sustain: 700,
  glow: 225,
  lift: 145,
  enlarge: 185,
  contrast: 34,
  layouts: "",
  canvasRatio: defaultShape,
  position: "right",
  width: 58,
  coverSize: 100,
  margin: 10,
  layout: "auto",
  size: 100,
  weight: 700,
  font: "sans",
  spacing: 100,
  color: "#ffffff",
  duet: true,
  harmony: true,
  translation: false,
  harmonySize: 60,
  dim: 40,
  blur: true,
  scale: true,
  spring: true,
  speed: 100,
  fade: 50,
  offset: 0,
  backdrop: "flow",
  repeatCues: true,
  flow: 100,
  light: 100,
  shade: 15,
  soften: 0,
  fit: "cover",
  solid: "#232337",
  bar: "cover",
  barHeight: 5,
  barColor: "#ffffff",
  barOpacity: 90,
  times: true,
  seek: true,
  delay: 10,
  volume: 85,
  keys: true,
  credits: "",
  creditSize: 100,
  creditFade: 1200,
  creditFull: false,
};
export type Settings = typeof defaults;
export const types = {
  audio: ".mp3,.m4a,.wav,.flac,.ogg,.aac,.opus",
  lyrics: ".ttml,.lrc,.yrc,.xml,.eslrc",
  cover: ".jpg,.jpeg,.png,.webp,.avif,.apng,.gif",
  video: ".webm,.mp4,.m4v,.mov",
  image: ".png,.jpg,.jpeg,.webp,.avif,.apng,.gif",
};
export type Kind = keyof typeof types;
const kinds = Object.keys(types) as Kind[];
export const names = {
  audio: "音频",
  lyrics: "歌词",
  cover: "封面",
  image: "背景图片",
  video: "背景视频",
};
export type Slot = Kind | `cue-${string}`;
export type Cue = {
  id: `cue-${string}`;
  kind: "image" | "video";
  seconds: number;
  fade: number;
  fit: "cover" | "contain";
  zoom: number;
  x: number;
  y: number;
  opacity: number;
};
export function cue(kind: Cue["kind"]): Cue {
  return {
    id: `cue-${crypto.randomUUID()}`,
    kind,
    seconds: 8,
    fade: 1,
    fit: "cover",
    zoom: 100,
    x: 50,
    y: 50,
    opacity: 100,
  };
}
function validCues(data: unknown): Cue[] {
  if (!Array.isArray(data)) return [];
  const used = new Set<string>();
  return data.flatMap((v) => {
    if (
      !v ||
      !/^cue-[a-zA-Z0-9-]{1,60}$/.test(v.id) ||
      used.has(v.id) ||
      !["image", "video"].includes(v.kind)
    )
      return [];
    used.add(v.id);
    const n = (key: string, min: number, max: number, base: number) =>
      Number.isFinite(v[key]) ? clamp(v[key], min, max) : base;
    return [
      {
        id: v.id,
        kind: v.kind,
        seconds: n("seconds", 0.1, 86400, 8),
        fade: n("fade", 0, 60, 1),
        fit: v.fit === "contain" ? "contain" : "cover",
        zoom: n("zoom", 100, 300, 100),
        x: n("x", 0, 100, 50),
        y: n("y", 0, 100, 50),
        opacity: n("opacity", 0, 100, 100),
      },
    ];
  });
}
export type Asset = {
  id: string;
  name: string;
  size: number;
  mime: string;
  duration?: number;
  thumb?: string;
};
export type MatchField = "artist" | "album" | "lyrics" | "cover";
export type Attribution = {
  title: string;
  fields: MatchField[];
  duration?: number;
};
export type Config = {
  matched?: Attribution;
  cues?: Cue[];
  source?: string;
  id: string;
  title: string;
  artist: string;
  album: string;
  folder: string;
  paths: Partial<Record<Slot, string>>;
  options: Partial<Settings>;
};
export type List = {
  version: 1 | 2;
  selected: string;
  defaults: Settings;
  tracks: Config[];
};
export type Media = {
  animated?: boolean;
  asset?: Asset;
  file?: File;
  duration?: number;
  url?: string;
  lines?: LyricLine[];
  pending?: boolean;
  error?: string;
};
export type Track = Config & { media: Partial<Record<Slot, Media>> };
export type Show = Omit<List, "tracks"> & {
  tracks: Track[];
  uid?: string;
  name?: string;
  dir?: FileSystemDirectoryHandle;
  base?: string;
};
export const builtins = catalog.map((song, i) => ({
  ...song,
  art: [cover1, cover2][i],
  xml: [one, two][i],
}));
export const clamp = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, n));
export const clock = (t: number) =>
  Math.floor(Math.max(0, t) / 60) +
  ":" +
  String(Math.floor(Math.max(0, t) % 60)).padStart(2, "0");
export const words = (l?: LyricLine) =>
  l?.words
    .map((w) => w.word)
    .join("")
    .trim() || "";
export const blank = (title: string): Track => ({
  id: crypto.randomUUID(),
  title,
  artist: "",
  album: "",
  folder: "",
  paths: {},
  options: {},
  media: {},
});
export function lyrics(raw: string, file: string) {
  const s = raw.replace(/^\uFEFF/, "").trim();
  const result =
    /\.(ttml|xml)$/i.test(file) || s.startsWith("<tt")
      ? parseTTML(s).lines
      : /\.yrc$/i.test(file)
        ? parseYrc(s)
        : parseLrcLike(s).lines;
  if (
    !result.length ||
    result.some(
      (l) =>
        !Number.isFinite(l.startTime) ||
        l.startTime < 0 ||
        l.startTime > 86400000,
    ) ||
    !result.some((l) => words(l))
  )
    throw Error("歌词时间轴无效");
  return result;
}
export function initial(): Show {
  const tracks = builtins.map(({ id, title, artist, album, art, xml }) => ({
    id,
    title,
    artist,
    album,
    folder: title,
    options: {},
    paths: { cover: title + "/cover.jpg", lyrics: title + "/lyrics.ttml" },
    media: {
      cover: { url: art },
      lyrics: { lines: lyrics(xml, "lyrics.ttml") },
    },
  }));
  return {
    version: 1,
    defaults: { ...defaults },
    selected: tracks[0].id,
    tracks,
  };
}
export const preset = (t: Track) => builtins.find((b) => b.id === t.id);
export function describe(show: Show): List {
  return {
    version: 1,
    selected: show.selected,
    defaults: show.defaults,
    tracks: show.tracks.map(({ media, ...c }) => ({
      ...c,
      options: { canvasRatio: show.defaults.canvasRatio, ...c.options },
    })),
  };
}
export function json(show: Show) {
  return JSON.stringify(describe(show), null, 2);
}
export function dispose(media?: Media) {
  if (media?.url?.startsWith("blob:")) URL.revokeObjectURL(media.url);
}
export function release(show: Show) {
  for (const t of show.tracks) Object.values(t.media).forEach(dispose);
}
// APNG may have a long profile or EXIF chunk before acTL. Read chunk
// headers instead of searching compressed bytes for a textual signature.
async function animatedImage(file: File) {
  const head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  if (head[0] === 71 && head[1] === 73 && head[2] === 70) return true;
  if (head[0] === 82 && head[8] === 87 && head[15] === 88)
    return !!(head[20] & 2);
  if (head[0] !== 137 || head[1] !== 80) return false;
  for (let pos = 8; pos + 8 <= file.size;) {
    const v = new DataView(await file.slice(pos, pos + 8).arrayBuffer());
    const type = v.getUint32(4);
    if (type === 0x6163544c) return true;
    if (type === 0x49444154 || type === 0x49454e44) return false;
    pos += 12 + v.getUint32(0);
  }
  return false;
}
export async function readMedia(k: Kind, file: File): Promise<Media> {
  if (file.size === 0) throw Error("文件为空");
  if (k === "lyrics")
    return { file, lines: lyrics(await file.text(), file.name) };
  let duration: number | undefined;
  const url = URL.createObjectURL(file);
  try {
    if (k === "audio" || k === "video") {
      const el = document.createElement(k);
      try {
        await new Promise<void>((ok, fail) => {
          const timer = setTimeout(() => fail(Error("读取超时")), 12000);
          el.onloadedmetadata = () => {
            clearTimeout(timer);
            if (
              !Number.isFinite(el.duration) ||
              !el.duration ||
              (k === "video" && !(el as HTMLVideoElement).videoWidth)
            )
              fail(Error("无法读取时长或画面"));
            else {
              duration = el.duration;
              ok();
            }
          };
          el.onerror = () => {
            clearTimeout(timer);
            fail(Error("格式不受支持"));
          };
          el.muted = true;
          el.preload = "metadata";
          el.src = url;
        });
      } finally {
        el.removeAttribute("src");
        el.load();
      }
    } else {
      const im = new Image();
      im.src = url;
      await im.decode();
    }
    const animated =
      (k === "cover" || k === "image") && (await animatedImage(file));
    return { file, url, duration, animated };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}
const validPath = (s: unknown): s is string =>
  typeof s === "string" &&
  s.length > 0 &&
  s
    .split("/")
    .every(
      (part) =>
        part && part !== "." && part !== ".." && !/[\\:\x00-\x1f]/.test(part),
    );
function settings(data: Partial<Settings> = {}): Partial<Settings> {
  const limits: Partial<Record<keyof Settings, [number, number]>> = {
    sustain: [450, 1800],
    glow: [0, 350],
    lift: [0, 250],
    enlarge: [0, 300],
    contrast: [10, 80],
    width: [30, 90],
    coverSize: [70, 115],
    margin: [4, 16],
    size: [65, 150],
    weight: [400, 900],
    spacing: [40, 200],
    harmonySize: [40, 90],
    dim: [10, 75],
    speed: [60, 185],
    fade: [10, 150],
    offset: [-60000, 60000],
    flow: [0, 250],
    light: [30, 150],
    shade: [0, 90],
    soften: [0, 80],
    barHeight: [2, 12],
    barOpacity: [20, 100],
    delay: [0, 30],
    volume: [0, 100],
    creditSize: [50, 155],
    creditFade: [0, 4000],
  };
  const result: Partial<Settings> = {};
  for (const key of Object.keys(defaults) as (keyof Settings)[]) {
    const v = data?.[key],
      range = limits[key];
    if (typeof v !== typeof defaults[key]) continue;
    if (key === "canvasRatio" && !validRatio(v)) continue;
    if (
      ["solid", "barColor", "color"].includes(key) &&
      !/^#[a-f0-9]{6}$/i.test(String(v))
    )
      continue;
    Object.assign(result, {
      [key]: typeof v === "number" && range ? clamp(v, ...range) : v,
    });
  }
  return result;
}
export function decode(s: string): List {
  const x = JSON.parse(s);
  if (
    ![1, 2].includes(x.version) ||
    !Array.isArray(x.tracks) ||
    !x.tracks.length
  )
    throw Error("需要 Stage Lyrics 的 playlist.json");
  const tracks: Config[] = x.tracks.map((t: Config) => {
    if (typeof t.id !== "string" || !t.id || typeof t.title !== "string")
      throw Error("歌曲配置缺少名称或 ID");
    const paths: Config["paths"] = {};
    const cues = validCues(t.cues);
    for (const k of [...kinds, ...cues.map((v) => v.id)]) {
      const kind = cues.find((c) => c.id === k)?.kind ?? (k as Kind);
      const p = t.paths?.[k];
      if (validPath(p) && accepts(kind, p)) paths[k] = p;
    }
    return {
      id: t.id,
      title: t.title,
      artist: String(t.artist ?? ""),
      album: String(t.album ?? ""),
      folder: validPath(t.folder) ? t.folder : "",
      options: {
        ...settings(t.options),
        canvasRatio: validRatio(t.options?.canvasRatio)
          ? t.options.canvasRatio
          : inferRatio(t.options?.layouts || x.defaults?.layouts),
      },
      cues: cues.length ? cues : undefined,
      matched:
        t.matched &&
        typeof t.matched.title === "string" &&
        Array.isArray(t.matched.fields)
          ? {
              title: t.matched.title,
              fields: t.matched.fields.filter((k) =>
                ["artist", "album", "cover", "lyrics"].includes(k),
              ),
              duration: Number.isFinite(t.matched.duration)
                ? t.matched.duration
                : undefined,
            }
          : undefined,
      source: typeof t.source === "string" ? t.source : undefined,
      paths,
    };
  });
  if (new Set(tracks.map((t) => t.id)).size !== tracks.length)
    throw Error("曲目 ID 重复");
  return {
    version: 1,
    selected: tracks.some((t) => t.id === x.selected)
      ? x.selected
      : tracks[0].id,
    defaults: { ...defaults, ...settings(x.defaults) },
    tracks,
  };
}
export const accepts = (k: Kind, path: string) =>
  types[k].split(",").some((ext) => path.toLowerCase().endsWith(ext));
async function subdir(
  root: FileSystemDirectoryHandle,
  path: string,
  create = false,
) {
  let dir = root;
  if (path)
    for (const name of path.split("/"))
      dir = await dir.getDirectoryHandle(name, { create });
  return dir;
}
async function read(root: FileSystemDirectoryHandle, path: string) {
  const parts = path.split("/"),
    name = parts.pop()!;
  return (
    await (await subdir(root, parts.join("/"))).getFileHandle(name)
  ).getFile();
}
async function fileNames(dir: FileSystemDirectoryHandle) {
  const result: string[] = [];
  for await (const f of dir.values())
    if (f.kind === "file") result.push(f.name);
  return result.sort();
}
const stemOf = (p: string) => p.replace(/\.[^.]+$/, "").toLowerCase();
async function scan(
  dir: FileSystemDirectoryHandle,
  folder: string,
  names?: string[],
  target?: string,
) {
  const paths: Config["paths"] = {};
  const files = names ?? (await fileNames(dir));
  for (const k of kinds) {
    let matches = files.filter((p) => accepts(k, p));
    if (target)
      matches = matches.filter((p) =>
        k === "audio"
          ? p === target
          : k === "lyrics"
            ? stemOf(p) === stemOf(target)
            : k === "cover"
              ? stemOf(p) === stemOf(target) ||
                /^(cover|folder|front)\./i.test(p)
              : /^(bg|background|背景)\./i.test(p),
      );
    if (k === "cover" && paths.audio) {
      const wanted = stemOf(paths.audio.split("/").pop()!);
      const cover = matches.find((p) => stemOf(p) === wanted);
      if (cover) {
        paths.cover = (folder ? folder + "/" : "") + cover;
        continue;
      }
    }
    const field =
      k === "image" || k === "video"
        ? "background"
        : k === "audio"
          ? "music"
          : k;
    if (k === "lyrics") {
      const stem = (paths.audio?.split("/").pop() ?? "")
        .replace(/\.[^.]+$/, "")
        .toLowerCase();
      const rank = (file: string) =>
        (file.replace(/\.[^.]+$/, "").toLowerCase() === stem
          ? 0
          : /^lyrics\./i.test(file)
            ? 10
            : 20) +
        ["ttml", "xml", "yrc", "eslrc", "lrc"].indexOf(
          file.toLowerCase().split(".").pop()!,
        );
      matches.sort((a, b) => rank(a) - rank(b));
    }
    const match =
      k === "lyrics"
        ? matches[0]
        : matches.find((p) => p.toLowerCase().startsWith(field + ".")) ||
          matches.find((p) =>
            k === "image"
              ? /^(bg|背景)\./i.test(p)
              : k !== "cover" || !/^((background|bg)|背景)\./i.test(p),
          );
    if (match) paths[k] = (folder ? folder + "/" : "") + match;
  }
  return paths;
}
async function scanShow(dir: FileSystemDirectoryHandle): Promise<List> {
  const tracks: Config[] = [],
    starter = initial();
  const add = async (d: FileSystemDirectoryHandle, folder: string) => {
    const files = await fileNames(d),
      audio = files.filter((p) => accepts("audio", p));
    for (const target of audio.length > 1 ? audio : [undefined]) {
      const paths = await scan(d, folder, files, target);
      if (!paths.audio && !paths.lyrics) continue;
      const title =
        target?.replace(/\.[^.]+$/, "") ||
        folder ||
        paths.audio?.replace(/\.[^.]+$/, "") ||
        d.name;
      const preset = starter.tracks.find(
        (t) => t.title === title && !tracks.some((x) => x.id === t.id),
      );
      const { media, ...base } = preset ?? blank(title);
      tracks.push({ ...base, folder, paths });
    }
  };
  await add(dir, "");
  for await (const entry of dir.values())
    if (entry.kind === "directory" && !entry.name.startsWith("."))
      await add(entry, entry.name);
  return tracks.length
    ? { version: 1, selected: tracks[0].id, defaults, tracks }
    : describe(starter);
}
export async function loadShow(
  dir?: FileSystemDirectoryHandle,
  imported?: string,
  previous?: Show,
): Promise<Show> {
  let base: string | undefined;
  if (dir)
    try {
      base = await (await read(dir, "playlist.json")).text();
    } catch (e) {
      if ((e as Error).name !== "NotFoundError") throw e;
    }
  const data = imported ?? base;
  const cfg = data !== undefined ? decode(data) : await scanShow(dir!);
  const starter = initial();
  const tracks: Track[] = [];
  for (const t of cfg.tracks) {
    const backup = starter.tracks.find((s) => s.id === t.id);
    const last = previous?.tracks.find((s) => s.id === t.id);
    const media: Track["media"] = {};
    if (
      data !== undefined &&
      dir &&
      t.folder &&
      !t.cues?.length &&
      (!t.paths.audio || !t.paths.video)
    ) {
      try {
        const auto = await scan(await subdir(dir, t.folder), t.folder);
        for (const k of ["audio", "video", "image"] as const)
          if (!t.paths[k] && auto[k]) t.paths[k] = auto[k];
      } catch {
        /* 没有同名子文件夹时，仍然按清单逐个读取 */
      }
    }
    for (const k of [...kinds, ...(t.cues ?? []).map((c) => c.id)]) {
      const kind = t.cues?.find((c) => c.id === k)?.kind ?? (k as Kind);
      const path = t.paths[k];
      if (path && last?.paths[k] === path && last.media[k]?.file) {
        media[k] = {
          ...(await readMedia(kind, last.media[k]!.file!)),
          pending: last.media[k]!.pending,
        };
        continue;
      }
      if (path && last?.paths[k] === path && last.media[k]?.asset && !dir) {
        media[k] = { ...last.media[k] };
        continue;
      }
      if (path && dir)
        try {
          media[k] = await readMedia(kind, await read(dir, path));
          continue;
        } catch {
          /* 文件损坏时保留内置封面或歌词 */
        }
      if (backup?.media[k] && (!path || backup.paths[k] === path)) {
        media[k] = backup.media[k];
        t.paths[k] = backup.paths[k];
      } else if (path)
        media[k] = { error: names[kind] + "缺失或无法解码：" + path };
    }
    tracks.push({ ...t, media });
  }
  return { ...cfg, tracks, dir, base };
}
async function write(
  dir: FileSystemDirectoryHandle,
  name: string,
  data: Blob | string,
) {
  const h = await dir.getFileHandle(name, { create: true });
  const w = await h.createWritable();
  try {
    await w.write(data);
    await w.close();
  } catch (e) {
    await w.abort().catch(() => {});
    throw e;
  }
}
export async function saveShow(
  show: Show,
  dir: FileSystemDirectoryHandle,
): Promise<Show> {
  if ((await dir.requestPermission({ mode: "readwrite" })) !== "granted")
    throw Error("请允许写入演出文件夹，或导出配置");
  let old: string | undefined;
  try {
    old = await (await read(dir, "playlist.json")).text();
  } catch (e) {
    if ((e as Error).name !== "NotFoundError") throw e;
  }
  if (old !== show.base && old !== undefined)
    throw Error("目标已有其他清单，请先打开该文件夹或选择空目录");
  const tracks: Track[] = [];
  for (const original of show.tracks) {
    const t = {
      ...original,
      paths: { ...original.paths },
      media: { ...original.media },
    };
    t.folder ||= t.title.replace(/[\\/:*?"<>|.]/g, "_").trim() || "Track";
    const folder = await subdir(dir, t.folder, true);
    for (const k of [...kinds, ...(t.cues ?? []).map((c) => c.id)]) {
      const m = t.media[k];
      if (!m || m.error) continue;
      if (!m.pending && show.dir && m.file) continue;
      const built = preset(t);
      const blob =
        m.file ??
        (built && k === "lyrics"
          ? new Blob([built.xml])
          : built && k === "cover"
            ? await (await fetch(built.art)).blob()
            : null);
      if (!blob) continue;
      const originalName =
        m.file?.name ?? (k === "cover" ? "cover.jpg" : "lyrics.ttml");
      let name = originalName;
      for (let i = 2; ; i++) {
        try {
          const file = await (await folder.getFileHandle(name)).getFile();
          if (!m.file && file.size === blob.size) break;
          name = i + "-" + originalName;
        } catch (e) {
          if ((e as Error).name !== "NotFoundError") throw e;
          await write(folder, name, blob);
          break;
        }
      }
      t.paths[k] = t.folder + "/" + name;
      t.media[k] = { ...m, pending: false };
    }
    tracks.push(t);
  }
  const next = { ...show, tracks, dir };
  next.base = json(next);
  await write(dir, "playlist.json", next.base);
  return next;
}
