import { call, ios, to64 } from "./native";

// WKWebView file origins need not share a BroadcastChannel. Relay only between
// app-owned views. Transfer the active files in bounded chunks and release
// old references when a track is replaced on the external screen.
export type StageChannel = {
  onmessage: ((event: { data: any }) => void) | null;
  postMessage: (data: any) => void;
  close: () => void;
};
declare global {
  interface Window {
    __stageRelay?: (key: string, message: string) => void;
  }
}
const receivers = new Map<string, (payload: any) => void>();
if (ios)
  window.__stageRelay = (key, payload) =>
    receivers.get(key)?.(JSON.parse(payload));

export function channel(key: string): StageChannel {
  if (!ios) return new BroadcastChannel(key) as StageChannel;
  const cached = new Map<number, File>();
  const parts = new Map<number, BlobPart[]>();
  const ids = new Map<File, number>();
  let latestSync: unknown;
  let sequence = 0,
    closed = false,
    chain = Promise.resolve();
  let ready = !!window.__stageIOS?.route;
  const send = async (data: any) => {
    if (closed) return;
    await call("relay", { key, body: JSON.stringify(data) });
  };
  async function transfer(data: any) {
    if (data.sync && data !== latestSync) return;
    if (!data.job) return send(data);
    const { track } = data.job;
    const media: any = {};
    const keep = new Set<File>();
    for (const [kind, value] of Object.entries(track.media) as [
      string,
      any,
    ][]) {
      if (!value || kind === "audio") continue;
      if (
        (kind === "video" || kind === "image") &&
        kind !== data.job.s.backdrop
      )
        continue;
      if (kind === "lyrics") {
        media[kind] = { lines: value.lines };
        continue;
      }
      if (!value.file) {
        media[kind] = value;
        continue;
      }
      const file: File = value.file;
      keep.add(file);
      let ref = ids.get(file);
      if (!ref) {
        ref = ++sequence;
        for (let p = 0; p < file.size; p += 384 * 1024) {
          if (closed) return;
          const bytes = new Uint8Array(
            await file.slice(p, p + 384 * 1024).arrayBuffer(),
          );
          await send({ part: ref, bytes: to64(bytes) });
        }
        await send({ finish: ref, name: file.name, type: file.type });
        ids.set(file, ref);
      }
      media[kind] = { ref, animated: value.animated };
    }
    for (const file of ids.keys()) if (!keep.has(file)) ids.delete(file);
    return send({ ...data, job: { ...data.job, track: { ...track, media } } });
  }
  const link: StageChannel = {
    onmessage: null,
    postMessage(data) {
      if (closed || !ready) return;
      if (data.sync) latestSync = data;
      chain = chain
        .then(() => transfer(data))
        .catch((e) => {
          if (!closed) link.onmessage?.({ data: { error: String(e) } });
        });
    },
    close() {
      closed = true;
      receivers.delete(key);
      parts.clear();
      cached.clear();
      ids.clear();
    },
  };
  receivers.set(key, (d) => {
    if (d.boot) ready = true;
    if (d.part) {
      const blobs = parts.get(d.part) ?? [];
      blobs.push(Uint8Array.from(atob(d.bytes), (c) => c.charCodeAt(0)));
      parts.set(d.part, blobs);
      return;
    }
    if (d.finish) {
      cached.set(
        d.finish,
        new File(parts.get(d.finish) ?? [], d.name, { type: d.type }),
      );
      parts.delete(d.finish);
      return;
    }
    if (d.job) {
      const active = new Set<number>();
      for (const x of Object.values(d.job.track.media) as any[]) {
        if (!x?.ref) continue;
        active.add(x.ref);
        x.file = cached.get(x.ref);
      }
      for (const ref of cached.keys()) if (!active.has(ref)) cached.delete(ref);
    }
    link.onmessage?.({ data: d });
  });
  return link;
}
