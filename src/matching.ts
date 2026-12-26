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
};
const norm = (v: string) =>
  v
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s·•]/g, "");
const emptyTitle = (v: string) => !v.trim() || /^新曲目 [0-9]+$/.test(v);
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
function exact(t: Track, r: Result) {
  return (
    !!t.artist.trim() &&
    norm(t.title) === norm(r.title) &&
    norm(t.artist) === norm(r.artist) &&
    (!t.album.trim() || !r.album || norm(t.album) === norm(r.album))
  );
}
export const delta = (t: Track, r: Result) =>
  Math.abs((r.duration ?? Infinity) - (t.media.audio?.duration ?? 0));
export async function search(t: Track, manual = false): Promise<Result[]> {
  if (emptyTitle(t.title)) throw Error("请先填写歌名");
  const title = q(t.title.trim().slice(0, 160)),
    artist = q(t.artist.trim().slice(0, 120));
  const tasks: Promise<Result[]>[] = [];
  if (manual || missing(t.media.lyrics)) {
    tasks.push(
      json(api + "search?field=song&limit=8&q=" + title).then((r) =>
        r.data.hits.flatMap((v: any) => {
          const id = v.platformIds?.ncm?.[0];
          const raw = /^[\w.-]+\.ttml$/i.test(v.rawLyricFile)
            ? api + "lyrics/raw-lyrics/" + q(v.rawLyricFile)
            : /^\d+$/.test(id)
              ? api + "lyrics/ncm-lyrics/" + id + ".ttml"
              : null;
          if (!raw) return [];
          return [
            {
              title: tidy(v.musicNames?.[0]),
              artist: v.artists?.join(" / ") || "",
              album: tidy(v.albums?.[0]),
              raw,
              provider: "AMLL · TTML",
            },
          ];
        }),
      ),
    );
    tasks.push(
      json(
        "https://lrclib.net/api/search?track_name=" +
          title +
          (artist ? "&artist_name=" + artist : ""),
      ).then((r) =>
        r
          .slice(0, 12)
          .filter((v: any) => v.syncedLyrics)
          .map((v: any) => ({
            title: tidy(v.trackName),
            artist: tidy(v.artistName),
            album: tidy(v.albumName),
            duration: Number(v.duration) || undefined,
            text: v.syncedLyrics,
            provider: "LRCLIB · LRC",
          })),
      ),
    );
  }
  if (manual || missing(t.media.cover) || !t.artist || !t.album) {
    tasks.push(
      json(
        "https://itunes.apple.com/search?country=cn&entity=song&limit=8&term=" +
          title +
          "%20" +
          artist,
      ).then((r) =>
        r.results.map((v: any) => ({
          title: tidy(v.trackName),
          artist: tidy(v.artistName),
          album: tidy(v.collectionName),
          duration: v.trackTimeMillis / 1000 || undefined,
          art: tidy(v.artworkUrl100).replace("100x100", "1000x1000"),
          provider: "iTunes · 专辑",
        })),
      ),
    );
  }
  const replies = await Promise.allSettled(tasks);
  if (tasks.length && replies.every((r) => r.status === "rejected"))
    throw Error("暂时无法连接曲库，可继续离线使用");
  const hits = replies
    .flatMap((r) => (r.status === "fulfilled" ? r.value : []))
    .filter((r) => r.title);
  return hits.sort(
    (a, b) =>
      Number(exact(t, b)) - Number(exact(t, a)) || delta(t, a) - delta(t, b),
  );
}
export async function preview(r: Result) {
  if ((!r.text && !r.raw) || r.file) return r;
  const raw = r.text || (await text(r.raw!));
  const name = r.raw ? "lyrics.ttml" : "lyrics.lrc";
  const lines = lyrics(raw, name);
  const last = lines.at(-1)!;
  return {
    ...r,
    file: new File([raw], name),
    preview: lines
      .filter((l) => !l.isBG)
      .slice(0, 4)
      .map((l) => words(l))
      .join(" / "),
    duration:
      r.duration ||
      (last.endTime < 86400000 ? last.endTime / 1000 : last.startTime / 1000),
  };
}
export async function fill(t: Track, results: Result[], manual = false) {
  const out = clone(t);
  for (const hit of results) {
    if (!out.artist.trim()) out.artist = hit.artist;
    if (!out.album.trim()) out.album = hit.album;
    if (emptyTitle(out.title)) out.title = hit.title;
    if (missing(out.media.lyrics) && (hit.raw || hit.text)) {
      const r = await preview(hit);
      if (
        r.file &&
        (manual ||
          !hit.raw ||
          (r.duration! <= (t.media.audio?.duration ?? 0) + 1 &&
            r.duration! >= (t.media.audio?.duration ?? 0) - 18))
      ) {
        put(out, "lyrics", await readMedia("lyrics", r.file));
        out.source = hit.provider;
      }
    }
    if (
      missing(out.media.cover) &&
      hit.art &&
      /^https:\/\/[\w.-]+\.mzstatic\.com\//.test(hit.art)
    ) {
      const art = await bytes(hit.art);
      put(out, "cover", await readMedia("cover", picture(art, "image/jpeg")));
    }
  }
  return out;
}
export async function automatic(t: Track) {
  if (
    !autoLookup() ||
    !incomplete(t) ||
    !t.media.audio?.duration ||
    emptyTitle(t.title)
  )
    return;
  const hits = await search(t);
  const near = hits.filter(
    (r) => norm(r.title) === norm(t.title) && delta(t, r) <= 2 && r.artist,
  );
  const artist =
    t.artist.trim() ||
    (new Set(near.map((r) => norm(r.artist))).size === 1 ? near[0].artist : "");
  if (!artist) return;
  const matches = hits.filter((r) => exact({ ...t, artist }, r));
  const close = matches.filter((r) => delta(t, r) <= 2);
  const arts = close.filter((r) => r.art),
    lines = close.filter((r) => r.text),
    words = matches.filter((r) => r.raw);
  // Unknown-duration TTML needs independent corroboration before automatic use.
  const picks: Result[] = [];
  if (
    words.length === 1 &&
    close.length &&
    lines.length <= 1 &&
    arts.length <= 1
  )
    picks.push(words[0]);
  if (lines.length === 1) picks.push(lines[0]);
  if (arts.length === 1) picks.push(arts[0]);
  if (picks.length && autoLookup()) {
    let next = t;
    for (const pick of picks)
      try {
        next = await fill(next, [pick]);
      } catch {
        /* a failed provider never blocks another */
      }
    return next;
  }
}
