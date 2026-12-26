// Failure paths that can be exercised without a GPU, disk error or native encoder.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const b = await chromium.launch();
try {
  const p = await b.newPage({
    viewport: { width: 1420, height: 890 },
    offline: true,
  });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.addInitScript(() => {
    window.stageHost = {
      invoke: async (op) => {
        if (op === "destination") {
          if (window.rejectSave) throw Error("Test destination error");
          return null;
        }
        return null;
      },
    };
  });
  await p.goto(pathToFileURL(resolve("dist/index.html")).href);
  await p.locator(".art").waitFor();
  await p.keyboard.press("s");
  const btn = (name) => p.getByRole("button", { name, exact: true });
  const click = (name) => btn(name).click();
  const size = (selector) =>
    p
      .locator(selector)
      .first()
      .evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
  const stage = await size(".album h1"),
    control = await size(".exportBtn");
  await p.keyboard.press("Control+=");
  assert((await size(".exportBtn")) > control);
  assert.equal(await size(".album h1"), stage);
  await p.keyboard.press("Control+0");
  assert.equal(await size(".exportBtn"), control);
  await click("更多");
  await p.getByLabel("起播延迟").fill("0");
  for (const reject of [false, true]) {
    await click("播放");
    await p.waitForTimeout(160);
    await click("导出视频");
    assert.equal(
      await p.getByRole("button", { name: /快速合成|精确逐帧/ }).count(),
      0,
    );
    const pos = await p.locator(".deskBar input").inputValue();
    await p.evaluate((x) => {
      window.rejectSave = x;
      document.querySelector(".art").click();
    }, reject);
    await click("开始合成");
    await p
      .getByText(reject ? /Test destination error/ : /已取消导出/)
      .waitFor();
    await click("关闭导出");
    await p.waitForTimeout(180);
    assert.equal(await p.locator(".now strong").innerText(), "已暂停");
    assert.equal(await p.locator(".deskBar input").inputValue(), pos);
    assert.equal(await p.locator("html.encoding").count(), 0);
  }
  assert.deepEqual(errors, []);
  console.log(
    "Control scaling, single precise mode, export cancellation, failed destination and paused external controls OK",
  );
} finally {
  await b.close();
}
