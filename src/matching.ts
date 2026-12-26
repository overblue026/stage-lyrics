import { sify } from "chinese-conv";
import type { Asset, MatchField } from "./library";
import { Input, BlobSource, ALL_FORMATS } from "mediabunny";
import { bytesFromBridge, call } from "./native";
import { type Track, type Media, lyrics, readMedia, words } from "./library";
import { assetFile, library } from "./vault";
import { preference } from "./preferences";
export type Result = {
  title: string;
  artist: string;
  album: string;
  provider: string;
  duration?: number;
  text?: string;
  raw?: string;
  art?: string;
  preview?: string;
  file?: File;
  songId?: string;
  localCover?: Asset;
  localLyrics?: Asset;
  aliases?: string[];
  fallback?: Result[];
  end?: number;
  quality?: number;
};
const norm = (v: string) =>
  sify(v.normalize("NFKC"))
    .toLowerCase()
    .replace(/[\s·•_]/g, "");
export const emptyTitle = (v: string) => !v.trim() || /^新曲目 [0-9]+$/.test(v);
const missing = (m?: Media) => !m || !!m.error;
export const incomplete = (t: Track) =>
  !t.artist.trim() ||
  !t.album.trim() ||
  missing(t.media.cover) ||
  missing(t.media.lyrics);
