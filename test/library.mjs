import { _electron as electron } from "playwright";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  rmSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
} from "node:fs";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const dir = mkdtempSync(tmpdir() + "/stage-shows-"),
  profile = dir + "/profile",
  src = dir + "/src",
  dest = dir + "/show";
mkdirSync(src);
mkdirSync(dest);
const ff = (...args) => execFileSync("ffmpeg", ["-loglevel", "error", ...args]);
const launch = () =>
  electron.launch({
    executablePath: process.env.STAGE_ELECTRON,
    args: [
      "--user-data-dir=" + profile,
      "--disable-dev-shm-usage",
      ...(process.env.STAGE_SOFTWARE ? ["--disable-gpu", "--no-sandbox"] : []),
      resolve("desktop/main.cjs"),
    ],
  });
let app, p;
const errors = [];
const start = async () => {
  app = await launch();
  p = await app.firstWindow();
  p.setDefaultTimeout(20000);
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.log("error", e.message);
  });
  await p.locator(".art").waitFor();
  await p.keyboard.press("s");
};
const close = async () => {
  await app
    .evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().forEach((w) => w.destroy()),
    )
    .catch(() => {});
  await app.close();
};
const click = (name, root = p) =>
  root.getByRole("button", { name, exact: true }).click();
const shot = (name) =>
  process.env.EXPORT_CHECK &&
  p.screenshot({
    path: process.env.EXPORT_CHECK + "/" + name + ".jpg",
    quality: 90,
  });
const set = (type, files) =>
  p
    .locator('input[type=file][accept*="' + type + '"]')
    .first()
    .setInputFiles(files);
const waitSaved = async () => {
  await p.waitForTimeout(800);
  await p.locator('.collection[data-status="已自动保存"]').waitFor();
};
const title = () => p.getByLabel("歌曲名称");
const modal = () => p.locator("dialog.render-modal");
const sample = async (selector) =>
  p
    .locator(selector)
    .first()
    .evaluate((c) =>
      Array.from(c.getContext("2d").getImageData(3, 3, 1, 1).data),
    );
