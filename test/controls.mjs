// Real pointer events and animation clocks with local sample assets, no provider calls.
import { chromium } from "playwright";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const browser = await chromium.launch();
try {
  const p = await browser.newPage({
    offline: true,
    viewport: { width: 1440, height: 900 },
  });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.addInitScript(() => {
    localStorage.setItem("stage21.online", "false");
    localStorage.setItem("stage21.scale", "125");
    window.stageHost = {
      invoke: async (op, d) => {
        if (op === "library" && d.act === "save")
          window.saved = JSON.parse(d.text);
        return op === "library" && d.act === "has" ? true : null;
      },
    };
  });
  p.setDefaultTimeout(7500);
  await p.goto(pathToFileURL(resolve("dist/index.html")).href);
  await p.locator(".art").waitFor();
  await p.keyboard.press("s");
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const label = (name) => p.getByLabel(name, { exact: true });
  assert.equal(await p.locator("html").getAttribute("data-scale"), "150");
  await click("歌词");
  for (const key of [null, "Control+=", "Control+="]) {
    if (key) await p.keyboard.press(key);
    const lag = label("歌词偏移");
    await lag.scrollIntoViewIfNeeded();
    await lag.evaluate((el) => {
      window.samples = [];
      el.addEventListener("input", () => {
        const r = el.getBoundingClientRect();
        window.samples.push([el.valueAsNumber, r.x, r.y, r.width]);
      });
    });
    const r = await lag.boundingBox();
    await p.mouse.move(r.x + 5, r.y + r.height / 2);
    await p.mouse.down();
    await p.mouse.move(r.x + r.width + 30, r.y + r.height / 2, { steps: 26 });
    await p.mouse.up();
    const values = await p.evaluate(() => window.samples);
    assert(values.length >= 12);
    assert(
      values.every(
        ([v, x, y, w], i) =>
          x === r.x &&
          y === r.y &&
          w === r.width &&
          (!i || v >= values[i - 1][0]),
      ),
      JSON.stringify(values),
    );
    assert.equal(await lag.inputValue(), "5000");
    await click("归零");
  }
  await p.keyboard.press("Control+0");
  await p.getByText("动效", { exact: true }).click();
  const glow = label("延音辉光");
  await glow.scrollIntoViewIfNeeded();
  await p.evaluate(() => {
    window.instance = document.querySelector(".amll-lyric-player");
    window.added = 0;
    new MutationObserver(() => window.added++).observe(window.instance, {
      childList: true,
    });
  });
  const r = await glow.boundingBox();
  await p.mouse.move(r.x + 10, r.y + r.height / 2);
  await p.mouse.down();
  await p.mouse.move(r.x + r.width * 0.44, r.y + r.height / 2, { steps: 20 });
  assert.equal(await p.evaluate(() => window.added), 0);
  await p.mouse.up();
  await p.waitForTimeout(60);
  assert(
    await p.evaluate(
      () => document.querySelector(".amll-lyric-player") === window.instance,
    ),
  );
  await click("撤销参数");
  assert.equal(await glow.inputValue(), "225");
  await click("重做参数");
  assert.notEqual(await glow.inputValue(), "225");
  await p.keyboard.press("Control+z");
  assert.equal(await glow.inputValue(), "225");
  const checkTime = async (v) => {
    await label("偏移毫秒").fill(String(v));
    await label("偏移毫秒").press("Enter");
    // Wait for the live stage clock and the browser animation update, even
    // when another test is exporting in software on the same machine.
    await p.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => requestAnimationFrame(() => done())),
          ),
        ),
    );
    return p.evaluate(
      () =>
        document
          .querySelector('.lyrics [class*="_active"]')
          ?.getAnimations({ subtree: true })
          .find((a) => a.id.includes("float"))?.currentTime,
    );
  };
  const t0 = await checkTime(0);
  for (const v of [-500, -10, 10, 500]) {
    const ms = await checkTime(v);
    assert(Math.abs(ms - t0 - v) < 1, JSON.stringify({ ms, t0, v }));
  }
  await click("布局");
  // A physical 1em square on each edge should grow towards the viewer.
  await click("编辑双区块画布");
  const editor = p.locator(".canvasEdit");
  const adjust = async (label, value) =>
    editor.getByLabel(label, { exact: true }).fill(String(value));
  const mode = (name) => editor.getByText(name, { exact: true }).click();
  await mode("歌词");
  const poly = editor.locator('[data-block="verse"]');
  const points = () => poly.getAttribute("points");
  const undo = editor.getByTitle("撤销"),
    redo = editor.getByTitle("重做");
  const drag = async (target, dx) => {
    const box = await target.boundingBox();
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x - 55, y + 10, { steps: 8 });
    await p.waitForTimeout(410);
    await p.mouse.move(x + 24, y - 1, { steps: 7 });
    await p.mouse.move(x + dx, y + 3);
    await p.mouse.up();
  };
  const a = await points();
  await drag(poly, -84);
  const b = await points();
  assert.notEqual(a, b);
  await drag(poly, 38);
  const c = await points();
  assert.notEqual(b, c);
  await poly.click();
  await undo.click();
  assert.equal(await points(), b);
  await p.keyboard.press("Control+z");
  assert.equal(await points(), a);
  assert(await undo.isDisabled());
  await poly.click();
  assert(await redo.isEnabled());
  await p.keyboard.press("Control+Shift+z");
  assert.equal(await points(), b);
  await redo.click();
  assert.equal(await points(), c);
  const slider = editor.getByLabel("水平", { exact: true });
  await slider.scrollIntoViewIfNeeded();
  await drag(slider, -24);
  const d = await points();
  assert.notEqual(c, d);
  await undo.click();
  assert.equal(await points(), c);
  await redo.click();
  assert.equal(await points(), d);
  await undo.click();
  await undo.click();
  await undo.click();
  assert.equal(await points(), a);
  const corner = editor.getByLabel("透视角 1");
  await drag(corner, -39);
  assert.notEqual(await points(), a);
  assert(await redo.isDisabled());
  await undo.click();
  assert.equal(await points(), a);
  const measure = (scope) =>
    scope.locator(".lyricGroup").evaluate((el) => {
      const font = parseFloat(
        getComputedStyle(el.querySelector(".lyrics .dom")).fontSize,
      );
      const markers = [
        [0, 50],
        [100, 50],
        [50, 0],
        [50, 100],
        [50, 50],
      ].map(([x, y]) => {
        const dot = document.createElement("div");
        dot.style.cssText =
          "position:absolute;left:" +
          x +
          "%;top:" +
          y +
          "%;width:" +
          font +
          "px;height:" +
          font +
          "px;transform:translate(-50%,-50%)";
        el.append(dot);
        const r = dot.getBoundingClientRect();
        dot.remove();
        return [r.width, r.height];
      });
      return {
        font,
        markers,
        plane: [el.style.width, el.style.height, el.style.transform],
      };
    });
  const original = await measure(editor);
  await adjust("高度", 50);
  const short = await measure(editor);
  assert(short.font < original.font * 0.8);
  assert(Math.abs(short.markers[4][0] / short.markers[4][1] - 1) < 0.01);
  await editor.getByTitle("撤销").click();
  await mode("内收");
  const inward = await measure(editor);
  assert(inward.markers[1][1] > inward.markers[0][1] * 1.3);
  await mode("外展");
  const outward = await measure(editor);
  assert(outward.markers[0][1] > outward.markers[1][1] * 1.3);
  await adjust("左右远近", 0);
  await adjust("上下倾斜", 35);
  const tilted = await measure(editor);
  assert(tilted.markers[3][0] > tilted.markers[2][0] * 1.4);
  await adjust("字号", 125);
  const larger = await measure(editor);
  assert(Math.abs(larger.font / tilted.font - 1.25) < 0.002);
  await editor.getByTitle("撤销").click();
  assert.equal((await measure(editor)).font, tilted.font);
  await editor.getByTitle("重做").click();
  await mode("应用");
  const live = await measure(p);
  assert.equal(live.font, larger.font);
  assert.deepEqual(live.plane, larger.plane);
  await click("导出视频");
  const view = p.locator(".render-view");
  await view.locator(".lyrics .dom").waitFor();
  for (const res of ["1080", "480", "2160"]) {
    await label("分辨率").selectOption(res);
    const exportView = await measure(view);
    assert.equal(exportView.font, live.font);
    assert.deepEqual(exportView.plane, live.plane);
  }
  await click("关闭导出");
  await click("撤销参数");
  const ratio = label("画幅");
  await ratio.selectOption("9:16");
  await p.getByTitle("添加歌曲").click();
  await click("布局");
  assert.equal(await ratio.inputValue(), "9:16");
  await ratio.selectOption("自定义");
  await label("画布宽").fill("40");
  await label("画布高").fill("17");
  await label("画布高").press("Enter");
  await p.locator('.stageViewport[data-ratio="40:17"]').waitFor();
  await click("上一首");
  await p.locator('.stageViewport[data-ratio="9:16"]').waitFor();
  await click("下一首");
  await p.locator('.stageViewport[data-ratio="40:17"]').waitFor();
  await click("导出视频");
  assert.equal(await p.locator(".canvasSummary strong").innerText(), "40:17");
  await click("关闭导出");
  await click("曲目");
  await p.locator("input[accept*='.lrc']").setInputFiles({
    name: "fixture.lrc",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "[00:00.00]<00:00.00>甲<00:02.00>乙<00:03.00>丁\n[00:05.00]丙\n[00:08.00]末",
    ),
  });
  await click("更多");
  await label("起播延迟").fill("0");
  await click("歌词");
  await checkTime(-3000);
  await click("播放");
  await p.waitForTimeout(580);
  assert.match(await p.locator(".cue").innerText(), /前奏/);
  assert(
    await p.evaluate(() =>
      document
        .querySelector(".lyrics")
        .getAnimations({ subtree: true })
        .filter((a) => a.id.includes("float"))
        .every((a) => a.playState !== "running"),
    ),
  );
  await click("暂停");
  await p.waitForTimeout(500);
  const data = await p.evaluate(
    () => window.saved.shows[window.saved.active].list,
  );
  assert.equal(data.tracks[0].options.offset, 500);
  assert.equal(data.tracks[1].options.offset, -3000);
  assert.equal(data.tracks[1].options.canvasRatio, "40:17");
  assert.deepEqual(errors, []);
  console.log(
    "Undo by drag (block, slider, corner, redo, no-op), perspective scaling, font sync, stable drag at 150/175/200%, single motion commit/undo, paused and negative offsets, per-song ratio inheritance and export OK",
  );
} finally {
  await browser.close();
}
