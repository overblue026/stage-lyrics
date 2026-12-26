const { app } = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const idPattern = /^[a-f0-9]{64}$/;
async function library(d) {
  const root = path.join(app.getPath("userData"), "Library");
  await fs.mkdir(root, { recursive: true });
  const dest = path.join(root, "shows.json"),
    backup = dest + ".prev";
  if (d.act === "load") {
    return fs.readFile(d.previous ? backup : dest, "utf8").catch((e) => {
      if (e.code !== "ENOENT") throw e;
      return null;
    });
  }
  if (d.act === "save") {
    const temp = dest + "." + randomUUID();
    await fs.writeFile(temp, d.text, { flush: true, flag: "wx" });
    if (!d.recover)
      await fs.copyFile(dest, backup).catch((e) => {
        if (e.code !== "ENOENT") throw e;
      });
    await fs.rename(temp, dest);
    return;
  }
  if (d.act === "prune") {
    let bytes = 0;
    const used = new Set(d.keep);
    for (const id of await fs.readdir(root))
      if (idPattern.test(id) && !used.has(id)) {
        const file = path.join(root, id);
        bytes += (await fs.stat(file)).size;
        await fs.unlink(file);
      }
    return bytes;
  }
  if (!idPattern.test(d.id)) throw Error("无效素材");
  const file = path.join(root, d.id),
    temp = file + ".part";
  if (d.act === "has")
    return fs.stat(file).then(
      (r) => r.size === d.size,
      () => false,
    );
  if (d.act === "read") {
    const f = await fs.open(file, "r");
    try {
      const b = Buffer.alloc(1024 * 1024);
      return b.subarray(0, (await f.read(b, 0, b.length, d.pos)).bytesRead);
    } finally {
      await f.close();
    }
  }
  if (d.act === "put") {
    if (d.pos === 0) await fs.writeFile(temp, d.bytes);
    else {
      if ((await fs.stat(temp)).size !== d.pos) throw Error("素材写入顺序错误");
      await fs.appendFile(temp, d.bytes);
    }
    if (d.last) await fs.rename(temp, file);
    return;
  }
  throw Error("未知曲库操作");
}
const hosts = new Set([
  "api.amllhub.bikonoo.com",
  "lrclib.net",
  "itunes.apple.com",
]);
async function lookup(address) {
  const signal = AbortSignal.timeout(10000);
  for (let i = 0; i < 5; i++) {
    const u = new URL(address);
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.port ||
      !(hosts.has(u.hostname) || /^([\w-]+\.)+mzstatic\.com$/.test(u.hostname))
    )
      throw Error("不允许的曲库地址");
    const res = await fetch(u, {
      redirect: "manual",
      signal,
      headers: {
        "User-Agent":
          "StageLyrics/2.1 (https://github.com/overblue026/stage-lyrics)",
      },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      address = new URL(res.headers.get("location"), u).href;
      continue;
    }
    if (!res.ok) throw Error("查询失败 " + res.status);
    const blocks = [];
    let n = 0;
    for await (const block of res.body) {
      if ((n += block.byteLength) > 12 * 1024 * 1024)
        throw Error("曲库响应过大");
      blocks.push(block);
    }
    return Buffer.concat(blocks);
  }
  throw Error("曲库重定向次数过多");
}
module.exports = { library, lookup };
