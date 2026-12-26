// Song names alone, no audio and no third-party network in this fixture.
import { chromium } from "playwright";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const browser = await chromium.launch();
try {
  const p = await browser.newPage({
    offline: true,
    viewport: { width: 1366, height: 768 },
  });
  const calls = [],
    errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(8000);
  await p.exposeFunction("lookup", async ({ url }) => {
    calls.push(url);
    const u = new URL(url),
      name =
        u.searchParams.get("q") ||
        u.searchParams.get("track_name") ||
        u.searchParams.get("term") ||
        "";
    if (name.includes("旧曲")) await new Promise((r) => setTimeout(r, 650));
    const json = (data) => Buffer.from(JSON.stringify(data)).toString("base64");
    if (u.hostname === "api.amllhub.bikonoo.com") {
      if (u.pathname.endsWith(".ttml"))
        return readFileSync("src/assets/afterglow.ttml", "base64");
      return json({
        data: {
          hits: [
            {
              musicNames: [name],
              artists: ["测试组", "歌手乙"],
              albums: ["旅行"],
              rawLyricFile: "fixture.ttml",
            },
          ],
        },
      });
    }
    if (u.hostname === "lrclib.net")
      return json([
        {
          trackName: name,
          artistName: "测试组",
          albumName: "旅行",
          duration: 132,
          syncedLyrics: "[00:00.00]甲\n[00:02.00]乙",
        },
      ]);
    if (u.hostname === "itunes.apple.com") {
      if (u.searchParams.get("country") === "cn") return json({ results: [] });
      const title = name.includes("新曲") ? "新曲" : "風聲";
      return json({
        results: [
          {
            artistName: "測試組 & 歌手乙",
            trackName: "另曲",
            collectionName: "旅行",
            artworkUrl100: "https://test.mzstatic.com/100x100.jpg",
            trackTimeMillis: 8000,
          },
          {
            artistName: "其他",
            trackName: title,
            collectionName: "现场",
            artworkUrl100: "https://test.mzstatic.com/other.jpg",
            trackTimeMillis: 60000,
          },
        ],
      });
    }
    if (u.hostname === "test.mzstatic.com")
      return readFileSync("src/assets/midnight.jpg", "base64");
    throw Error(u.hostname);
  });
  await p.addInitScript(() => {
    window.stageHost = {
      invoke: async (op, data) => {
        if (op === "lookup") return window.lookup(data);
        if (op === "library" && data.act === "save")
          window.saved = JSON.parse(data.text);
        return op === "library" && data.act === "has" ? true : null;
      },
    };
  });
  await p.goto(pathToFileURL(resolve("dist/index.html")).href);
  await p.locator(".art").waitFor();
  await p.keyboard.press("s");
  const label = (name) => p.getByLabel(name, { exact: true }),
    click = (name) => p.getByRole("button", { name, exact: true }).click();
  const title = label("歌曲名称"),
    artist = label("歌手");
  await p.getByTitle("添加歌曲").click();
  await title.fill("风");
  await title.fill("风声");
  await p.waitForTimeout(230);
  assert.equal(calls.length, 0);
  await title.press("Enter");
  await p.getByText("已补全", { exact: true }).waitFor();
  assert.equal(await artist.inputValue(), "测试组 / 歌手乙");
  assert.equal(await label("专辑").inputValue(), "旅行");
  assert(await p.locator(".art img").isVisible());
  assert(calls.some((v) => v.endsWith("1000x1000.jpg")));
  assert.equal(await p.locator(".lyricInfo summary").innerText(), "逐字");
  assert(calls.some((v) => v.includes("country=hk")));
  await click("换版");
  assert.equal(await p.locator(".matches .concert").count(), 2);
  const alt = p.locator(".matches .concert").filter({ hasText: "现场" });
  await alt.getByRole("button", { name: "选用" }).click();
  await p.waitForFunction(
    () => document.querySelector("input[aria-label='歌手']").value === "其他",
  );
  assert.equal(await label("专辑").inputValue(), "现场");
  await click("撤销");
  assert.equal(await artist.inputValue(), "测试组 / 歌手乙");
  assert.equal(await p.locator(".lyricInfo summary").innerText(), "逐字");
  await title.fill("旧曲");
  await title.press("Enter");
  await p.waitForTimeout(60);
  await title.fill("新曲");
  await title.blur();
  await p.getByText("已补全", { exact: true }).waitFor();
  await p.waitForTimeout(910);
  assert.equal(await title.inputValue(), "新曲");
  const saved = await p.evaluate(
    () => window.saved.shows[window.saved.active].list,
  );
  const current = saved.tracks.find((t) => t.id === saved.selected);
  assert.equal(current.matched.title, "新曲");
  assert.equal(current.matched.duration, 132);
  assert(current.paths.lyrics.endsWith("ttml"));
  await title.fill("旧曲");
  await title.press("Enter");
  await p.waitForTimeout(50);
  assert.equal(await artist.inputValue(), "");
  assert.equal(await p.locator(".art img").count(), 0);
  await artist.fill("手改");
  await p.waitForTimeout(830);
  assert.equal(await artist.inputValue(), "手改");
  assert.deepEqual(errors, []);
  console.log(
    "Title-only lookup, debounce, regional artwork, TTML priority, switch, undo, manual edits and stale replies OK",
  );
} finally {
  await browser.close();
}
