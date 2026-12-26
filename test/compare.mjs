// STAGE_BASE is a production build from 93b4115, using the same local assets.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { build } from "esbuild";
const { STAGE_BASE, SMOKE } = process.env;
assert(STAGE_BASE, "Set STAGE_BASE to the 93b4115 index.html");
const defaults = Function(
  "return " +
    readFileSync("src/library.ts", "utf8").match(
      /export const defaults = (\{[\s\S]*?\n\});/,
    )[1],
)();
const songs = JSON.parse(readFileSync("src/catalog.json", "utf8"));
const browser = await chromium.launch({
  args: ["--disable-dev-shm-usage", "--allow-file-access-from-files"],
});
let total = 0;
async function capture(url, job, images) {
  const { width, height, fps, to, from, tail } = job.plan;
  const n = Math.ceil((to - from + tail) * fps - 1e-7);
  const page = await browser.newPage({
    viewport: { width, height: height + 4 },
  });
  try {
    await page.addInitScript(() => {
      window.BroadcastChannel = class {
        constructor() {
          window.bus = this;
        }
        postMessage(m) {
          if (m.error) window.err = m.error;
          if (m.ready) window.start = true;
          if (m.stats) window.stats = m.stats;
        }
      };
    });
    // Freeze incidental wall-clock advancement between paints on both builds.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Animation.setPlaybackRate", { playbackRate: 0 });
    await page.goto(pathToFileURL(resolve(url)) + "?surface=test");
    await page.evaluate(
      async (job) => window.bus.onmessage({ data: { job } }),
      job,
    );
    await page.waitForFunction(() => window.start || window.err);
    const results = [];
    for (let i = 0; i < n;) {
      const end = images ? i + 1 : Math.min(n, i + 60);
      results.push(
        ...(await page.evaluate(
          async ({ i, end }) => {
            const rows = [];
            for (; i < end; i++) {
              await window.bus.onmessage({ data: { index: i } });
              if (window.err) throw Error(window.err);
              const dom = document.querySelector(".lyrics .dom");
              const active = Array.from(
                dom?.querySelectorAll(
                  '[class*="_gradientMask"] [class*="_lyricMainLineBright"]',
                ) || [],
              );
              const states = active.map((l) => [
                l.textContent,
                l
                  .getAnimations({ subtree: true })
                  .filter((a) => a.id.startsWith("fade-word-"))
                  .map((a) => [a.id, a.currentTime, a.playState]),
              ]);
              const flow = document.querySelector("canvas.flow");
              const pixels = flow
                ?.getContext("2d")
                .getImageData(0, 0, 108, 68).data;
              let hash = 0;
              if (pixels)
                for (let j = 0; j < pixels.length; j++)
                  hash = Math.imul(hash ^ pixels[j], 16777619);
              rows.push([
                window.__frameMs,
                document.querySelector("#frame-number").style.backgroundColor,
                states,
                hash,
              ]);
              // Next native request arrives in a new task after paint and ResizeObserver delivery.
              await new Promise((done) =>
                requestAnimationFrame(() => setTimeout(done, 0)),
              );
            }
            return rows;
          },
          { i, end },
        )),
      );
      if (images)
        images.push(
          await page.screenshot({ clip: { x: 0, y: 0, width, height } }),
        );
      i = end;
    }
    return { results, stats: await page.evaluate(() => window.stats) };
  } finally {
    await page.close();
  }
}
try {
  const parser = await browser.newPage();
  await parser.addScriptTag({
    content: (
      await build({
        stdin: {
          resolveDir: process.cwd(),
          contents:
            'import {parseTTML} from "@applemusic-like-lyrics/lyric";window.parse=parseTTML',
        },
        bundle: true,
        write: false,
      })
    ).outputFiles[0].text,
  });
  const cases = SMOKE
    ? [[0, 79, 79.25, 24]]
    : [
        [0, 24, 32, 24],
        [0, 44, 54, 25],
        [0, 76, 90, 30],
        [1, 44, 52, 50],
        [1, 86, 94, 60],
        [0, 130, 132, 30, 2],
        [1, 130, 132, 24, 2],
        [0, 79, 79.25, 24, 0, true],
        [2, 0, 16, 24],
      ];
  const selected = process.env.PIXELS_ONLY
    ? cases.filter((row) => row[5])
    : cases;
  for (const [song, from, to, fps, tail = 0, pixels = false] of selected)
    for (const precise of [false, true]) {
      const track = {
        ...(songs[song] ?? songs[0]),
        paths: {},
        options: {},
        media: {},
      };
      track.media.lyrics = {
        lines: await parser.evaluate(
          (xml) => window.parse(xml).lines,
          readFileSync(
            song === 2
              ? "test/stress.ttml"
              : "src/assets/" + track.id + ".ttml",
            "utf8",
          ),
        ),
      };
      track.media.cover = {
        url:
          "data:image/jpeg;base64," +
          readFileSync("src/assets/" + track.id + ".jpg").toString("base64"),
      };
      if (pixels) {
        // Chromium may choose different JPEG subsampling factors across two
        // launches of the same revision. Decode the test cover once and give
        // both pages the exact same lossless pixels at the displayed size.
        // The album is still rendered and the whole frame is still compared.
        track.media.cover.url = await parser.evaluate(async (url) => {
          const img = new Image();
          img.src = url;
          await img.decode();
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = Math.round(360 * 0.56);
          canvas
            .getContext("2d")
            .drawImage(img, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL("image/png");
        }, track.media.cover.url);
      }
      const s = {
        ...defaults,
        credits: "Stage Lyrics",
        backdrop: pixels ? "solid" : "flow",
      };
      if (from === 76)
        s.layouts = JSON.stringify({
          178: {
            safe: [0.04, 0.04, 0.04, 0.04],
            album: [
              [0.07, 0.12],
              [0.43, 0.16],
              [0.43, 0.83],
              [0.07, 0.88],
            ],
            verse: [
              [0.5, 0.13],
              [0.94, 0.06],
              [0.94, 0.94],
              [0.5, 0.87],
            ],
          },
        });
      const [width, height] = fps === 50 ? [360, 640] : [640, 360];
      const job = {
        track,
        s,
        duration: song === 2 ? 16 : 132,
        diagnostics: true,
        workAhead: song !== 2,
        plan: { width, height, from, to, tail, fps, precise },
      };
      const a = pixels ? [] : null,
        b = pixels ? [] : null;
      const old = await capture(STAGE_BASE, job, a);
      const now = await capture("dist/index.html", job, b);
      const n = old.results.length;
      const diff = old.results.findIndex(
        (row, i) => JSON.stringify(row) !== JSON.stringify(now.results[i]),
      );
      if (diff !== -1) {
        const a = JSON.stringify(old.results[diff]),
          b = JSON.stringify(now.results[diff]),
          j = Array.from(a).findIndex((c, i) => c !== b[i]);
        console.log(
          "Mismatch",
          diff,
          j,
          a.slice(j - 60, j + 110),
          b.slice(j - 60, j + 110),
        );
      }
      assert.equal(diff, -1);
      assert.equal(now.stats.warm, 40);
      assert.equal(now.stats.output, n);
      if (!pixels) {
        assert.equal(now.stats.flowHits + now.stats.flowFallbacks, n);
        if (song === 2) assert.equal(now.stats.flowHits, 0);
      }
      assert.equal(
        now.stats.intermediate,
        precise ? (Math.ceil(60 / fps) - 1) * (n - 1) : 0,
      );
      if (pixels) assert.equal(a.filter((v, i) => v.equals(b[i])).length, n);
      console.log({
        song,
        from,
        to,
        fps,
        precise,
        n,
        pixels,
        hits: now.stats.flowHits,
      });
      total += n;
    }
  console.log("Identical frames", total);
} finally {
  await browser.close();
}
