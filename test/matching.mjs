// Private metadata never goes to a live provider in this test.
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const dir = mkdtempSync(tmpdir() + "/stage-fixture-");
const browser = await chromium.launch();
const ff = (...args) => execFileSync("ffmpeg", ["-loglevel", "error", ...args]);
try {
  const p = await browser.newPage({
    offline: true,
    viewport: { width: 1380, height: 780 },
  });
  const audio = dir + "/Fixture Artist - River.wav";
  ff("-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", "4", audio);
  for (const ext of ["apng", "webp"])
    ff(
      "-f",
      "lavfi",
      "-i",
      "color=red:s=64x64:r=2:d=0.5",
      "-f",
      "lavfi",
      "-i",
      "color=blue:s=64x64:r=2:d=0.5",
      "-filter_complex",
      "[0:v][1:v]concat=n=2:v=1:a=0",
      "-r",
      "2",
      "-c:v",
      ext === "apng" ? "apng" : "libwebp_anim",
      dir + "/art." + ext,
    );
  const clicks = [];
  const requests = [];
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("request", (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url());
  });
  await p.exposeFunction("lookup", async (args) => {
    clicks.push(args);
    const host = new URL(args.url).hostname;
    const send = (o) => Buffer.from(JSON.stringify(o)).toString("base64");
    if (host === "itunes.apple.com")
      return send({
        results: [
          {
            artistName: "Fixture Artist",
            trackName: "River",
            collectionName: "Scene",
            trackTimeMillis: 4000,
            artworkUrl100: "https://test.mzstatic.com/thumb.jpg",
          },
        ],
      });
    if (host === "test.mzstatic.com")
      return readFileSync("src/assets/midnight.jpg", "base64");
    if (host === "lrclib.net")
      return send([
        {
          trackName: "River",
          artistName: "Fixture Artist",
          albumName: "Scene",
          duration: 4,
          syncedLyrics: "[00:00.00]First cue\n[00:02.00]Second cue",
        },
      ]);
    if (host === "api.amllhub.bikonoo.com") return send({ data: { hits: [] } });
    throw Error("unexpected host");
  });
  await p.addInitScript(() => {
    window.stageHost = {
      invoke: async (op, d) =>
        op === "lookup"
          ? window.lookup(d)
          : op === "library" && d.act === "has"
            ? true
            : null,
    };
  });
  await p.goto(pathToFileURL(resolve("dist/index.html")).href);
  await p.locator(".art").waitFor();
  await p.keyboard.press("s");
  await p.getByTitle("添加歌曲").click();
  await p.locator("input[accept*='.mp3']").setInputFiles(audio);
  await p.locator(".lyricInfo summary").click();
  await p.getByText("2 行", { exact: true }).waitFor();
  await p.locator(".art img").waitFor();
  assert.equal(await p.getByLabel("歌曲名称").inputValue(), "River");
  assert.equal(
    await p.getByLabel("歌手", { exact: true }).inputValue(),
    "Fixture Artist",
  );
  assert.equal(
    await p.getByLabel("专辑", { exact: true }).inputValue(),
    "Scene",
  );
  assert.equal(clicks.length, 4);
  assert(
    clicks.every(
      (a) =>
        Object.keys(a).length === 1 &&
        !/file:|wav|base64|stage-fixture/.test(a.url),
    ),
  );
  await p.getByRole("button", { name: "换版" }).click();
  const m = p.locator(".matches");
  await m.getByRole("button", { name: "预览" }).click();
  await m.getByText("First cue / Second cue").waitFor();
  await m.getByLabel("关闭匹配").click();
  await p.getByText("匹配设置", { exact: true }).click();
  await p.getByLabel("导入后自动联网补全").uncheck();
  const before = clicks.length;
  await p.getByLabel("歌手", { exact: true }).fill("Manual");
  await p.locator("input[accept*='.mp3']").setInputFiles(audio);
  await p.waitForTimeout(500);
  assert.equal(
    await p.getByLabel("歌手", { exact: true }).inputValue(),
    "Manual",
  );
  assert.equal(before, clicks.length);
  for (const ext of ["apng", "webp"]) {
    await p.locator("input[accept*='.gif']").setInputFiles(dir + "/art." + ext);
    await p
      .locator(".toast")
      .getByText(new RegExp("art[.]" + ext))
      .waitFor();
    for (const [value, channel] of [
      ["2000", 2],
      ["0", 0],
    ]) {
      await p.locator(".deskBar input").fill(value);
      await p.waitForFunction(
        (i) =>
          document
            .querySelector(".art canvas")
            ?.getContext("2d")
            .getImageData(0, 0, 1, 1).data[i] > 180,
        channel,
        { timeout: 6000 },
      );
    }
  }
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
  console.log(
    "Mock lookup privacy, time matching, manual edits, opt-out, animated WebP and APNG seek OK",
  );
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
