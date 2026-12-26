// Run with the same Electron binary, display, GPU flags and clip on both revisions.
import { _electron as electron } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const dir = mkdtempSync(tmpdir() + "/stagebench-");
const e = process.env;
const clip = Number(e.CLIP || 0.2);
const app = await electron.launch({
  executablePath: e.STAGE_ELECTRON,
  args: [
    "--user-data-dir=" + dir + "/profile",
    "--disable-dev-shm-usage",
    ...(e.STAGE_SOFTWARE ? ["--disable-gpu", "--no-sandbox"] : []),
    resolve("desktop/main.cjs"),
  ],
});
try {
  const path = e.BENCH_SAVE || dir + "/clip.mp4";
  execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=960x540:rate=24:duration=1",
    "-c:v",
    "libvpx-vp9",
    "-deadline",
    "realtime",
    dir + "/loop.webm",
  ]);
  const p = await app.firstWindow();
  await p.locator(".art").waitFor();
  await app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = async () => ({ filePath: path, canceled: false });
  }, path);
  await p.evaluate(() => localStorage.setItem("stage21.diagnostics", "true"));
  const modal = p.locator("dialog.render-modal");
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  await p.keyboard.press("s");
  await click("背景");
  const rows = [];
  for (const bg of (e.SCENES || "flow,image,solid,video").split(",")) {
    await p.getByLabel("背景类型").selectOption(bg);
    if (bg === "video" || bg === "image") {
      await p
        .locator(
          'input[type=file][accept*="' +
            (bg === "video" ? ".webm" : ".jpg") +
            '"]',
        )
        .last()
        .setInputFiles(
          bg === "video"
            ? dir + "/loop.webm"
            : resolve("src/assets/afterglow.jpg"),
        );
      await p
        .locator(".toast")
        .getByText(/已载入/)
        .waitFor();
    }
    await click("导出视频");
    await click(e.PRECISE ? "精确逐帧" : "快速合成");
    await modal.getByLabel("起点（秒）").fill(clip >= 100 ? "0" : "79");
    await modal
      .getByLabel("终点（秒）")
      .fill(String((clip >= 100 ? 0 : 79) + clip));
    for (const res of (e.HEIGHTS || "1080,2160").split(",")) {
      await modal.getByLabel("分辨率").selectOption(res);
      for (const fps of (e.FPS || "30,60").split(",")) {
        await modal.getByLabel("帧率").selectOption(fps);
        const runs = [];
        for (let j = 0; j < Number(e.RUNS || 4); j++) {
          const start = Date.now();
          let peak = 0,
            checking = false;
          const monitor = setInterval(async () => {
            if (checking) return;
            checking = true;
            try {
              peak = Math.max(
                peak,
                await app.evaluate(({ app }) =>
                  Math.max(
                    ...app.getAppMetrics().map((a) => a.memory.workingSetSize),
                  ),
                ),
              );
            } finally {
              checking = false;
            }
          }, 200);
          try {
            await click("开始合成");
            await modal
              .locator(".render-error,.render-ok")
              .waitFor({ timeout: 1200000 });
          } finally {
            clearInterval(monitor);
          }
          const ms = Date.now() - start;
          assert.equal(
            await modal.locator(".render-error").count(),
            0,
            await modal.locator(".render-note").innerText(),
          );
          const frames = Number(
            execFileSync("ffprobe", [
              "-v",
              "error",
              "-select_streams",
              "v",
              "-show_entries",
              "stream=nb_frames",
              "-of",
              "csv=p=0",
              path,
            ]),
          );
          assert.equal(frames, Math.ceil(clip * Number(fps) - 1e-7));
          const stats = await p.evaluate(() => window.__stageStats);
          console.log(
            JSON.stringify({ bg, res, fps, j, ms, peak, frames, stats }),
          );
          if (j || e.RUNS === "1") runs.push({ ms, peak });
        }
        const median = (key) =>
          runs.map((r) => r[key]).sort((a, b) => a - b)[
            Math.floor(runs.length / 2)
          ];
        rows.push({ bg, res, fps, ms: median("ms"), peak: median("peak") });
      }
    }
    await click("关闭导出");
  }
  console.table(rows);
} finally {
  await app
    .evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().forEach((w) => w.destroy()),
    )
    .catch(() => {});
  await app.close();
  rmSync(dir, { recursive: true, force: true });
}
