const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { dialog } = require("electron");
const roots = new Map(),
  writes = new Map();
function route({ root, path: parts }) {
  const dir = roots.get(root);
  if (
    !dir ||
    !Array.isArray(parts) ||
    parts.some(
      (n) =>
        typeof n !== "string" ||
        !n ||
        n === "." ||
        n === ".." ||
        /[\\/:*?"<>|\x00-\x1f]/.test(n) ||
        /[. ]$/.test(n),
    )
  )
    throw Error("无效的素材路径");
  return path.join(dir, ...parts);
}
async function checked(args) {
  const file = route(args);
  for (let i = 1; i <= args.path.length; i++) {
    const part = route({ ...args, path: args.path.slice(0, i) });
    try {
      if ((await fs.lstat(part)).isSymbolicLink())
        throw Error("不支持符号链接");
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
  }
  return file;
}
async function create(dest) {
  const output = randomUUID(),
    tmp = path.join(path.dirname(dest), ".stage-" + output + ".part");
  const handle = await fs.open(tmp, "wx");
  writes.set(output, { dest, tmp, handle });
  return { output, name: path.basename(dest) };
}
async function close(output, commit) {
  const w = writes.get(output);
  if (!w) return;
  await w.handle.close();
  if (commit) await fs.rename(w.tmp, w.dest);
  else await fs.rm(w.tmp, { force: true });
  writes.delete(output);
}
async function files(win, op, d) {
  switch (op) {
    case "folder": {
      const a = await dialog.showOpenDialog(win, {
        title: "选择演出文件夹",
        properties: ["openDirectory", "createDirectory"],
      });
      if (a.canceled) return null;
      const root = randomUUID();
      roots.set(root, await fs.realpath(a.filePaths[0]));
      return { root, name: path.basename(a.filePaths[0]) };
    }
    case "stat": {
      const file = await checked(d);
      try {
        const item = await fs.stat(file);
        if ((d.kind === "file") !== item.isFile())
          throw Error("目标类型不匹配");
        return { size: item.size };
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
        if (!d.create) return null;
        if (d.kind === "directory") await fs.mkdir(file);
        return { size: 0 };
      }
    }
    case "list":
      return (await fs.readdir(await checked(d), { withFileTypes: true }))
        .filter((x) => x.isDirectory() || x.isFile())
        .map((x) => ({
          kind: x.isDirectory() ? "directory" : "file",
          name: x.name,
        }));
    case "read": {
      const file = await fs.open(await checked(d), "r");
      try {
        const data = Buffer.alloc(2 ** 20);
        const { bytesRead } = await file.read(data, 0, data.length, d.pos);
        return data.subarray(0, bytesRead);
      } finally {
        await file.close();
      }
    }
    case "writing": {
      const file = await checked(d);
      if (
        !/\.(?:mp3|m4a|wav|flac|ogg|aac|opus|ttml|lrc|yrc|xml|eslrc|jpg|jpeg|png|webp|avif|gif|apng|mov|webm|mp4|m4v)$/i.test(
          file,
        ) &&
        path.basename(file) !== "playlist.json"
      )
        throw Error("不支持此素材");
      return (await create(file)).output;
    }
    case "config":
    case "destination": {
      const config = op === "config";
      const ext = config ? "json" : d.format === "webm" ? "webm" : "mp4";
      const a = await dialog.showSaveDialog(win, {
        defaultPath: config ? "playlist.json" : path.basename(d.name),
        filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
      });
      if (a.canceled) return null;
      if (config) {
        await fs.writeFile(a.filePath, d.text);
        return;
      }
      return create(a.filePath);
    }
    case "append": {
      const w = writes.get(d.output);
      if (!w) throw Error("输出文件已关闭");
      for (let pos = 0; pos < d.data.length;) {
        const { bytesWritten } = await w.handle.write(
          d.data,
          pos,
          d.data.length - pos,
          d.pos + pos,
        );
        if (!bytesWritten) throw Error("磁盘空间不足");
        pos += bytesWritten;
      }
      return;
    }
    case "commit":
    case "discard":
      return close(d.output, op === "commit");
    default:
      throw Error("未知操作");
  }
}
module.exports = {
  files,
  cleanup: () => Promise.all([...writes.keys()].map((id) => close(id, false))),
};
