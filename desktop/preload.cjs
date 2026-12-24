const { contextBridge, ipcRenderer, sharedTexture } = require("electron");
contextBridge.exposeInMainWorld("stageHost", {
  textureAPI: !!sharedTexture?.setSharedTextureReceiver,
  invoke: (name, data) => ipcRenderer.invoke("stage", name, data),
});
function deliver(surface, frame) {
  window.postMessage({ surface, frame }, "*", [frame]);
}
ipcRenderer.on("pixels", (_, surface, data, width, height) => {
  try {
    deliver(
      surface,
      new VideoFrame(data, {
        format: "BGRA",
        codedWidth: width,
        codedHeight: height,
        timestamp: 0,
      }),
    );
  } catch (e) {
    window.postMessage({ surface, error: String(e) }, "*");
  }
});
ipcRenderer.on("stage-error", (_, surface, error) =>
  window.postMessage({ surface, error }, "*"),
);
if (sharedTexture?.setSharedTextureReceiver) {
  sharedTexture.setSharedTextureReceiver(
    async ({ importedSharedTexture: tex }, surface, index, width, height) => {
      let input;
      try {
        input = tex.getVideoFrame();
        const pixel = new Uint8Array(16);
        await input.copyTo(pixel, {
          rect: { x: 0, y: height, width: 2, height: 2 },
          format: "RGBA",
        });
        const tag =
          (pixel[0] >> 4) + 16 * (pixel[1] >> 4) + 256 * (pixel[2] >> 4);
        if (tag !== ((index + 1) & 4095)) {
          ipcRenderer.send("stale", surface, index);
          return;
        }
        deliver(
          surface,
          new VideoFrame(input, {
            visibleRect: { x: 0, y: 0, width, height },
            displayWidth: width,
            displayHeight: height,
            timestamp: 0,
          }),
        );
      } catch (e) {
        ipcRenderer.send("texture-failed", surface, String(e));
      } finally {
        input?.close();
        tex.release();
      }
    },
  );
  ipcRenderer.send("has-textures");
}
