import { readFileSync as read, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const licenses = [
  "Stage Lyrics · AGPL-3.0-only · https://github.com/overblue026/stage-lyrics",
  read("LICENSE", "utf8"),
  "AMLL 0.7.2 is adapted by the build for per-player emphasis and frame stepping. See vite.config.ts.",
  "Android includes Kotlin stdlib, copyright JetBrains s.r.o. and Kotlin Programming Language contributors. Apache License 2.0, https://github.com/JetBrains/kotlin.",
  read("docs/APACHE-2.0.txt", "utf8"),
];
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
for (const file of [
  "README.md",
  "LICENSE",
  "licenses/ffmpeg/COPYING.LGPLv2.1",
  "licenses/ffmpeg/LICENSE.md",
  "src/bridge.c",
])
  licenses.push(read("node_modules/@mediabunny/aac-encoder/" + file, "utf8"));
writeFileSync(
  join(process.env.STAGE_DIST || "dist", "NOTICE.txt"),
  licenses.join("\n\n------------------\n\n"),
);
