import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

let server;
const dir = mkdtempSync(resolve("test/run-"));
const browser = await chromium.launch();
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
try {
  // A diagnostic pulse at track time 1.5 s makes the cut and audio offset measurable.
  ff(
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=600:sample_rate=48000:duration=4",
    "-af",
    "volume=enable='not(between(t,1.5,1.72))':volume=0",
    dir + "/pulse.wav",
  );
  ff(
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=160x90:rate=10:duration=0.7",
    "-c:v",
    "libvpx-vp9",
    dir + "/loop.webm",
  );
  const p = await browser.newPage({
    offline: true,
    viewport: { width: 1392, height: 862 },
  });
  p.setDefaultTimeout(12000);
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
  await p.goto(pathToFileURL(resolve("dist/index.html")).href);
  const modal = p.locator("dialog.render-modal");
  const btn = (name, root = p) =>
    root.getByRole("button", { name, exact: true });
  const click = (name) => btn(name).click();
  const label = (name) => modal.getByLabel(name, { exact: false });
  const go = async (path) => {
    const download = p
      .waitForEvent("download", { timeout: 100000 })
      .catch(() => null);
    await click("开始合成");
    await modal.locator(".render-error,.render-ok").waitFor({ timeout: 95000 });
    assert.equal(
      await modal.locator(".render-error").count(),
      0,
      await modal.locator(".render-note").innerText(),
    );
    const item = await download;
    assert(item);
    await item.saveAs(path);
    const data = probe(path);
    console.log(
      "File",
      item.suggestedFilename(),
      data.format.duration,
      data.streams.map((s) => s.codec_name),
    );
    return data;
  };
  await p.keyboard.press("s");
  await click("导出视频");
  assert.equal(await label("分辨率").inputValue(), "1080");
  await p.waitForTimeout(500);
  if (process.env.EXPORT_CHECK)
    await p.screenshot({ path: saveDir + "/export-ui.jpg", quality: 93 });
  for (const [ratio, res] of [
    ["9:16", "1080 × 1920"],
    ["4:3", "1440 × 1080"],
    ["3:4", "1080 × 1440"],
    ["21:9", "2520 × 1080"],
    ["1:1", "1080 × 1080"],
  ]) {
    await click(ratio);
    assert.equal(
      await label("分辨率").locator("option:checked").innerText(),
      res,
    );
  }
  await click("自定义");
  await label("宽度").fill("401");
  assert(await btn("开始合成").isDisabled());
  await label("宽度").fill("768");
  await label("高度").fill("320");
  await click("开始合成");
  await click("取消导出");
  await modal.getByText("已取消导出").waitFor();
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
  await load("mp3", dir + "/pulse.wav");
  await p.locator(".deskBar").getByText("0:04").waitFor();
  await click("背景");
  await p.getByLabel("背景类型").selectOption("video");
  await load("webm", dir + "/loop.webm");
  await p.locator("video").first().waitFor();
  await click("结束");
  await p.getByLabel("演唱者信息").fill("演唱\n舞台测试");
  await click("导出视频");
  await click("9:16");
  await label("分辨率").selectOption("480");
  await label("帧率").selectOption("24");
  await label("起点（秒）").fill("1");
  await label("终点（秒）").fill("2.25");
  await label("追加结束字幕").selectOption("3");
  await label("歌词文字居中").check();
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
  assert(energy(0.53, 0.68) > 750);
  assert(energy(0.04, 0.38) < 20 && energy(0.9, 4) < 20);
  console.log("Audio pulse found at expected offset, end card silent");
  await click("1:1");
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
  await p.close();
  // Exercise an actual writable stream through OPFS, substituting just the native file picker.
  server = createServer((req, res) => {
    res.setHeader("Content-Type", "text/html");
    res.end(readFileSync("dist/index.html"));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://127.0.0.1:" + server.address().port);
  await page.evaluate(async () => {
    const folder = await navigator.storage.getDirectory();
    window.showSaveFilePicker = async () =>
      folder.getFileHandle("output.mp4", { create: true });
  });
  await page.keyboard.press("s");
  await btn("导出视频", page).click();
  await page.getByLabel("分辨率", { exact: true }).selectOption("2160");
  await page.getByLabel("帧率").selectOption("24");
  await page.getByLabel("起点（秒）").fill("79");
  await page.getByLabel("终点（秒）").fill("79.166");
  await page.getByLabel("直接写入磁盘").check();
  await btn("开始合成", page).click();
  await page.locator(".render-ok,.render-error").waitFor({ timeout: 90000 });
  assert.equal(
    await page.locator(".render-note").innerText(),
    "已保存到 output.mp4",
  );
  const bytes = await page.evaluate(async () => {
    const folder = await navigator.storage.getDirectory();
    const h = await folder.getFileHandle("output.mp4");
    return [...new Uint8Array(await (await h.getFile()).arrayBuffer())];
  });
  writeFileSync(saveDir + "/direct4k.mp4", Buffer.from(bytes));
  const big = probe(saveDir + "/direct4k.mp4").streams[0];
  assert.deepEqual([big.width, big.height, +big.nb_frames], [3840, 2160, 4]);
  assert.deepEqual(errors, []);
  console.log("4K disk streaming verified");
} finally {
  server?.close();
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