const picture = (bytes: Uint8Array, mime: string) => {
  const h = bytes.slice(0, 12);
  const ext =
    h[0] === 255
      ? "jpg"
      : h[0] === 137
        ? "png"
        : h[0] === 71
          ? "gif"
          : h[0] === 82
            ? "webp"
            : mime === "image/avif"
              ? "avif"
              : "";
  if (!ext) throw Error("封面格式不受支持");
  return new File([bytes.slice()], "cover." + ext, {
    type: "image/" + (ext === "jpg" ? "jpeg" : ext),
  });
};
const put = (t: Track, k: "cover" | "lyrics", m: Media) => {
  t.media[k] = { ...m, pending: true };
  t.paths[k] = (t.folder ? t.folder + "/" : "") + m.file!.name;
};
function clone(t: Track) {
  return { ...t, media: { ...t.media }, paths: { ...t.paths } };
}
export async function identify(track: Track, scanned = false) {
  const file = track.media.audio?.file;
  if (!file) return track;
  const t = clone(track);
  const name = file.name.replace(/\.[^.]+$/, "").trim();
  const parts = name.replace(/^\d+\.\s+/, "").split(/\s+[-–—]\s+/);
  const input = new Input({
    source: new BlobSource(file),
    formats: ALL_FORMATS,
  });
  try {
    const tags = await input.getMetadataTags();
    if ((scanned || emptyTitle(t.title)) && tags.title?.trim())
      t.title = tags.title.trim();
    if (!t.artist.trim())
      t.artist = tags.artist?.trim() || tags.albumArtist?.trim() || "";
    if (!t.album.trim()) t.album = tags.album?.trim() || "";
    const art =
      tags.images?.find((i) => i.kind === "coverFront") ?? tags.images?.[0];
    if (missing(t.media.cover) && art)
      try {
        put(
          t,
          "cover",
          await readMedia("cover", picture(art.data, art.mimeType)),
        );
      } catch {
        /* Ignore malformed embedded artwork. */
      }
    const custom = tags.raw?.TXXX as Record<string, unknown> | undefined;
    const embedded =
      tags.lyrics ||
      tidy(custom?.USLT) ||
      tidy(custom?.LYRICS) ||
      tidy(tags.raw?.LYRICS);
    if (missing(t.media.lyrics) && embedded.trim())
      try {
        const text = embedded.trim();
        const suffix = text.includes("<tt ")
          ? "ttml"
          : /^\[\d+,\d+\]/m.test(text)
            ? "yrc"
            : "lrc";
        if (suffix !== "lrc" || /\[\d+:\d+/.test(text)) {
          put(
            t,
            "lyrics",
            await readMedia("lyrics", new File([text], "lyrics." + suffix)),
          );
          t.source = "音频标签";
        }
      } catch {
        /* Untimed text cannot drive the stage. */
      }
  } catch {
    /* Audio playback can still work without a tag parser. */
  } finally {
    input.dispose();
  }
  if (
    emptyTitle(t.title) ||
    (scanned && t.title === track.title && parts.length > 1)
  )
    t.title = parts.length > 1 ? parts.slice(1).join(" - ") : name;
  if (!t.artist.trim() && parts.length > 1) t.artist = parts[0];
  if (t.artist && incomplete(t)) {
    for (const show of Object.values(library.index.shows)) {
      const candidates = show.list.tracks.filter(
        (s) =>
          norm(s.title) === norm(t.title) &&
          norm(s.artist) === norm(t.artist) &&
          (!s.album || !t.album || norm(s.album) === norm(t.album)) &&
          Math.abs(
            (show.files[s.id]?.audio?.duration ?? Infinity) -
              (t.media.audio?.duration ?? 0),
          ) < 1,
      );
      if (candidates.length !== 1) continue;
      const other = candidates[0];
      if (!t.album) t.album = other.album;
      for (const k of ["cover", "lyrics"] as const) {
        const asset = show.files[other.id]?.[k];
        if (asset && missing(t.media[k]))
          try {
            put(t, k, {
              ...(await readMedia(k, await assetFile(asset))),
              asset,
            });
            if (k === "lyrics") t.source = other.source || "本地素材库";
          } catch {
            /* The library entry may be offline. */
          }
      }
      break;
    }
  }
  return t;
}
const bytes = async (url: string) =>
  bytesFromBridge(await call("lookup", { url }));
const text = async (url: string) => new TextDecoder().decode(await bytes(url));
const json = async (url: string) => JSON.parse(await text(url));
const q = encodeURIComponent;
const api = "https://api.amllhub.bikonoo.com/api/v1/";
const tidy = (x: unknown) => (typeof x === "string" ? x.trim() : "");
export const autoLookup = () => library.available && preference("online", true);

const artists = (v: string) =>
  norm(v)
    .split(/(?:[,&，、/＆;+]|feat\.?|ft\.?|×)/)
    .filter(Boolean);
function sameArtist(a: string, b: string) {
  const left = artists(a),
    right = artists(b);
  const pair = (x: string, y: string) =>
    x === y ||
    ([x, y].some((v) => /^[a-z0-9]{3,}$/.test(v)) &&
      (x.replace(/[\u3400-\u9fff]+/g, "") === y ||
        y.replace(/[\u3400-\u9fff]+/g, "") === x));
  return left.some((x) => right.some((y) => pair(x, y)));
}
const titles = (hit: Result) => [hit.title, ...(hit.aliases ?? [])].map(norm);
const cleanAlbum = (s: string) => norm(s).replace(/-(?:single|ep)$/, "");
const exactTitle = (t: Track, r: Result) => titles(r).includes(norm(t.title));
export const delta = (t: Track, r: Result) =>
  t.media.audio?.duration && r.duration
    ? Math.abs(t.media.audio.duration - r.duration)
    : Infinity;
function compatible(a: Result, b: Result) {
  if (a.songId && b.songId && a.songId === b.songId) return true;
  return (
    titles(a).some((x) => titles(b).includes(x)) &&
    sameArtist(a.artist, b.artist) &&
    (!a.album || !b.album || cleanAlbum(a.album) === cleanAlbum(b.album)) &&
    (!a.duration || !b.duration || Math.abs(a.duration - b.duration) <= 2)
  );
}
function metadata(t: Track) {
  const out: Result[] = [];
  for (const show of Object.values(library.index.shows))
    for (const entry of show.list.tracks) {
      if (
        norm(entry.title) !== norm(t.title) ||
        !entry.artist ||
        entry.id === t.id
      )
        continue;
      const file = show.files[entry.id];
      out.push({
        title: entry.title,
        artist: entry.artist,
        album: entry.album,
        provider: "本地",
        localCover: file?.cover,
        localLyrics: file?.lyrics,
        duration: file?.audio?.duration,
      });
    }
  return out;
}
async function catalog(
  region: string,
  title: string,
  artist: string,
): Promise<Result[]> {
  const answer = await json(
    "https://itunes.apple.com/search?country=" +
      region +
      "&entity=song&limit=20&term=" +
      q([title, artist].filter(Boolean).join(" ")),
  );
  return answer.results.map((v: any) => ({
    title: tidy(v.trackName),
    artist: tidy(v.artistName),
    album: tidy(v.collectionName),
    songId: v.trackId ? String(v.trackId) : undefined,
    duration: v.trackTimeMillis / 1000 || undefined,
    art: tidy(v.artworkUrl100).replace("100x100", "1000x1000"),
    provider: "iTunes",
  }));
}
async function timed(title: string): Promise<Result[]> {
  const hits = await json(api + "search?field=song&limit=12&q=" + q(title));
  return hits.data.hits.flatMap((v: any) => {
    const id = v.platformIds?.ncm?.[0];
    const raw = /^[\w.-]+\.ttml$/i.test(v.rawLyricFile)
      ? api + "lyrics/raw-lyrics/" + q(v.rawLyricFile)
      : /^\d+$/.test(id)
        ? api + "lyrics/ncm-lyrics/" + id + ".ttml"
        : null;
    if (!raw) return [];
    const aliases = (v.musicNames ?? []).map(tidy).filter(Boolean);
    const songId = v.platformIds?.apple?.[0];
    return [
      {
        title:
          aliases.find((a: string) => norm(a) === norm(title)) ||
          aliases[0] ||
          "",
        aliases,
        artist: v.artists?.join(" / ") || "",
        album: tidy(v.albums?.[0]),
        songId: songId ? String(songId) : undefined,
        raw,
        provider: "AMLL · TTML",
      },
    ];
  });
}
async function synced(title: string, artist: string): Promise<Result[]> {
  const list = await json(
    "https://lrclib.net/api/search?track_name=" +
      q(title) +
      (artist ? "&artist_name=" + q(artist) : ""),
  );
  return list
    .slice(0, 14)
    .filter((v: any) => v.syncedLyrics)
    .map((v: any) => ({
      title: tidy(v.trackName),
      artist: tidy(v.artistName),
      album: tidy(v.albumName),
      duration: Number(v.duration) || undefined,
      text: v.syncedLyrics,
      provider: "LRCLIB · LRC",
    }));
}
function score(t: Track, r: Result) {
  const d = delta(t, r);
  return (
    (exactTitle(t, r) ? 200 : 0) +
    (t.artist && sameArtist(t.artist, r.artist) ? 120 : 0) +
    (t.album && cleanAlbum(t.album) === cleanAlbum(r.album) ? 65 : 0) +
    (Number.isFinite(d) ? (d <= 2 ? 50 : -Math.min(90, d * 2)) : 0) +
    (r.localLyrics ? 45 : r.raw ? 38 : r.text ? 20 : 0) +
    (r.art || r.localCover ? 12 : 0) +
    (r.album ? 4 : 0) -
    (/\blive\b|现场|現場|翻唱|伴奏|remix|翻自|演唱会|演唱會/i.test(
      r.album + r.title,
    ) && !/live|现场|現場|翻唱|伴奏|remix/i.test(t.title + t.album)
      ? 28
      : 0)
  );
}
const hasWords = (r: Result) => !!(r.raw || r.file || r.localLyrics || r.text);
function bundle(t: Track, hits: Result[]) {
  const songs: Result[] = [];
  // A title search can return other tracks on the same album. Only artwork
  // belongs to the whole album; never take another song's duration or lyrics.
  for (const item of hits
    .filter((v) => v.title && v.artist)
    .sort((a, b) => score(t, b) - score(t, a))) {
    const group = songs.find((r) => compatible(r, item));
    if (!group) {
      songs.push({ ...item, fallback: [] });
      continue;
    }
    group.art ||= item.art;
    group.localCover ||= item.localCover;
    group.album ||= item.album;
    group.duration ||= item.duration;
    group.songId ||= item.songId;
    if (hasWords(item)) group.fallback!.push(item);
  }
  for (const item of songs) {
    if (item.album && !item.art)
      item.art = hits.find(
        (v) =>
          v.art &&
          cleanAlbum(v.album) === cleanAlbum(item.album) &&
          sameArtist(v.artist, item.artist),
      )?.art;
    if (!hasWords(item) && item.fallback?.length) {
      const w = item.fallback.shift()!;
      Object.assign(item, {
        raw: w.raw,
        text: w.text,
        localLyrics: w.localLyrics,
        provider: w.provider,
      });
    }
  }
  const name = norm(t.title);
  const related = songs.filter((r) =>
    titles(r).some(
      (v) =>
        v === name ||
        (v.startsWith(name) && /^[([【-]/.test(v.slice(name.length))),
    ),
  );
  return (related.length ? related : songs).sort(
    (a, b) => score(t, b) - score(t, a),
  );
}
export async function search(
  t: Track,
  manual = false,
  online = autoLookup(),
): Promise<Result[]> {
  if (emptyTitle(t.title)) throw Error("先填歌名");
  const title = t.title.trim().slice(0, 160),
    artist = t.artist.trim().slice(0, 120);
  const hits = metadata(t);
  if (!online) return bundle(t, hits);
  const tasks = [catalog("cn", title, artist)];
  if (manual || missing(t.media.lyrics))
    tasks.push(timed(title), synced(title, artist));
  const replies = await Promise.allSettled(tasks);
  for (const r of replies) if (r.status === "fulfilled") hits.push(...r.value);
  const matchArt = () =>
    hits.some(
      (v) =>
        v.art &&
        exactTitle(t, v) &&
        (!artist || sameArtist(artist, v.artist)) &&
        (!t.album || cleanAlbum(v.album) === cleanAlbum(t.album)),
    );
  if (!matchArt() && autoLookup()) {
    const lookupArtist =
      artist ||
      hits.find((r) => exactTitle(t, r) && r.raw)?.artist.split(" / ")[0] ||
      "";
    for (const region of ["hk", "tw", "us"]) {
      if (!autoLookup()) break;
      const extra = await catalog(
        region,
        title,
        region === "hk" ? "" : lookupArtist,
      ).catch(() => []);
      hits.push(...extra);
      if (matchArt()) break;
    }
  }
  if (!hits.length && replies.every((r) => r.status === "rejected"))
    throw Error("连接失败");
  return bundle(t, hits);
}
export async function preview(r: Result): Promise<Result> {
  if (!hasWords(r) || r.preview) return r;
  const file =
    r.file ??
    (r.localLyrics
      ? await assetFile(r.localLyrics)
      : new File(
          [r.text || (await text(r.raw!))],
          r.raw ? "lyrics.ttml" : "lyrics.lrc",
        ));
  const lines = lyrics(await file.text(), file.name);
  const main = lines.filter((l) => !l.isBG);
  const last = main.at(-1);
  if (!last) throw Error("歌词无效");
  const end = (last.endTime < 59999999 ? last.endTime : last.startTime) / 1000;
  const word = main.some(
    (l) => l.words.length > 1 && l.words.some((w) => w.endTime > w.startTime),
  );
  const quality =
    (word ? 10 : 0) +
    (lines.some((l) => l.isBG) ? 2 : 0) +
    (lines.some((l) => l.isDuet) ? 2 : 0) +
    (r.raw ? 1 : 0);
  return {
    ...r,
    file,
    end,
    quality,
    preview: main
      .slice(0, 4)
      .map((l) => words(l))
      .join(" / "),
  };
}
const fields = ["artist", "album", "lyrics", "cover"] as const;
export function protect(t: Track, field: MatchField) {
  return (
    t.matched && {
      ...t.matched,
      fields: t.matched.fields.filter((v) => v !== field),
    }
  );
}
export function editable(t: Track) {
  const clean = clone(t);
  for (const key of t.matched?.fields ?? []) {
    if (key === "artist" || key === "album") clean[key] = "";
    else {
      delete clean.paths[key];
      delete clean.media[key];
      if (key === "lyrics") delete clean.source;
    }
  }
  delete clean.matched;
  return clean;
}
async function art(hit: Result) {
  if (hit.localCover)
    return {
      ...(await readMedia("cover", await assetFile(hit.localCover))),
      asset: hit.localCover,
    };
  if (
    hit.art &&
    /^https:\/\/[\w.-]+\.mzstatic\.com\//.test(hit.art) &&
    autoLookup()
  ) {
    const data = await bytes(hit.art).catch(() =>
      bytes(hit.art!.replace("1000x1000", "600x600")),
    );
    return readMedia("cover", picture(data, "image/jpeg"));
  }
}
export async function fill(t: Track, hit: Result, manual = false) {
  const out = clone(t),
    duration = t.media.audio?.duration ?? hit.duration;
  const covers = missing(out.media.cover)
    ? art(hit).catch(() => undefined)
    : undefined;
  if (!out.artist.trim()) out.artist = hit.artist;
  if (!out.album.trim()) out.album = hit.album;
  if (missing(out.media.lyrics)) {
    const variants = [hit, ...(hit.fallback ?? [])]
      .filter(hasWords)
      .slice(0, 5);
    const options = (
      await Promise.all(variants.map((v) => preview(v).catch(() => undefined)))
    ).filter((v): v is Result => !!v);
    const best = options
      .filter(
        (v) =>
          manual ||
          !duration ||
          (v.end! <= duration + 1 &&
            (!v.duration || Math.abs(duration - v.duration) <= 2)),
      )
      .sort((a, b) => b.quality! - a.quality!)[0];
    if (best?.file) {
      put(out, "lyrics", {
        ...(await readMedia("lyrics", best.file)),
        asset: best.localLyrics,
      });
      out.source = best.provider;
    }
  }
  const image = await covers;
  if (image) put(out, "cover", image);
  const changed = fields.filter((key) =>
    key === "artist" || key === "album"
      ? out[key] !== t[key]
      : out.media[key] !== t.media[key],
  );
  if (!changed.length) return;
  out.matched = {
    title: t.title,
    fields: [...new Set([...(t.matched?.fields ?? []), ...changed])],
    duration: hit.duration,
  };
  return out;
}
export function bestMatch(t: Track, hits: Result[]) {
  return hits.find(
    (r) =>
      exactTitle(t, r) &&
      (!t.artist.trim() || sameArtist(t.artist, r.artist)) &&
      (!t.album.trim() ||
        !r.album ||
        cleanAlbum(r.album) === cleanAlbum(t.album)) &&
      (!Number.isFinite(delta(t, r)) || delta(t, r) <= 2),
  );
}
export const hasLyrics = hasWords;
