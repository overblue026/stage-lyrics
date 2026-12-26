import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { call, native, ios, mobile, to64, bytesFromBridge } from "./native";
import {
  type Track,
  type Slot,
  type Media,
  type Asset,
  type Show,
  type List,
  type Kind,
  initial,
  blank,
  defaults,
  decode,
  describe,
  readMedia,
  dispose,
} from "./library";

type Stored = {
  name: string;
  list: List;
  files: Record<string, Partial<Record<Slot, Asset>>>;
};
type Index = { active: string; shows: Record<string, Stored> };
const invoke = (act: string, d: object = {}) => call("library", { act, ...d });
const keys = (m: Track["media"]) => Object.keys(m) as Slot[];
const step = mobile ? 384 * 1024 : 1024 * 1024;
const chunks = async (
  file: File,
  run: (bytes: Uint8Array, pos: number) => Promise<void>,
) => {
  for (let pos = 0; pos < file.size; pos += step)
    await run(
      new Uint8Array(await file.slice(pos, pos + step).arrayBuffer()),
      pos,
    );
};
const pending = new WeakMap<File, Promise<Asset>>();
async function thumbnail(url: string) {
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = c.height = 80;
    const side = Math.min(img.width, img.height);
    c.getContext("2d")!.drawImage(
      img,
      (img.width - side) / 2,
      (img.height - side) / 2,
      side,
      side,
      0,
      0,
      80,
      80,
    );
    return c.toDataURL("image/jpeg", 0.72);
  } catch {
    return undefined;
  }
}
async function copy(file: File, m: Media, cover: boolean) {
  const digest = sha256.create();
  await chunks(file, async (b) => {
    digest.update(b);
  });
  const id = bytesToHex(digest.digest());
  if (!(await invoke("has", { id, size: file.size }))) {
    await chunks(file, async (b, pos) => {
      await invoke("put", {
        id,
        pos,
        bytes: mobile ? to64(b) : b,
        last: pos + b.length === file.size,
      });
    });
  }
  return {
    id,
    name: file.name,
    mime: file.type,
    size: file.size,
    duration: m.duration,
    thumb: cover && m.url ? await thumbnail(m.url) : undefined,
  };
}
async function storeFile(m: Media, cover: boolean) {
  if (m.asset) return m.asset;
  if (!m.file) return;
  let job = pending.get(m.file);
  if (!job) {
    job = copy(m.file, m, cover);
    pending.set(m.file, job);
  }
  try {
    return (m.asset = await job);
  } catch (e) {
    pending.delete(m.file);
    throw e;
  }
}
export async function assetFile(a: Asset) {
  const blocks: BlobPart[] = [];
  for (let pos = 0; pos < a.size;) {
    const b = bytesFromBridge(await invoke("read", { id: a.id, pos }));
    if (!b.length || pos + b.length > a.size) throw Error("素材读取不完整");
    blocks.push(b);
    pos += b.length;
  }
  return new File(blocks, a.name, { type: a.mime });
}
export function unloaded(t: Track) {
  return Object.values(t.media).some((m) => m?.asset && !m.file && !m.error);
}
export async function materialize(t: Track) {
  const media = { ...t.media };
  for (const key of keys(media)) {
    const m = media[key]!,
      a = m.asset;
    if (!a || m.file) continue;
    const k = t.cues?.find((v) => v.id === key)?.kind ?? (key as Kind);
    try {
      media[key] = {
        ...(await readMedia(k, await assetFile(a))),
        asset: a,
        pending: m.pending,
      };
    } catch {
      media[key] = { asset: a, error: "素材不可用 · " + a.name };
    }
  }
  return { ...t, media };
}
function light(t: Track) {
  const media = { ...t.media };
  for (const key of keys(media)) {
    const m = media[key]!;
    if (m.asset && m.file) {
      dispose(m);
      media[key] = {
        asset: m.asset,
        duration: m.duration,
        url: m.asset.thumb,
        pending: m.pending,
      };
    }
  }
  return { ...t, media };
}
export async function switchTrack(show: Show, to: string) {
  const tracks = [...show.tracks],
    i = tracks.findIndex((t) => t.id === to);
  if (i < 0) throw Error("找不到歌曲");
  tracks[i] = await materialize(tracks[i]);
  return {
    ...show,
    tracks: tracks.map((t, n) => (i === n ? t : light(t))),
    selected: to,
  };
}

