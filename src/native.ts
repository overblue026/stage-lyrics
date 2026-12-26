type Reply = (value: unknown) => void;
declare global {
  interface Window {
    stageHost?: { invoke: (name: string, data: any) => Promise<any> };
    __stageIOS?: {
      library?: boolean;
      route: string;
      invoke: (name: string, data: any) => Promise<any>;
    };
    StageAndroid?: {
      request: (id: number, name: string, json: string) => void;
    };
    __stageReply?: (id: number, success: boolean, value: any) => void;
    __stageBack?: () => void;
  }
}
let id = 0;
export const ios = !!window.__stageIOS;
export const mobile = !!window.StageAndroid || ios;
if (ios && !window.__stageIOS?.route)
  document.documentElement.classList.add("ios");
export const native = !!window.stageHost || mobile;
const callbacks = new Map<number, { resolve: Reply; reject: Reply }>();
window.__stageReply = (id, ok, data) => {
  const done = callbacks.get(id);
  callbacks.delete(id);
  if (!ok) done?.reject(new Error(data));
  else done?.resolve(data);
};
export async function call<T = any>(name: string, data: any = {}): Promise<T> {
  if (window.__stageIOS) return window.__stageIOS.invoke(name, data);
  if (window.stageHost) return window.stageHost.invoke(name, data);
  if (!window.StageAndroid) throw Error("请使用 Stage Lyrics 客户端");
  return new Promise<T>((resolve, reject) => {
    const next = ++id;
    callbacks.set(next, { resolve: resolve as Reply, reject });
    window.StageAndroid!.request(next, name, JSON.stringify(data));
  });
}
export function to64(d: Uint8Array) {
  let text = "";
  for (let n = 0; n < d.length; n += 16384)
    text += String.fromCharCode(...d.subarray(n, n + 16384));
  return btoa(text);
}
function handle(root: string, path: string[], name: string): any {
  const get = async (
    child: string,
    kind: string,
    opts?: { create?: boolean },
  ) => {
    const route = [...path, child];
    const info = await call("stat", {
      root,
      path: route,
      kind,
      create: !!opts?.create,
    });
    if (!info) throw new DOMException("找不到文件", "NotFoundError");
    if (kind === "directory") return handle(root, route, child);
    return {
      name: child,
      kind,
      getFile: async () => {
        const blobs: BlobPart[] = [];
        for (let pos = 0; pos < info.size;) {
          const r = await call("read", { root, path: route, pos });
          const part: Uint8Array<ArrayBuffer> =
            typeof r === "string"
              ? Uint8Array.from(atob(r), (c) => c.charCodeAt(0))
              : r;
          if (!part.length) throw Error("素材读取中断");
          blobs.push(part);
          pos += part.byteLength;
        }
        return new File(blobs, child, { type: info.mime || "" });
      },
      createWritable: async () => {
        const output = await call("writing", { root, path: route });
        return {
          write: async (data: string | Blob) => {
            const blob = typeof data === "string" ? new Blob([data]) : data;
            for (let pos = 0; pos < blob.size; pos += 512 * 1024) {
              const bytes = new Uint8Array(
                await blob.slice(pos, pos + 512 * 1024).arrayBuffer(),
              );
              await call("append", {
                output,
                pos,
                data: mobile ? to64(bytes) : bytes,
              });
            }
          },
          close: () => call("commit", { output }),
          abort: () => call("discard", { output }),
        };
      },
    };
  };
  return {
    name,
    kind: "directory",
    requestPermission: async () => "granted",
    getDirectoryHandle: (n: string, o: any) => get(n, "directory", o),
    getFileHandle: (n: string, o: any) => get(n, "file", o),
    async *values() {
      for (const info of await call("list", { root, path }))
        yield info.kind === "directory"
          ? handle(root, [...path, info.name], info.name)
          : info;
    },
  };
}
export async function directory() {
  const folder = await call("folder");
  if (!folder) throw new DOMException("取消", "AbortError");
  return handle(folder.root, [], folder.name) as FileSystemDirectoryHandle;
}
export async function exportConfig(text: string) {
  await call("config", { text });
}

export async function photos(
  mode: "image" | "video" | "mixed",
  multiple = false,
): Promise<File[]> {
  const out = await call("photos", { mode, multiple });
  if (!out?.folder) return [];
  const dir = handle(out.folder.root, [], out.folder.name);
  try {
    const files: File[] = [];
    for (const { path, name } of out.items) {
      const file = await (await dir.getFileHandle(path)).getFile();
      files.push(
        new File([file], name.replace(/[\\/:*?"<>|]/g, "_"), {
          type: file.type,
        }),
      );
    }
    return files;
  } finally {
    await call("releasePhotos", { root: out.folder.root });
  }
}
export function bytesFromBridge(
  data: string | Uint8Array,
): Uint8Array<ArrayBuffer> {
  return typeof data === "string"
    ? Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    : (data as Uint8Array<ArrayBuffer>);
}
