import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
export default defineConfig({
  base: "./",
  plugins: [viteSingleFile()],
  esbuild: { jsx: "automatic" },
  build: {
    target: "chrome115",
    cssTarget: "chrome115",
    modulePreload: false,
    rollupOptions: { output: { format: "iife" } },
  },
});