try {
  ff(
    "-f",
    "lavfi",
    "-i",
    "anullsrc=r=48000:cl=stereo",
    "-t",
    "5",
    "-metadata",
    "artist=Test Group",
    "-metadata",
    "title=Test Title",
    "-metadata",
    "album=Test Album",
    "-metadata",
    "lyrics=[00:00.00]Test line\n[00:02.50]Second line",
    src + "/demo.mp3",
  );
  ff(
    "-f",
    "lavfi",
    "-i",
    "color=red:s=96x64:r=4:d=0.5",
    "-f",
    "lavfi",
    "-i",
    "color=blue:s=96x64:r=4:d=0.5",
    "-filter_complex",
    "[0:v][1:v]concat=n=2:v=1:a=0",
    "-r",
    "4",
    src + "/art.gif",
  );
  ff(
    "-f",
    "lavfi",
    "-i",
    "color=lime:s=96x64:r=12:d=1",
    "-c:v",
    "libvpx-vp9",
    src + "/v.webm",
  );
  await start();
  await shot("studio");
  await p.evaluate(() => localStorage.setItem("stage21.online", "false"));
  await p.getByTitle("添加歌曲").click();
  await set(".mp3", src + "/demo.mp3");
  await p.waitForFunction(
    () => document.querySelector(".now b").innerText === "Test Title",
  );
  assert.equal(
    await p.getByLabel("歌手", { exact: true }).inputValue(),
    "Test Group",
  );
  assert.equal(
    await p.getByLabel("专辑", { exact: true }).inputValue(),
    "Test Album",
  );
  await p.locator(".lyricInfo summary").click();
  await p.getByText("2 行", { exact: true }).waitFor();
  await set(".gif", src + "/art.gif");
  await p.locator(".art canvas").waitFor();
  await click("背景");
  await p.getByLabel("背景类型").selectOption("sequence");
  await set(".webm", [
    src + "/art.gif",
    src + "/v.webm",
    resolve("src/assets/afterglow.jpg"),
  ]);
  await p.locator(".cueList button").nth(2).waitFor();
  const length = p.getByLabel("持续（秒）");
  assert.equal(await length.inputValue(), "8");
  await length.fill("1");
  await length.blur();
  await p.locator(".cueList button").nth(1).click();
  const fade = p.getByLabel("淡入（秒）");
  await fade.fill(".5");
  await fade.blur();
  await p.locator(".deskBar input").fill("1250");
  await p.waitForTimeout(450);
  assert((await sample(".art .timed"))[2] > 180);
  assert((await sample(".texture .timed"))[2] > 180);
  await p.locator(".deskBar input").fill("0");
  await p.waitForTimeout(450);
  assert((await sample(".art .timed"))[0] > 180);
  assert((await sample(".texture .timed"))[0] > 180);
  await shot("sequence");
  await click("播放");
  await p.locator(".waiting").waitFor();
  await click("导出视频");
  assert.equal(await p.locator(".now strong").innerText(), "待机");
  await click("关闭导出");
  await click("更多");
  await p.getByLabel("起播延迟").fill("0");
  await click("播放");
  await p.waitForTimeout(300);
  await click("导出视频");
  assert.equal(await p.locator(".now strong").innerText(), "已暂停");
  await app.evaluate(({ dialog }, dir) => {
    dialog.showSaveDialog = async () => ({
      filePath: dir + "/mix.mp4",
      canceled: false,
    });
    dialog.showOpenDialog = async () => ({
      filePaths: [dir + "/show"],
      canceled: false,
    });
  }, dir);
  await modal().getByLabel("分辨率").selectOption("480");
  await modal().getByLabel("帧率").selectOption("24");
  await modal().getByLabel("终点（秒）").fill("2");
  await click("开始合成");
  await modal()
    .locator(".render-ok,.render-error")
    .waitFor({ timeout: 150000 });
  assert.equal(
    await modal().locator(".render-error").count(),
    0,
    await modal().locator(".render-note").innerText(),
  );
  await click("关闭导出");
  assert.equal(await p.locator(".now strong").innerText(), "已暂停");
  const rgb = ff(
    "-i",
    dir + "/mix.mp4",
    "-vf",
    "crop=32:32:8:8,scale=1:1,format=rgb24",
    "-f",
    "rawvideo",
    "pipe:1",
  );
  assert.equal(rgb.length, 48 * 3);
  const color = (i) => Array.from(rgb.subarray(i * 3, i * 3 + 3));
  console.log("Export pixels", ...[2, 15, 30, 43].map(color));
  assert(
    color(2)[0] > 160 &&
      color(15)[2] > 160 &&
      color(30)[1] > 50 &&
      color(30)[0] > 50 &&
      color(43)[1] > 160,
  );
  await waitSaved();
  await click("我的演出");
  await p.getByTitle("复制演出").click();
  await p.getByLabel("演出名称").fill("Tour B");
  await click("确认复制");
  await p.locator(".collection b").getByText("Tour B").waitFor();
  await click("曲目");
  await title().fill("Edited");
  await waitSaved();
  await click("我的演出");
  await click("备份演出");
  await p
    .getByText(/已保存至/)
    .first()
    .waitFor();
  const saved = JSON.parse(readFileSync(dest + "/playlist.json", "utf8"));
  assert.equal(saved.version, 1);
  assert.equal(
    saved.tracks.find((t) => t.id === saved.selected).cues.length,
    3,
  );
  assert.equal(
    readdirSync(profile + "/Library").filter((v) => /^[a-f0-9]{64}$/.test(v))
      .length,
    5,
  );
  await close();
  renameSync(src, src + "-moved");
  await start();
  assert.equal(await title().inputValue(), "Edited");
  assert.equal(await p.locator(".now strong").innerText(), "待机");
  assert.equal(await p.locator(".deskBar input").inputValue(), "0");
  assert.equal(await p.locator(".collection b").innerText(), "Tour B");
  await p.locator(".texture .timed").waitFor();
  await click("我的演出");
  await p.locator(".concert:not(.current) button").first().click();
  await p.waitForFunction(
    () => document.querySelector(".now b").innerText === "Test Title",
  );
  assert.equal(await title().inputValue(), "Test Title");
  await p.locator(".art .timed").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Tags, timed GIF and mixed video, auto pause, dedup, portable folder, show persistence OK",
  );
} catch (e) {
  await shot("library-fail").catch(() => {});
  throw e;
} finally {
  if (app) await close().catch(() => {});
  rmSync(dir, { recursive: true, force: true });
}
