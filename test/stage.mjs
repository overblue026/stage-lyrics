// Run against the release file, with network access disabled. No songs are required.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
const tmp = mkdtempSync(resolve("test", "run-"));
const html = resolve("dist/index.html");
const b = await chromium.launch({
  args: ["--autoplay-policy=user-gesture-required"],
});
const errors = [],
  requests = [];
let server;
try {
  const body = readFileSync(html);
  const ctx = await b.newContext({
    viewport: { width: 1440, height: 900 },
    offline: true,
  });
  ctx.on("page", (p) =>
    p.on("pageerror", (e) => {
      console.log(e);
      errors.push(e.message);
    }),
  );
  ctx.on("request", (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url());
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(10000);
  await p.addInitScript(() => {
    const RealAudio = Audio;
    window.Audio = class extends RealAudio {
      constructor(...args) {
        super(...args);
        window.deckAudio = this;
      }
    };
  });
  await p.goto(pathToFileURL(html).href);
  const btn = (name, root = p) =>
    root.getByRole("button", { name, exact: true });
  const click = (name) => btn(name).click();
  const phase = async (v) =>
    p.locator(".now strong").getByText(v, { exact: true }).waitFor();
  const press = (key) => p.keyboard.press(key);
  const seek = async (t) =>
    p.locator(".deskBar input").fill(String(Math.round((t / 132) * 1e4)));
  const snap = async (name, target = p) => {
    if (process.env.STAGE_SHOTS)
      await target.screenshot({
        path: resolve(process.env.STAGE_SHOTS, name + ".jpg"),
      });
  };
  await p.locator(".art img").waitFor();
  await p.waitForTimeout(580);
  assert.equal(await p.locator("button").count(), 1);
  assert.equal(await p.locator(".metadata h1").innerText(), "落日来信");
  assert.equal(await p.locator(".times time").first().innerText(), "1:19");
  await snap("first");
  for (const [width, height] of [
    [1280, 720],
    [1024, 768],
    [1920, 1080],
    [2560, 1080],
    [3840, 2160],
    [390, 844],
    [1440, 900],
  ]) {
    await p.setViewportSize({ width, height });
    await p.waitForFunction(
      ([w, h]) => {
        const r = document.querySelector(".stage").getBoundingClientRect();
        return (
          Math.abs(r.width - Math.min(w, (h * 16) / 9)) < 1 &&
          Math.abs(r.height - (r.width * 9) / 16) < 1 &&
          Math.abs(r.x + r.width / 2 - w / 2) < 1 &&
          Math.abs(r.y + r.height / 2 - h / 2) < 1
        );
      },
      [width, height],
    );
    await p.waitForTimeout(100);
    const [art, bar, verse] = await Promise.all(
      [".art", ".rail", ".verse"].map((s) => p.locator(s).boundingBox()),
    );
    assert(Math.abs(art.width - bar.width) < 1);
    assert(art.y >= 0 && bar.y < height && verse.x + verse.width <= width);
    assert(art.x + art.width < verse.x);
  }
  await p.locator(".art").click();
  await press("s");
  await p.locator(".waiting").waitFor();
  await click("取消倒计时");
  await phase("待机");
  await p.locator(".lyricInfo summary").click();
  assert.match(await p.locator(".lyricInfo").innerText(), /4 处和声/);
  await click("独立舞台");
  const stage = ctx.pages().at(-1);
  await stage.locator(".art").waitFor();
  await stage.setViewportSize({ width: 1280, height: 720 });
  await seek(111.5);
  await p.waitForTimeout(720);
  assert((await stage.locator('[class*="_lyricDuetLine"]').count()) > 0);
  assert((await stage.locator('[class*="_lyricBgLine"]').count()) > 0);
  await snap("duet", stage);
  await stage.keyboard.press("b");
  await p.locator(".blackout").waitFor();
  await stage.locator(".blackout").waitFor();
  await press("b");
  await stage.keyboard.press("f");
  await stage.waitForFunction(() => !!document.fullscreenElement, null, {
    timeout: 5000,
  });
  await stage.keyboard.press("f");
  await stage.waitForFunction(() => !document.fullscreenElement, null, {
    timeout: 5000,
  });
  await click("锁定");
  assert(await p.locator(".deskBar input").isDisabled());
  assert(await stage.locator("input").isDisabled());
  await press("Shift+ArrowRight");
  assert.equal(await stage.locator("h1").innerText(), "落日来信");
  await click("解锁");
  await click("下一首");
  await p.locator(".lyricInfo summary").click();
  assert.match(await p.locator(".lyricInfo").innerText(), /2 处和声/);
  await seek(95);
  await p.waitForTimeout(580);
  assert.equal(await stage.locator("h1").innerText(), "深蓝电台");
  await snap("rain", stage);
  await click("布局");
  await click("舞台");
  await stage.locator(".album").waitFor({ state: "detached" });
  await p.getByLabel("歌词位置").selectOption("center");
  const right = await stage.locator(".verse").boundingBox();
  assert(Math.abs(right.x + right.width / 2 - 640) < 1);
  await p.getByLabel("歌词文字居中").check();
  await stage.locator(".stage.centered").waitFor();
  const center = await stage
    .locator('[class*="_lyricLine"]:not([class*="Wrapper"])')
    .first()
    .evaluate((el) => getComputedStyle(el).textAlign);
  assert.equal(center, "center");
  await p.getByLabel("歌词文字居中").uncheck();
  await click("经典");
  await p.getByText("进度条", { exact: true }).click();
  await p.getByLabel("所在位置").selectOption("lyrics");
  await stage.locator(".barRight").waitFor();
  assert(
    Math.abs(
      (await stage.locator(".barRight").boundingBox()).width -
        (await stage.locator(".verse").boundingBox()).width,
    ) < 1,
  );
  await click("歌词");
  await p.getByLabel("双声部左右对齐").uncheck();
  await stage
    .locator('[class*="_lyricDuetLine"]')
    .first()
    .waitFor({ state: "detached" });
  await click("布局");
  await p.getByText("片尾", { exact: true }).click();
  await p.getByLabel("演唱者信息").fill("演唱\n舞台测试");
  await click("预览片尾");
  await phase("已结束");
  await stage.locator(".ended .credits").getByText("舞台测试").waitFor();
  await click("回开头");
  await click("上一首");
  await click("曲目");
  console.log(
    "Passed layout, preset vocals, controls, dual screen, lock, credits",
  );
  const ff = (...args) =>
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      ...args,
    ]);
  ff("anullsrc=r=48000:cl=stereo", "-t", "26", tmp + "/test.wav");
  ff(
    "testsrc2=size=160x90:rate=8:duration=1",
    "-c:v",
    "libvpx-vp9",
    tmp + "/bg.webm",
  );
  const upload = (ext, f) =>
    p.locator('input[type=file][accept*="' + ext + '"]').setInputFiles(f);
  await upload(".mp3", tmp + "/test.wav");
  await p.waitForFunction(() => window.deckAudio.duration === 26);
  await p.locator(".deskBar").getByText("0:26", { exact: true }).waitFor();
  await click("关闭副屏");
  await click("展示舞台");
  const t = Date.now();
  await p.locator(".art").click();
  await p.waitForTimeout(750);
  assert(
    await p.evaluate(() => deckAudio.paused && deckAudio.currentTime === 0),
  );
  await p.waitForFunction(
    () => !deckAudio.paused && deckAudio.currentTime > 0,
    {},
    { timeout: 12000 },
  );
  const elapsed = Date.now() - t;
  assert(elapsed >= 9950 && elapsed < 11300, "delayed play " + elapsed);
  await p.locator(".art").click();
  assert(await p.evaluate(() => deckAudio.paused));
  await p.locator(".art").click();
  await p.waitForFunction(() => !deckAudio.paused, {}, { timeout: 1000 });
  await p.locator(".rail input").fill("6500");
  await p.waitForTimeout(500);
  await snap("playing");
  assert(
    await p.evaluate(
      () => deckAudio.currentTime > 17 && deckAudio.currentTime < 20,
    ),
  );
  await p.keyboard.press("Space");
  await press("s");
  await phase("已暂停");
  await click("独立舞台");
  const videoStage = ctx.pages().at(-1);
  await click("背景");
  await p.getByLabel("背景类型").selectOption("video");
  await upload(".webm", tmp + "/bg.webm");
  await p.waitForFunction(
    () => document.querySelector("video")?.currentTime > 0,
  );
  // The second window decodes its own muted video asynchronously.
  await videoStage.waitForFunction(
    () => {
      const v = document.querySelector("video");
      return v?.muted && v.loop && !v.paused && v.currentTime > 0;
    },
    undefined,
    { timeout: 6000 },
  );
  await p.locator(".deskBar input").fill("9900");
  await click("播放");
  await phase("已结束");
  await click("播放");
  await p.locator(".waiting").waitFor();
  await click("取消倒计时");
  await click("关闭副屏");
  await click("曲目");
  await upload(".lrc", {
    name: "test.lrc",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "[00:00.00]伴奏测试\n[00:02.00]第二行\n[00:04.00]第三行",
    ),
  });
  await p.locator(".lyricInfo summary").click();
  await p.getByText("3 行", { exact: true }).waitFor();
  await click("更多");
  await p.getByText("配置", { exact: true }).click();
  const d = p.waitForEvent("download");
  await click("导出配置");
  const result = JSON.parse(readFileSync(await (await d).path(), "utf8"));
  assert.equal(result.tracks[0].paths.lyrics, "落日来信/test.lrc");
  assert.equal(result.tracks[0].paths.audio, "落日来信/test.wav");
  assert.equal(result.tracks[1].options.credits, "演唱\n舞台测试");
  console.log(
    "Passed local audio (" +
      elapsed +
      "ms), pause, seek, silent video, re-play, LRC & JSON export",
  );
  assert.deepEqual(requests, []);
  await ctx.close();
  // OPFS is only available on a normal origin. Replace the native chooser, keeping
  // the browser's actual directory/file handles, read streams and writable streams.
  server = createServer((req, res) => {
    res.setHeader("Content-Type", "text/html");
    res.end(body);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const page = await b.newPage({ viewport: { width: 1366, height: 768 } });
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(6500);
  await page.goto("http://127.0.0.1:" + server.address().port);
  await page.evaluate(async () => {
    const dir = await navigator.storage.getDirectory();
    window.showDirectoryPicker = async () => dir;
  });
  await page.keyboard.press("s");
  await page
    .locator('input[type=file][accept*=".mp3"]')
    .setInputFiles(tmp + "/test.wav");
  await page.locator(".deskBar").getByText("0:26", { exact: true }).waitFor();
  await page.getByLabel("歌曲名称").fill("本地演出");
  await btn("更多", page).click();
  await btn("保存", page).click();
  await page
    .locator(".toast")
    .getByText(/已保存至/)
    .waitFor();
  const read = () =>
    page.evaluate(async () => {
      const dir = await navigator.storage.getDirectory();
      return JSON.parse(
        await (
          await (await dir.getFileHandle("playlist.json")).getFile()
        ).text(),
      );
    });
  const cfg = await read();
  assert.equal(cfg.tracks[0].title, "本地演出");
  assert.equal(cfg.tracks[0].paths.audio, "落日来信/test.wav");
  await btn("打开文件夹", page).click();
  await page
    .locator(".toast")
    .getByText(/已载入 2 首歌曲/)
    .waitFor();
  assert.equal(await page.locator(".now b").innerText(), "本地演出");
  assert(
    await page.evaluate(
      () => !!document.querySelector(".art img").src.startsWith("blob:"),
    ),
  );
  await page.locator(".deskBar").getByText("0:26", { exact: true }).waitFor();
  await btn("保存", page).click();
  await page
    .locator(".toast")
    .getByText(/已保存至/)
    .waitFor();
  assert.deepEqual(await read(), cfg);
  console.log(
    "Passed folder save/read round trip with real Chromium file handles",
  );
  assert.deepEqual(errors, []);
} finally {
  await b.close();
  if (server) server.close();
  rmSync(tmp, { recursive: true, force: true });
}
