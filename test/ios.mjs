// Two WebKit views exercise the same WKScriptMessage contract as the device.
// WebKit renders the actual stage. A test sink replaces UIKit and AVAssetWriter.
import { webkit } from "playwright";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const app = pathToFileURL(
  resolve(process.env.STAGE_DIST || "dist", "index.html"),
).href;
const [preset, second] = JSON.parse(
  readFileSync(
    join(process.env.STAGE_CATALOG || "src", "catalog.json"),
    "utf8",
  ),
);
const browser = await webkit.launch({
  executablePath: webkit.executablePath(),
});
const shots = process.env.STAGE_SHOTS;
const errors = [];
let control,
  worker,
  pending,
  plan,
  finished = false,
  chunks = 0;
const frames = [];
const send = (view, key, body) =>
  view.evaluate(({ key, body }) => window.__stageRelay(key, body), {
    key,
    body,
  });
async function view(width, height, route = "") {
  const page = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width, height },
    deviceScaleFactor: 1,
    offline: true,
  });
  page.setDefaultTimeout(25000);
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.log(e.message.slice(0, 180));
  });
  await page.exposeFunction("nativeCall", async (name, raw) => {
    const d = JSON.parse(raw);
    if (name === "capable") return d.format === "mp4" && d.width <= 3840;
    if (name === "destination") return { name: d.name, output: "video" };
    if (name === "mirror") {
      worker = await view(1024, 768, "?surface=" + d.key + "&external=1");
      await control.evaluate(() => {
        window.__externalReady = true;
      });
      return;
    }
    if (name === "unmirror") return;
    if (name === "openSurface") {
      plan = d;
      worker = await view(d.width, d.height + 4, "?surface=" + d.key);
      return "WebKit test";
    }
    if (name === "relay") {
      if (d.body.startsWith('{"part"')) chunks++;
      const peer = route ? control : worker;
      if (!peer) throw Error("Stage not attached");
      await send(peer, d.key, d.body);
      return;
    }
    if (name === "expect") {
      assert(!pending);
      return new Promise((resolve, reject) => {
        pending = { resolve, index: d.index };
        send(worker, plan.key, JSON.stringify({ index: d.index })).catch(
          reject,
        );
      });
    }
    if (name === "paint") {
      assert.equal(pending.index, d.index);
      const frame = await page.evaluate(() => {
        const line = document.querySelector(
          '[class*="_gradientMask"] [class*="_lyricMainLineBright"]',
        );
        const marker = getComputedStyle(
          document.querySelector("#frame-number"),
        ).backgroundColor;
        const [r, g, b] = marker.match(/\d+/g).map(Number);
        return {
          tag: (r >> 4) + 16 * (g >> 4) + 256 * (b >> 4),
          time: window.__frameMs,
          words:
            line
              ?.getAnimations({ subtree: true })
              .filter((a) => a.id.startsWith("fade-word-"))
              .map((a) => a.currentTime) || [],
          width: innerWidth,
          height: innerHeight - 4,
          playing: document
            .querySelector(".lyrics .dom")
            ?.className.includes("_playing"),
          art: document.querySelector(".art img")?.naturalWidth,
          separated:
            document.querySelector(".art").getBoundingClientRect().right <
            document.querySelector(".verse").getBoundingClientRect().left,
          effects: getComputedStyle(document.querySelector(".lyricGroup"))
            .filter,
          opacity: getComputedStyle(document.querySelector(".lyricGroup"))
            .opacity,
        };
      });
      frames.push(frame);
      if (shots && d.index === 2)
        await worker.screenshot({
          path: resolve(shots, "ios-stage.png"),
          clip: { x: 0, y: 0, width: plan.width, height: plan.height },
        });
      const next = pending;
      pending = null;
      next.resolve();
      return;
    }
    if (name === "commit") {
      finished = true;
      return;
    }
    if (name === "discard" || name === "closeSurface") return;
    throw Error("Unhandled operation " + name);
  });
  await page.addInitScript((route) => {
    window.__stageIOS = {
      route,
      invoke: (name, d) => window.nativeCall(name, JSON.stringify(d)),
    };
  }, route);
  if (route) worker = page;
  await page.goto(app);
  return page;
}
try {
  control = await view(390, 844);
  const p = control;
  const click = (name, scope = p) =>
    scope.getByRole("button", { name, exact: true }).click();
  await p.locator(".art img").waitFor();
  assert.equal(await p.locator(".album h1").innerText(), preset.title);
  await p
    .locator('.lyrics [class*="_lyricMainLineBright"]')
    .first()
    .waitFor({ state: "attached" });
  if (shots) await p.waitForTimeout(1600);
  if (shots) await p.screenshot({ path: resolve(shots, "ios-phone.png") });
  // Enter the console using the actual stage hold gesture.
  await p.mouse.move(20, 410);
  await p.mouse.down();
  await p.locator(".studio").waitFor();
  await p.mouse.up();
  await p.locator(".studio").waitFor();
  assert(
    await p
      .locator(".studio")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  await p
    .locator("input[type=file]")
    .nth(2)
    .setInputFiles(
      resolve(process.env.STAGE_CATALOG || "src", "assets", preset.id + ".jpg"),
    );
  await p
    .getByText("已载入 " + preset.id + ".jpg")
    .first()
    .waitFor();
  await click("独立舞台");
  await p.getByRole("button", { name: "关闭副屏" }).waitFor();
  await p.waitForFunction(() => window.__externalReady);
  await worker.locator(".album h1").getByText(preset.title).waitFor();
  assert.equal(await worker.locator(".studio").count(), 0);
  await p.locator(".songs").getByText(second.title).click();
  await worker.locator(".album h1").getByText(second.title).waitFor();
  await p.locator(".songs").getByText(preset.title).click();
  await worker.locator(".album h1").getByText(preset.title).waitFor();
  await click("关闭副屏");
  await worker.close();
  chunks = 0;
  await click("布局");
  await click("编辑双区块画布");
  const edit = p.locator(".canvasEdit");
  await edit.getByLabel("画布比例").selectOption("16:9");
  await click("内收", edit);
  await click("歌词", edit);
  await click("柔光", edit);
  await edit.getByLabel("不透明度").fill("86");
  await click("应用", edit);
  await click("导出视频");
  const dialog = p.locator(".render-modal");
  assert.equal(
    await dialog.getByLabel("视频格式").locator("option").count(),
    1,
  );
  await dialog.getByLabel("分辨率").selectOption("480");
  await dialog.getByLabel("帧率").selectOption("30");
  assert.equal(
    await dialog.locator(".canvasSummary strong").innerText(),
    "16:9",
  );
  await dialog.getByLabel("起点（秒）").fill("79");
  await dialog.getByLabel("终点（秒）").fill("79.2");
  await click("开始合成", dialog);
  await p.locator(".render-error,.render-ok").waitFor({ timeout: 65000 });
  assert(finished, await p.locator(".render-note").innerText());
  assert(chunks > 0);
  assert.equal(frames.length, 6);
  assert.deepEqual(
    frames.map((f) => f.tag),
    [1, 2, 3, 4, 5, 6],
  );
  assert(
    frames.every(
      (f) =>
        f.width === 854 &&
        f.height === 480 &&
        f.playing &&
        f.art > 0 &&
        f.separated &&
        f.opacity === "0.86" &&
        f.effects.includes("drop-shadow"),
    ),
  );
  assert(
    frames[0].words.length &&
      frames.at(-1).words.some((t, i) => t > frames[0].words[i]),
  );
  assert.deepEqual(errors, []);
  console.log(
    "WebKit stage passed · long press, two tracks, external stage, perspective, glow, cover relay, 6 ordered frames, active word masks",
  );
} finally {
  await browser.close();
}
