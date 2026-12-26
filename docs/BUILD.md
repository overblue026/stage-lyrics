# 构建与验证

Windows、Android 与 iOS 共用舞台布局、AMLL 动画和离线资源。内部的 `dist/index.html` 是应用资源，文件夹桥接、合成和文件写入由客户端提供。无需网站或服务器。

建议用 Node.js 22.12+ 或 24、npm 和 Git。先运行以下命令。

```sh
npm ci
npm run build
```

## Windows x64

```sh
npm run windows
```

此脚本通过 curl 下载 Electron 45.8.2 官方 Windows x64 归档并核对 SHA-256，可从 Linux 打包。离线准备依赖时，指定 `ELECTRON_WINDOWS` 指向对应的 ZIP。结果在 `release/Stage-Lyrics-Windows-x64.zip`。运行时无需单独安装 Node、Chrome 或 FFmpeg。

## Android

在 Linux 安装 JDK 21、Android SDK Platform 35、Build Tools 35.0.0、Kotlin 2.1.21 命令行编译器、zip 和 OpenSSL。设置 `ANDROID_HOME` 与 `KOTLIN_HOME` 指向 SDK 和 Kotlin 的根目录。也可用 `ANDROID_JAR`、`BUILD_TOOLS` 和 `KOTLIN_LIB` 分别指定平台 jar、工具目录和包含编译器及标准库的 lib 目录。

```sh
npm run android
```

`android/build.sh` 用 aapt2 编译资源，用 Kotlin 和 D8 编译字节码，最后执行 zipalign、apksigner 签名和验签。结果在 `release/Stage-Lyrics-Android.apk`。旧版 D8 可能提示 Kotlin 元数据版本较新，应用不依赖 Kotlin 反射。首次打包在 `~/.stage-lyrics` 生成本地签名密钥与口令。可设置 `STAGE_KEY_DIR`，请单独备份并保护该目录。升级已安装应用需要沿用签名。请勿把密钥提交到 Git。

## iOS 和 iPadOS

用 [GitHub Actions 构建未签名 IPA](IOS.md)，或在装有 Xcode 的 Mac 上运行 `npm run ios`。生成的 `release/Stage-Lyrics-iOS-Unsigned.ipa` 面向 ARM64 真机，最低系统版本为 16.5。安装前请自行签名。

## 自动测试

安装 FFmpeg、ffprobe 和匹配的 Electron 可执行文件，Linux 需可用的显示环境。将 `STAGE_ELECTRON` 指向可执行文件。安装了本地 electron npm 包时可省略此变量。

```sh
npx playwright install chromium --only-shell
npm test
```

控制台测试覆盖滑杆连续拖动、逐次撤销、透视字号、画幅继承、暂停校时与歌名补全。舞台测试覆盖离线播放、10 秒起播、暂停续播、双窗口、曲目和素材文件夹。导出测试由 Playwright 操作 Electron，替换系统文件选择对话框，实际生成并解码 MP4 与 WebM。默认使用无声测试音轨。设置 `STAGE_DIAGNOSTIC_WAV` 提供本地 4 秒测试文件时，还会检查位于 1.5 到 1.72 秒的脉冲是否正确截取，片尾是否保持静音。测试不需要歌曲。

```sh
STAGE_HEIGHT=2160 STAGE_LENGTH=0.15 STAGE_ONLY=1 npm run test:export
```

这是九帧 4K60 短测。可指定 `EXPORT_CHECK` 为已有目录以保留产物。无 GPU 的隔离测试容器可用 `STAGE_SOFTWARE=1`，仅测试启动时关闭 GPU 与 Chromium 沙箱。正常应用保持沙箱开启。

## 上机复核

1. 在 Windows 分别检查默认与兼容模式，点「副屏」，拖至扩展屏全屏。每个画幅播放数秒，检查左侧引入圆点、歌词延音及小字和声。
2. 安卓开启飞行模式，测试长按、系统目录授权、横竖屏切换和双指缩放。接上支持独立显示的外屏，检查主副屏同步及断开恢复。
3. 用同一个项目分别导出短片和整首，核对文件大小、色彩、首尾音画、循环视频、取消清理和存储不足时的提示。安卓视频保存在 `Movies/Stage Lyrics`。实际可选规格还取决于编码器、显存、散热和空间。

## 产物检查

同时构建 Windows 和 Android 客户端后，运行 `python3 scripts/verify.py`（Python 3.11+）检查归档完整性、Windows x64 可执行文件头、APK 内的类、两个客户端所含的舞台资源与许可是否匹配。输出是两个发行包的 SHA-256 值。手机界面测试使用 Chromium 竖屏视口和模拟的编码能力响应，设备验证仍需以上真机步骤。

## 2.1.1 导出验证与故障定位

[查看导出验证和限制](PERFORMANCE.md)。使用 `PIXELS_ONLY=1 npm run test:compare` 可以只跑整幅像素对照，同样需要指定 `STAGE_BASE`。

先构建 2.1.1 和基准版本 `414b9dc`。比较时使用相同的操作系统、字体、资源、编码器、缩放和显示环境。应用无需开启诊断即可导出。

```sh
npm run test:library
STAGE_BASE=/path/to/base/dist/index.html npm run test:compare
npm run test:bench
SCENES=flow FPS=24 HEIGHTS=480 CLIP=132 RUNS=1 npm run test:bench
```

- 曲库测试用本机生成的测试音视频和模拟曲库响应，覆盖曲单恢复、自动暂停、素材去重、混排与淡化、APNG 和 WebP 定位、匹配隐私。需要支持 libwebp_anim 和 VP9 的 FFmpeg。
- 对照测试使用相同的逐帧时钟，在原始画面进入编码器前核对输出顺序、活动行、遮罩、流体像素以及一段完整画面的截图。固定浏览器原生动画的壁钟速率，在每次采样后等到布局和绘制完成，再发送下一帧。自带压力素材覆盖快速换行、延音、和声、间奏和无 Worker 的路径。
- 性能测试默认使用 0.2 秒短片，先预热一次，再测试三次取中位数。短片包含创建窗口等固定成本。可设置 `CLIP`（秒）、`FPS`、`HEIGHTS`、`SCENES=flow,image,solid,video` 和 `RUNS`。比较基准版本时在该工作树运行同一份 `test/bench.mjs`。测试日志的 ms 从点击到显示成功，peak 是每 200 毫秒采样的最大单进程工作集，单位 KiB。仅在单组测试中使用 `BENCH_SAVE` 指定全新文件路径保存成片。
- 在控制台页面将 `localStorage["stage21.diagnostics"]` 设为 `"true"` 可查看下一次成功导出的 `window.__stageStats`。设回 `"false"` 关闭。应用总时间从选定输出位置至保存完成。阶段计时包含准备、舞台初始化、背景阻塞、动画计算、画面获取与编码等待，以及最终保存。预热计入初始化，Worker 时间与渲染重叠，画面获取和编码等待取逐帧总时间扣除动画和背景的差值。该值还包括进程通信和调度。
