import { _electron as electron } from "playwright";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  rmSync,
  existsSync,
  readFileSync,
  readdirSync,
} from "node:fs";
import { resolve } from "node:path";

import assert from "node:assert/strict";

const dir = mkdtempSync(resolve("test/run-"));
const app = await electron.launch({
  executablePath: process.env.STAGE_ELECTRON || undefined,
  args: [
    "--user-data-dir=" + dir + "/profile",
    "--disable-dev-shm-usage",
    ...(process.env.STAGE_SOFTWARE ? ["--disable-gpu", "--no-sandbox"] : []),
    resolve("desktop/main.cjs"),
  ],
  timeout: 60000,
});
const errors = [],
  requests = [];
const ff = (...args) => execFileSync("ffmpeg", ["-v", "error", ...args]);
const probe = (file) =>
  JSON.parse(
    execFileSync("ffprobe", [
      "-v",
      "error",
      "-show_streams",
      "-show_format",
      "-of",
      "json",
      file,
    ]),
  );
const saveDir = process.env.EXPORT_CHECK ?? dir;
async function run() {
  try {
    const pulse = process.env.STAGE_DIAGNOSTIC_WAV;
    const source = pulse || dir + "/silent.wav";
    if (!pulse)
      ff("-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", "4", source);
    ff(
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=160x90:rate=10:duration=0.7",
      "-c:v",
      "libvpx-vp9",
      dir + "/loop.webm",
    );
    const p = await app.firstWindow();
    await p.locator(".art").waitFor();
    const saveTo = (path) =>
      app.evaluate(({ dialog }, path) => {
        dialog.showSaveDialog = async () => ({
          filePath: path,
          canceled: false,
        });
      }, path);
    await app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({
        filePaths: [dir],
        canceled: false,
      });
    }, dir);
    app.on("window", (w) => w.on("pageerror", (e) => errors.push(e.message)));
    p.setDefaultTimeout(30000);
    console.log(
      "Preload texture API",
      await p.evaluate(() => window.stageHost.textureAPI),
    );
    p.on("pageerror", (e) => {
      console.log(e.message);
      errors.push(e.message);
    });
    p.on("console", (e) => {
      if (e.type() === "error") console.log(e.text().slice(0, 380));
    });
    p.on("request", (r) => {
      if (/^https?:/.test(r.url())) requests.push(r.url());
    });

    const modal = p.locator("dialog.render-modal");
    const btn = (name, root = p) =>
      root.getByRole("button", { name, exact: true });
    const click = (name) => btn(name).click();
    const label = (name) => modal.getByLabel(name, { exact: false });
    const go = async (path) => {
      await saveTo(path);
      const start = Date.now();
      await click("开始合成");
      await modal
        .locator(".render-error,.render-ok")
        .waitFor({ timeout: 240000 });
      assert.equal(
        await modal.locator(".render-error").count(),
        0,
        await modal.locator(".render-note").innerText(),
      );
      const data = probe(path);
      console.log(
        path,
        data.format.duration,
        data.streams.map((v) => v.codec_name),
        Date.now() - start,
        "ms",
      );
      return data;
    };
    await p.keyboard.press("s");
    await click("布局");
    await click("编辑双区块画布");
    const editor = p.locator(".canvasEdit");
    await editor.getByLabel("画布比例").selectOption("16:9");
    await editor.getByText("内收", { exact: true }).click();
    await editor.getByText("歌词", { exact: true }).click();
    await editor.getByText("柔光", { exact: true }).click();
    await editor.getByLabel("不透明度").fill("94");
    await editor.getByTitle("撤销").click();
    await editor.getByTitle("重做").click();
    await p.waitForFunction(
      () => document.querySelector(".model .lyrics").innerText.length > 20,
    );
    assert.match(
      await editor.locator(".lyricGroup").getAttribute("style"),
      /drop-shadow/,
    );
    if (process.env.EXPORT_CHECK)
      await p.screenshot({ path: saveDir + "/editor.jpg", quality: 94 });
    await editor.getByText("应用", { exact: true }).click();
    await click("更多");
    await click("保存");
    await p
      .getByText(/已保存至/)
      .first()
      .waitFor();
    await click("打开文件夹");
    await p
      .getByText(/已载入 2 首歌曲/)
      .first()
      .waitFor();
    assert(readFileSync(dir + "/playlist.json", "utf8").includes("highlight"));
    await click("导出视频");
    assert.equal(await label("分辨率").inputValue(), "1080");
    await p.waitForTimeout(500);
    if (process.env.EXPORT_CHECK)
      await p.screenshot({ path: saveDir + "/export-ui.jpg", quality: 93 });
    assert.equal(
      await modal.locator(".canvasSummary strong").innerText(),
      "16:9",
    );
    await label("分辨率").selectOption(process.env.STAGE_HEIGHT || "480");
    await label("帧率").selectOption("60");
    await label("起点（秒）").fill("79");
    const length = Number(process.env.STAGE_LENGTH || 1.5);
    await label("终点（秒）").fill(String(79 + length));
    const file = saveDir + "/stage.mp4";
    // A moving background alone can make every frame unique. Verify the lyric
    // engine is playing and its word masks actually advance in the export window.
    const animated = app
      .waitForEvent("window")
      .then(async (stage) => {
        await stage.waitForFunction(() => window.__frameMs >= 650, undefined, {
          polling: 12,
          timeout: 45000,
        });
        const maskState = () => {
          const dom = document.querySelector(".lyrics .dom");
          const active = dom?.querySelector(
            '[class*="_gradientMask"] [class*="_lyricMainLineBright"]',
          );
          const masks =
            active
              ?.getAnimations({ subtree: true })
              .filter((a) => a.id.startsWith("fade-word-")) || [];
          return {
            playing: dom?.className.includes("_playing"),
            alpha: active
              ? getComputedStyle(active).getPropertyValue("--dark-mask-alpha")
              : "",
            time: window.__frameMs,
            mask: masks.map((a) => a.currentTime),
          };
        };
        const first = await stage.evaluate(maskState);
        await stage.waitForFunction((t) => window.__frameMs > t, first.time, {
          polling: 5,
        });
        return [first, await stage.evaluate(maskState)];
      })
      .catch((error) => {
        console.error(error.message.slice(0, 200));
        return [];
      });
    const movie = await go(file);
    const [first, later] = await animated;
    assert(
      first?.playing && Number(first.alpha) < 1 && first.alpha,
      "AMLL must not be paused at export startup",
    );
    assert(
      first.mask.length > 1 && later.mask.some((v, i) => v > first.mask[i]),
      "Karaoke masks did not advance",
    );
    assert.equal(Number(movie.streams[0].nb_frames), Math.ceil(length * 60));
    const frames = ff(
      "-i",
      file,
      "-vf",
      "crop=iw/2:ih:iw/2:0,scale=160:180,format=gray",
      "-f",
      "framemd5",
      "pipe:1",
    )
      .toString()
      .split("\n")
      .filter((v) => v.startsWith("0,"));
    assert(
      new Set(frames.map((x) => x.split(",").at(-1))).size >
        frames.length * 0.7,
    );
    if (process.env.STAGE_ONLY) {
      console.log("Clip checks passed");
      return;
    }
    await label("分辨率").selectOption("1080");
    await click("关闭导出");
    await click("布局");
    for (const [ratio, res] of [
      ["9:16", "1080 × 1920"],
      ["4:3", "1440 × 1080"],
      ["3:4", "1080 × 1440"],
      ["21:9", "2520 × 1080"],
      ["1:1", "1080 × 1080"],
    ]) {
      await p.getByLabel("画幅", { exact: true }).selectOption(ratio);
      await click("导出视频");
      assert.equal(
        await label("分辨率").locator("option:checked").innerText(),
        res,
      );
      await click("关闭导出");
    }
    await p.getByLabel("画幅", { exact: true }).selectOption("自定义");
    await p.getByLabel("画布宽").fill("12");
    await p.getByLabel("画布高").fill("5");
    await p.getByLabel("画布高").press("Enter");
    await click("导出视频");
    await label("分辨率").selectOption("0");
    await label("宽度").fill("401");
    assert(await btn("开始合成").isDisabled());
    await label("宽度").fill("768");
    assert.equal(await label("高度").inputValue(), "320");
    await label("高度").fill("300");
    assert.equal(await label("宽度").inputValue(), "720");
    await label("高度").fill("320");
    await saveTo(dir + "/cancelled.mp4");
    await click("开始合成");
    await click("取消导出");
    await modal.getByText("已取消导出").waitFor();
    assert(
      !existsSync(dir + "/cancelled.mp4") &&
        !readdirSync(dir).some((v) => v.endsWith(".part")),
    );
    await label("终点（秒）").fill("1.5");
    await label("起点（秒）").fill("1");
    await label("帧率").selectOption("24");
    const silent = await go(saveDir + "/custom.mp4");
    assert.equal(silent.streams.length, 1);
    assert.equal(silent.streams[0].width, 768);
    assert.equal(silent.streams[0].height, 320);
    assert.equal(+silent.streams[0].nb_frames, 12);
    await click("关闭导出");
    async function load(ext, path) {
      await p
        .locator('input[type=file][accept*=".' + ext + '"]')
        .setInputFiles(path);
      await p
        .locator(".toast")
        .getByText(/已载入/)
        .waitFor();
    }
    await click("曲目");
    await load("mp3", source);
    await p.locator(".deskBar").getByText("0:04").waitFor();
    await click("背景");
    await p.getByLabel("背景类型").selectOption("video");
    await load("webm", dir + "/loop.webm");
    await p.locator("video").first().waitFor();
    await click("布局");
    await p.getByLabel("画幅", { exact: true }).selectOption("9:16");
    await p.getByLabel("歌词文字居中").check();
    await p.getByText("片尾", { exact: true }).click();
    await p.getByLabel("演唱者信息").fill("演唱\n舞台测试");
    await click("导出视频");
    assert.equal(
      await modal.locator(".canvasSummary strong").innerText(),
      "9:16",
    );
    await label("分辨率").selectOption("480");
    await label("帧率").selectOption("24");
    await label("起点（秒）").fill("1");
    await label("终点（秒）").fill("2.25");
    await label("追加结束字幕").selectOption("3");
    await modal.locator(".stage.centered").waitFor();
    const mp4 = await go(saveDir + "/portrait.mp4");
    const [video, audio] = mp4.streams;
    assert.equal(video.width, 480);
    assert.equal(video.height, 854);
    assert.equal(video.codec_name, "h264");
    assert.equal(audio.codec_name, "aac");
    assert(Math.abs(Number(mp4.format.duration) - 4.25) < 0.05);
    const samples = ff(
      "-i",
      saveDir + "/portrait.mp4",
      "-ac",
      "1",
      "-ar",
      "48000",
      "-f",
      "s16le",
      "pipe:1",
    );
    const energy = (a, b) => {
      let total = 0;
      for (
        let i = Math.floor(a * 48000);
        i < Math.min(Math.floor(b * 48000), samples.length / 2);
        i++
      )
        total += Math.abs(samples.readInt16LE(2 * i));
      return total / ((b - a) * 48000);
    };
    if (pulse) assert(energy(0.53, 0.68) > 750);
    assert(energy(0.04, 0.38) < 20 && energy(0.9, 4) < 20);
    if (pulse)
      console.log("Audio pulse found at expected offset, end card silent");
    await click("关闭导出");
    await p.getByLabel("画幅", { exact: true }).selectOption("1:1");
    await click("导出视频");
    await label("起点（秒）").fill("1");
    await label("终点（秒）").fill("2.25");
    await label("视频格式").selectOption("webm");
    await label("追加结束字幕").selectOption("0");
    const web = await go(saveDir + "/square.webm");
    assert.equal(web.streams[0].width, 480);
    assert.equal(web.streams[0].height, 480);
    assert.equal(web.streams[1].codec_name, "opus");
    assert(Math.abs(Number(web.format.duration) - 1.25) < 0.05);
    await click("关闭导出");
    assert.deepEqual(requests, []);
    assert.deepEqual(errors, []);
    console.log("Offline export checks passed");
  } finally {
    await app
      .evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().forEach((w) => w.destroy()),
      )
      .catch(() => {});
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
await run();