export class Vault {
  available = native && (!ios || !!window.__stageIOS?.library);
  index: Index = { active: "", shows: {} };
  warning = "";
  restored = false;
  private recover = false;
  private queue = Promise.resolve();
  private enqueue<T>(task: () => Promise<T>) {
    const promise = this.queue.then(task);
    this.queue = promise.then(
      () => {},
      () => {},
    );
    return promise;
  }
  async start(): Promise<Show> {
    if (this.available) {
      let failed = false;
      for (const previous of [false, true]) {
        try {
          const raw = await invoke("load", { previous });
          if (!raw) continue;
          const parsed = JSON.parse(raw) as Index;
          if (!parsed.shows[parsed.active]) throw Error("无当前曲单");
          this.index = parsed;
          const show = await this.open(parsed.active);
          this.restored = true;
          this.recover = previous;
          if (previous) this.warning = "已从上次备份恢复曲单";
          return show;
        } catch {
          failed = true;
        }
      }
      if (failed) {
        this.warning =
          "无法读取本地曲单，已停止自动保存以保护原数据。请导出备份。";
        this.available = false;
        this.index = { active: "", shows: {} };
      }
    }
    return { ...initial(), uid: crypto.randomUUID(), name: "我的演出" };
  }
  async open(uid: string) {
    const { list, name, files } = this.index.shows[uid];
    const data = decode(JSON.stringify(list));
    const built = initial().tracks;
    const tracks = data.tracks.map((t) => {
      const media: Track["media"] = {};
      const original = built.find((b) => b.id === t.id);
      for (const k of Object.keys(t.paths) as Slot[]) {
        const asset = files[t.id]?.[k];
        if (asset)
          media[k] = { asset, duration: asset.duration, url: asset.thumb };
        else if (original && original.paths[k] === t.paths[k])
          media[k] = original.media[k];
        else media[k] = { error: "缺少素材 · " + t.paths[k] };
      }
      return { ...t, media };
    });
    return switchTrack({ ...data, name, uid, tracks }, data.selected);
  }
  async save(show: Show, remove?: string) {
    if (!this.available || !show.uid) return;
    const uid = show.uid;
    return this.enqueue(async () => {
      const entries: Stored["files"] = Object.create(null);
      for (const t of show.tracks) {
        const record: Stored["files"][string] = {};
        entries[t.id] = record;
        for (const key of keys(t.media)) {
          const a = await storeFile(t.media[key]!, key === "cover");
          if (a) record[key] = a;
        }
      }
      const entry = {
        name: show.name || "我的演出",
        list: describe(show),
        files: entries,
      };
      const next = {
        active: uid,
        shows: { ...this.index.shows, [uid]: entry },
      };
      if (remove && remove !== uid) delete next.shows[remove];
      await invoke("save", {
        text: JSON.stringify(next),
        recover: this.recover,
      });
      this.index = next;
      this.recover = false;
    });
  }
  async prune() {
    return this.enqueue(async () => {
      const keep = new Set<string>();
      for (const s of Object.values(this.index.shows))
        for (const track of Object.values(s.files))
          for (const a of Object.values(track)) if (a) keep.add(a.id);
      // Rotate the recovery copy too before deleting unreferenced blobs.
      await invoke("save", { text: JSON.stringify(this.index) });
      return Number(await invoke("prune", { keep: [...keep] }));
    });
  }
  async manage(show: Show, op: string, value: string): Promise<Show> {
    await this.save(show);
    if (op === "clean") return show;
    let next: Show;
    if (op === "open") next = await this.open(value);
    else if (op === "rename") next = { ...show, name: value };
    else if (op === "copy")
      next = {
        ...show,
        dir: undefined,
        base: undefined,
        name: value,
        uid: crypto.randomUUID(),
      };
    else if (op === "delete") {
      const id =
        value !== show.uid
          ? show.uid
          : Object.keys(this.index.shows).find((k) => k !== value);
      if (!id) throw Error("请保留至少一套曲单");
      next = id === show.uid ? show : await this.open(id);
    } else {
      const t = blank("新曲目 1");
      next = {
        version: 1,
        uid: crypto.randomUUID(),
        name: value,
        selected: t.id,
        tracks: [t],
        defaults: { ...defaults },
      };
    }
    await this.save(next, op === "delete" ? value : undefined);
    return next;
  }
}
export const library = new Vault();
