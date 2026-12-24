import {
  readFileSync as read,
  readdirSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { zipSync, unzipSync } from "fflate";
import { join } from "node:path";

// Write a new archive only. Never overwrite the operator's unpacked performance folder.
const data = {};
function add(path, b) {
  data["Stage Lyrics/" + path] = typeof b === "string" ? Buffer.from(b) : b;
}
function include(dir) {
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, f.name);
    if (f.isDirectory()) {
      if (!f.name.startsWith("run-")) include(path);
    } else add("源码/" + path.replaceAll("\\", "/"), read(path));
  }
}
const songs = JSON.parse(read("src/catalog.json", "utf8"));
const tracks = songs.map(({ id, title, artist, album }) => {
  const cover = title + "/cover.jpg",
    lyrics = title + "/lyrics.ttml";
  add("演出素材/" + cover, read("src/assets/" + id + ".jpg"));
  add("演出素材/" + lyrics, read("src/assets/" + id + ".ttml"));
  return {
    id,
    title,
    artist,
    album,
    folder: title,
    paths: { cover, lyrics },
    options: {},
  };
});
const config = { version: 1, selected: tracks[0].id, defaults: {}, tracks };
add("演出素材/playlist.json", JSON.stringify(config, null, 2));
add("打开播放器.html", read("dist/index.html"));
add("使用说明.html", read("guide.html"));
include("src");
include("test");
include("docs");
for (const file of [
  "index.html",
  "guide.html",
  "package.mjs",
  "vite.config.ts",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "README.md",
  "README.en.md",
  "LICENSE",
  ".gitignore",
]) {
  add("源码/" + file, read(file));
}
const licenses = [];
for (const [name, pkg] of Object.entries(
  JSON.parse(read("package-lock.json", "utf8")).packages,
)) {
  if (!name || pkg.dev || pkg.optional) continue;
  const file = readdirSync(name).find((f) => /^licen[cs]e(\.|$)/i.test(f));
  licenses.push(
    name.slice(13) +
      " " +
      pkg.version +
      " · " +
      pkg.license +
      "\n" +
      (file ? read(join(name, file), "utf8") : ""),
  );
}
// Include FFmpeg LGPL notice, source reference and rebuild instructions for the AAC worker.
const encoder = "node_modules/@mediabunny/aac-encoder/";
for (const path of [
  "README.md",
  "LICENSE",
  "licenses/ffmpeg/COPYING.LGPLv2.1",
  "licenses/ffmpeg/LICENSE.md",
  "src/bridge.c",
]) {
  add("源码/third-party/aac-encoder/" + path, read(encoder + path));
}
add("第三方许可.txt", licenses.join("\n\n------------------\n\n"));
const zip = zipSync(data, { level: 6 });
const unpacked = unzipSync(zip);
for (const key in data)
  if (!Buffer.from(unpacked[key]).equals(data[key]))
    throw Error("Archive check failed " + key);
mkdirSync("release", { recursive: true });
writeFileSync("release/Stage-Lyrics.zip", zip);
console.log(
  "Verified " + Object.keys(data).length + " files in release/Stage-Lyrics.zip",
);
