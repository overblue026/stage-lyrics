// The only runtime dependency at packaging time is the official Electron x64 zip.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { unzipSync, zipSync } from "fflate";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import "./notices.mjs";

const runtime = "electron-v45.8.2-win32-x64.zip";
const archive = process.env.ELECTRON_WINDOWS || join("native-out", runtime);
const dist = process.env.STAGE_DIST || "dist";
const release = process.env.STAGE_RELEASE || "release";
const folder = "Stage Lyrics/";
const target = join(release, "Stage-Lyrics-Windows-x64.zip");
mkdirSync(release, { recursive: true });
mkdirSync("native-out", { recursive: true });
if (!existsSync(archive))
  execFileSync("curl", [
    "--fail",
    "-L",
    "--retry",
    "3",
    "-o",
    archive,
    "https://github.com/electron/electron/releases/download/v45.8.2/" + runtime,
  ]);
const bytes = readFileSync(archive);
if (
  createHash("sha256").update(bytes).digest("hex") !==
  "995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3"
)
  throw Error("Electron runtime hash mismatch");
const entries = {};
for (const [key, value] of Object.entries(unzipSync(bytes))) {
  if (key.endsWith("/") || key === "resources/default_app.asar") continue;
  entries[folder + (key === "electron.exe" ? "Stage Lyrics.exe" : key)] = value;
}
const app = folder + "resources/app/";
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
entries[app + "package.json"] = Buffer.from(
  JSON.stringify({
    name: pkg.name,
    version: pkg.version,
    productName: "Stage Lyrics",
    main: "desktop/main.cjs",
  }),
);
for (const file of ["main", "preload", "files", "library"]) {
  const path = "desktop/" + file + ".cjs";
  entries[app + path] = readFileSync(path);
}
entries[app + "dist/index.html"] = readFileSync(join(dist, "index.html"));
entries[folder + "NOTICE.txt"] = readFileSync(join(dist, "NOTICE.txt"));
entries[folder + "使用说明.txt"] = Buffer.from(
  "\uFEFF" + readFileSync("docs/windows.txt", "utf8").replaceAll("\n", "\r\n"),
);
const output = zipSync(entries, { level: 5 });
writeFileSync(target, output);
console.log(target, output.length, "bytes");
