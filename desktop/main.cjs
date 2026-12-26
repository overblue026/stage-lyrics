const {
  app,
  BrowserWindow,
  ipcMain,
  sharedTexture,
  session,
  dialog,
} = require("electron");
const path = require("node:path");
const { files, cleanup } = require("./files.cjs");
const { library, lookup } = require("./library.cjs");
const index = path.join(__dirname, "../dist/index.html");
let main,
  worker,
  hasTextures = false,
  job,
  waiting = -1,
  watchdog;
app.commandLine.appendSwitch("force-device-scale-factor", "1");
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-background-timer-throttling");
app.setName("Stage Lyrics");
const prefs = {
  nodeIntegration: false,
  contextIsolation: true,
  sandbox: true,
  backgroundThrottling: false,
};
function protect(win, allowPopup = false) {
  win.setMenuBarVisibility(false);
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) =>
    allowPopup && url === "about:blank"
      ? {
          action: "allow",
          overrideBrowserWindowOptions: {
            autoHideMenuBar: true,
            backgroundColor: "#16141f",
            webPreferences: prefs,
          },
        }
      : { action: "deny" },
  );
  win.webContents.on("did-create-window", (child) => protect(child));
}
function stop() {
  clearInterval(watchdog);
  waiting = -1;
  job = null;
  const view = worker;
  worker = null;
  if (view && !view.isDestroyed()) view.destroy();
}
function error(message) {
  if (job && !main.isDestroyed())
    main.webContents.send("stage-error", job.key, message);
}
function deliverBitmap(j, image, index) {
  const { width: w, height: h } = j;
  const size = image.getSize();
  if (size.width !== w || size.height !== h + 4) return;
  const b = image.toBitmap();
  const n = w * h * 4;
  const tag = (b[n + 2] >> 4) + 16 * (b[n + 1] >> 4) + 256 * (b[n] >> 4);
  if (tag !== ((index + 1) & 4095)) return;
  waiting = -1;
  main.webContents.send("pixels", j.key, b.subarray(0, n), w, h);
}
async function deliverGPU(j, texture, index) {
  waiting = -1;
  let imported;
  try {
    imported = sharedTexture.importSharedTexture({
      textureInfo: texture.textureInfo,
      allReferencesReleased: () => texture.release(),
    });
    await sharedTexture.sendSharedTexture(
      { frame: main.webContents.mainFrame, importedSharedTexture: imported },
      j.key,
      index,
      j.width,
      j.height,
    );
  } catch (e) {
    if (!imported) texture.release();
    hasTextures = false;
    error("显卡共享纹理失败，重试将使用兼容模式。" + e.message);
  } finally {
    imported?.release();
  }
}
function mine(ev) {
  return (
    main &&
    !main.isDestroyed() &&
    ev.sender === main.webContents &&
    ev.senderFrame === ev.sender.mainFrame
  );
}
ipcMain.on("has-textures", (ev) => {
  if (mine(ev)) hasTextures = true;
});
ipcMain.on("texture-failed", (e, key, why) => {
  if (mine(e) && job?.key === key) {
    hasTextures = false;
    error("图形驱动不支持共享纹理，请重试兼容模式。" + why);
  }
});
ipcMain.on("stale", (e, key, index) => {
  if (mine(e) && job?.key === key) {
    waiting = index;
    worker.webContents.invalidate();
  }
});
ipcMain.handle("stage", async (ev, op, d) => {
  if (!mine(ev)) throw Error("仅控制台可访问本地文件");
  if (op === "closedReady") {
    if (
      !d.failed ||
      dialog.showMessageBoxSync(main, {
        type: "warning",
        buttons: ["继续编辑", "放弃更改并退出"],
        defaultId: 0,
        cancelId: 0,
        message: "保存失败，仍要退出吗？",
      }) === 1
    ) {
      if (!main.isDestroyed()) main.destroy();
    }
    return;
  }
  if (op === "library") return library(d);
  if (op === "lookup") return lookup(d.url);
  if (op === "openSurface") {
    stop();
    const { width, height, fps, key } = d;
    if (
      ![width, height].every(
        (n) => Number.isInteger(n) && n >= 128 && n <= 4096,
      ) ||
      width * height > 4096 * 2160 ||
      ![24, 25, 30, 50, 60].includes(fps) ||
      !/^[-0-9a-f]{36}$/.test(key)
    )
      throw Error("导出参数无效");
    job = d;
    const gpu =
      process.platform === "win32" &&
      hasTextures &&
      !!sharedTexture &&
      app.getGPUFeatureStatus().gpu_compositing?.startsWith("enabled") &&
      !d.compatible;
    const view = (worker = new BrowserWindow({
      show: false,
      frame: false,
      enableLargerThanScreen: true,
      useContentSize: true,
      width,
      height: height + 4,
      webPreferences: {
        ...prefs,
        offscreen: gpu ? { useSharedTexture: true } : true,
      },
    }));
    protect(view);
    view.setContentSize(width, height + 4);
    view.webContents.setFrameRate(120);
    let checked = false;
    view.webContents.on("paint", (event, dirty, image) => {
      const texture = event.texture;
      if (waiting < 0 || worker !== view) {
        texture?.release();
        return;
      }
      if (!checked) {
        checked = true;
        const size = texture?.textureInfo?.codedSize ?? image.getSize();
        if (size.width !== width || size.height !== height + 4) {
          texture?.release();
          error(
            "离屏舞台尺寸 " + size.width + " × " + size.height + " 与目标不符",
          );
          return;
        }
      }
      if (texture) void deliverGPU(d, texture, waiting);
      else deliverBitmap(d, image, waiting);
    });
    view.webContents.on("render-process-gone", () => {
      if (worker === view) error("合成窗口已中断，请降低分辨率重试");
    });
    watchdog = setInterval(() => {
      if (waiting >= 0 && worker === view) view.webContents.invalidate();
    }, 200);
    await view.loadFile(index, { query: { surface: key } });
    return gpu ? "GPU 共享纹理" : "原始像素";
  }
  if (op === "expect") {
    if (!worker || !job) throw Error("合成窗口已关闭");
    waiting = d.index;
    return;
  }
  if (op === "closeSurface") {
    stop();
    return;
  }
  return files(main, op, d);
});
app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_, __, cb) => cb(false));
  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ["http://*/*", "https://*/*"] },
    (_, cb) => cb({ cancel: true }),
  );
  main = new BrowserWindow({
    width: 1420,
    height: 890,
    minWidth: 800,
    minHeight: 540,
    autoHideMenuBar: true,
    backgroundColor: "#17151f",
    webPreferences: { ...prefs, preload: path.join(__dirname, "preload.cjs") },
  });
  protect(main, true);
  main.webContents.on("will-prevent-unload", (event) => {
    const choice = dialog.showMessageBoxSync(main, {
      type: "warning",
      buttons: ["继续编辑", "退出"],
      defaultId: 0,
      cancelId: 0,
      title: "Stage Lyrics",
      message: "仍有未保存的改动或正在执行的导出。确定退出吗？",
    });
    if (choice === 1) event.preventDefault();
  });
  main.on("close", (e) => {
    if (
      !job &&
      !main.webContents.isCrashed() &&
      !main.webContents.isLoadingMainFrame()
    ) {
      e.preventDefault();
      main.webContents
        .executeJavaScript(
          "window.__libraryReady && (window.dispatchEvent(new Event('stage-save-exit')),true)",
        )
        .then((ok) => {
          if (!ok && !main.isDestroyed()) main.destroy();
        })
        .catch(() => {
          if (!main.isDestroyed()) main.destroy();
        });
    }
  });
  main.on("closed", () => {
    stop();
    cleanup().finally(() => app.quit());
  });
  main.webContents.on("did-start-navigation", (_, __, inPlace, top) => {
    if (top && !inPlace) {
      stop();
      hasTextures = false;
      void cleanup();
    }
  });
  main.loadFile(index).catch((e) => dialog.showErrorBox("启动失败", e.message));
});
