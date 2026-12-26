// Chromium exercises the phone layout and a mock capability reply. No Android OS is emulated.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const b = await chromium.launch();
try {
  const page = await b.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const body = readFileSync("dist/index.html");
  await page.route("https://stage.invalid/index.html", (r) =>
    r.fulfill({ contentType: "text/html", body }),
  );
  await page.addInitScript(() => {
    window.StageAndroid = {
      request(id, op, msg) {
        const { width } = JSON.parse(msg);
        queueMicrotask(() =>
          window.__stageReply(
            id,
            true,
            op === "capable" ? width <= 1920 : null,
          ),
        );
      },
    };
  });
  await page.goto("https://stage.invalid/index.html");
  const click = (name, scope = page) =>
    scope.getByRole("button", { name, exact: true }).click();
  const overflow = async (scope) =>
    assert(await scope.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await page.locator(".art").waitFor();
  await page.waitForTimeout(700);
  const title = await page.locator(".album h1").innerText();
  assert.equal(title, "落日来信");
  await page.evaluate(() => window.__stageBack());
  await overflow(page.locator(".studio"));
  await click("布局");
  await click("编辑双区块画布");
  const e = page.locator(".canvasEdit");
  await overflow(e);
  await e.getByLabel("画布比例").selectOption("9:16");
  await click("内收", e);
  await click("歌词", e);
  await click("柔光", e);
  await e.getByLabel("不透明度").fill("82");
  await page.waitForTimeout(500);
  await click("应用", e);
  await click("导出视频");
  const d = page.locator(".render-modal");
  await overflow(d);
  await d.getByLabel("分辨率").selectOption("2160");
  await page.getByText(/本机编码器不支持/).waitFor();
  assert(await d.getByRole("button", { name: "开始合成" }).isDisabled());
  await d.getByLabel("分辨率").selectOption("1080");
  assert.equal(await d.locator(".canvasSummary strong").innerText(), "9:16");
  await page.waitForTimeout(300);
  assert(!(await d.getByRole("button", { name: "开始合成" }).isDisabled()));
  await d.evaluate((el) => (el.scrollTop = 0));
  await click("关闭导出", d);
  await page.locator(".songs").getByText("深蓝电台").click();
  assert.equal(await page.locator(".album h1").innerText(), "深蓝电台");
  assert.deepEqual(errors, []);
  console.log(
    "Mobile portrait controls, dimensions, mock codec availability, sample presets OK",
  );
} finally {
  await b.close();
}
