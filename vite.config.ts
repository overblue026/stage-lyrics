import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";

// Pinned AMLL 0.7.2. Pass motion controls per player, including separate preview/output.
// Fail on upstream drift instead of silently losing live/export effects.
function amll(source: string) {
  const changes: [string, string][] = [
    [
      "const emp = isCJK(merged.word) ? chunk.some((word) => LyricLineBase.shouldEmphasize(word)) : LyricLineBase.shouldEmphasize(merged);",
      "const motion=this.lyricPlayer.motion; const emp = isCJK(merged.word) ? chunk.some(word=>word.endTime-word.startTime >= (motion?.sustain??1000)) : LyricLineBase.shouldEmphasize(merged);",
    ],
    [
      "word: merged,\n\t\t\t\tcharacterElements,",
      "word: merged, motion,\n\t\t\t\tcharacterElements,",
    ],
    [
      "const params = calculateEmphasizeParams(options);",
      "const params = calculateEmphasizeParams(options); const m=options.motion; if(m){ params.amount=Math.min(1.55,params.amount*m.enlarge/100+Math.max(0,m.enlarge-100)*.003); params.blur=Math.min(.95,params.blur*m.glow/100+Math.max(0,m.glow-100)*.0025); params.lift=m.lift/100; }",
    ],
    [
      "function generateFloatKeyframes(isBG)",
      "function generateFloatKeyframes(isBG, lift=1)",
    ],
    ["-(y * .05 + x * up)", "-lift * (y * .05 + x * up)"],
    [
      "generateFloatKeyframes(isBG);",
      "generateFloatKeyframes(isBG,params.lift);",
    ],
    [
      "createFloatAnimation(mainWordEl, {",
      "createFloatAnimation(mainWordEl, {motion:this.lyricPlayer.motion,",
    ],
    [
      "const a = wordEl.animate([{ transform:",
      "up *= (options.motion?.lift??100)/100; const a = wordEl.animate([{ transform:",
    ],
    [
      "this.highlightExitedAt = performance.now();",
      "this.highlightExitedAt = window.__frameMs ?? performance.now();",
    ],
    [
      "this.isReady && performance.now() - this.highlightExitedAt",
      "this.isReady && (window.__frameMs ?? performance.now()) - this.highlightExitedAt",
    ],
  ];
  for (const [a, b] of changes) {
    if (!source.includes(a)) throw Error("AMLL API mismatch " + a);
    source = source.replace(a, b);
  }
  return source;
}
const personal = process.env.STAGE_CATALOG;
const presets = personal
  ? JSON.parse(readFileSync(resolve(personal, "catalog.json"), "utf8"))
  : null;
export default defineConfig({
  base: "./",
  optimizeDeps: { exclude: ["@applemusic-like-lyrics/core"] },
  plugins: [
    {
      name: "stage-runtime",
      enforce: "pre",
      transform(code, id) {
        if (id.endsWith("/amll-core.mjs")) return amll(code);
        if (personal && id.endsWith("/src/library.ts")) {
          const path = (name: string) =>
            JSON.stringify(resolve(personal, name));
          return code
            .replace('"./catalog.json"', path("catalog.json"))
            .replace(
              /"\.\/assets\/(afterglow|midnight)([^"]*)"/g,
              (_, name, ext) =>
                path(
                  "assets/" + presets[name === "afterglow" ? 0 : 1].id + ext,
                ),
            );
        }
        if (personal && id.endsWith("/src/flow.ts"))
          return code.replace('"midnight"', JSON.stringify(presets[1].id));
      },
    },
    viteSingleFile(),
  ],
  esbuild: { jsx: "automatic" },
  build: {
    target: ["chrome115", "safari16.5"],
    cssTarget: ["chrome115", "safari16.5"],
    modulePreload: false,
    rollupOptions: { output: { format: "iife" } },
  },
});
