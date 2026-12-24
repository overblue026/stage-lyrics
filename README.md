# Stage Lyrics · 离线舞台歌词播放器

在一台电脑上播放伴奏，把 **Apple Music 风格的逐字歌词** 投到舞台 LED 大屏。操作员在主屏选歌、看倒计时和下一句，观众在副屏只看到选定的舞台画面。支持单屏全屏展示，还能在断网时把歌词、伴奏和视频背景合成 **MP4 或 WebM 歌词视频**。

**Stage Lyrics is an offline lyrics player for live shows, karaoke and rehearsals.** Project synchronized TTML, LRC or YRC lyrics on a second screen while controlling the backing track from your laptop. Export lyric videos offline in landscape, portrait or custom sizes up to 4K. No account or local server required.

[**下载离线版 ZIP**](https://github.com/overblue026/stage-lyrics/releases/latest/download/Stage-Lyrics.zip)　·　[所有版本](https://github.com/overblue026/stage-lyrics/releases)　·　[English guide](README.en.md)　·　[问题反馈](https://github.com/overblue026/stage-lyrics/issues)

![Stage Lyrics 离线播放器实录，歌词随时间逐字点亮、弹性滚动，专辑封面与进度条位于左侧](docs/images/preview.webp)

> 推荐用电脑端 Chrome 或 Edge。解压后双击 **打开播放器.html**，按 **S** 打开控制台。两个原创示例可无声预演，正式播放需要自己的音频和同步歌词。

## 你想怎么用

| 场景 | 推荐设置 |
| --- | --- |
| 校园晚会、音乐节、年会独唱 | 选「布局 → 经典」，左侧显示专辑图、歌名、歌手和进度条，右侧滚动歌词。 |
| LED 大屏已经有舞美视频 | 选「布局 → 舞台」，再到「背景」导入 MP4 或 WebM。视频静音循环，歌词可放左侧、中央或右侧。 |
| 双人对唱、合唱或卡拉 OK | 导入带声部和和声标记的 TTML。主唱左右分区，背景人声以小字跟唱。 |
| 只有一块投影幕或排练提词屏 | 选「布局 → 沉浸」，居中放大歌词。用空格控制，按 F 全屏。 |

| 双声部与小字和声 | 只显示歌词，给舞美留出空间 |
| --- | --- |
| ![TTML 双人对唱随声部左右切换，小字同步显示背景和声](docs/images/duet.jpg) | ![隐藏专辑封面和进度条，歌词靠右显示的舞台模式](docs/images/lyrics-only.jpg) |

## 从下载到第一首歌

1. 从 [Releases](https://github.com/overblue026/stage-lyrics/releases/latest) 下载 **Stage-Lyrics.zip**，完整解压。GitHub 自动提供的 Source code 压缩包需要自行构建。
2. 双击 `打开播放器.html`。按 **S** 或在画面上右击打开控制台。想先看效果，直接按空格，默认等待 10 秒后从示例片段开始。按 **R** 可回到开头。
3. 在左侧「演出曲单」点 **＋** 添加曲目。在右侧「曲目」填写歌名、歌手，导入音频、同步歌词和封面。可以把两首无声示例从曲单中移除。
4. 点 **保存**，第一次选择一个空文件夹。播放器会把新导入的素材和 `playlist.json` 写入其中。下次打开网页，按 **S → 打开文件夹**，选包含清单的目录。
5. 点 **演出前检查**，确认曲目没有缺失素材。播放几十秒，检查音响、歌词和投影的同步情况。

已有按歌曲分好的素材也能批量导入。打开下面的「我的演出」文件夹，没有清单时播放器会扫描根目录和一级歌曲子目录。

```text
我的演出/
├── 开场曲/
│   ├── music.mp3
│   ├── lyrics.ttml
│   ├── cover.jpg
│   └── background.mp4
└── 返场曲/
    ├── music.wav
    └── lyrics.lrc
```

## 怎样让电脑显示控制台，投影只放歌词

![Stage Lyrics 中文控制台，主屏展示曲单、舞台实时预览、播放时间、当前与下一句歌词及歌词样式参数](docs/images/console.jpg)

将系统显示方式设为 **扩展**。在控制台点「独立舞台」，允许浏览器弹出窗口，把新窗口拖到大屏，在新窗口按 **F**。主窗口保持打开且可见，音频只从主窗口播放。演出开始前点「锁定」，防止误切歌、拖动进度条或更改设置。

| 快捷键 | 现场操作 |
| --- | --- |
| 空格 / 点击封面 | 首次播放和重播默认等待 10 秒。等待中再按取消，播放中立即暂停，暂停后立即续播。 |
| S / 右键 | 打开控制台。单屏用 S 返回舞台。 |
| F | 当前窗口进入或退出全屏 |
| ← / → | 后退或前进 5 秒 |
| Shift + ← / → | 切换曲目，停在开头等待起播 |
| R | 回到开头待机 |
| B | 黑屏或恢复，音乐继续 |

在「其他」可把起播延迟设为 0 至 30 秒。音频结束后歌词淡出，显示「结束」里填写的演唱者、乐队或致谢信息，直到手动切歌或重播。

## 如何把逐字歌词和伴奏合成 MP4 或 WebM

按 **S → 导出视频**，选择画幅、分辨率和帧率。拖动时间条检查预览，点 **开始合成**。浏览器在本地逐帧生成歌词视频，输出尺寸独立于显示器分辨率。控制台、鼠标和 10 秒起播等待不会出现在视频里。

| 用途 | 建议设置 |
| --- | --- |
| 演出大屏、横屏 MV | 16:9，1920 × 1080 或 3840 × 2160 |
| 手机竖屏歌词视频 | 9:16，1080 × 1920。选「布局 → 沉浸」并勾选「歌词文字居中」可只显示居中歌词。 |
| 方形视频、投影或超宽 LED | 1:1、4:3、3:4、21:9，或自定义宽高。每边取 128 到 4096 的偶数，总像素不超过 4096 × 2160。 |

- 默认导出整首。也可输入秒数或用「设为起点」「设为终点」截取片段。可选 24、25、30、50、60 fps。
- 导入有权使用的本地音频后，勾选「包含歌曲音频」可按当前音量合成。没有音频也可导出无声画面。背景视频静音循环，片尾可追加 3、5、8 或 10 秒演唱者字幕。
- 使用新版桌面 Chrome 或 Edge，先试导出几秒。MP4 使用 H.264 和可选 AAC 音轨，WebM 使用 VP9 或 VP8 和可选 Opus 音轨。4K 和高帧率取决于设备编码能力。大文件建议直接写入磁盘，合成时保持窗口打开。
- 合成预览与成片使用同一套画布渲染逻辑，按歌词时间戳和当前偏移同步。字形、换行和滚动弹性可能与舞台实时画面略有差异。

![离线合成导出窗口，可预览逐字歌词视频、选择横竖画幅、分辨率与导出区间](docs/images/export.jpg)

## 歌词和媒体格式

| 文件 | 可用效果 |
| --- | --- |
| [TTML 逐字示例](src/assets/afterglow.ttml) | 逐字高亮、双声部、背景和声、翻译。效果取决于文件中实际的时间和声部标记。 |
| 增强 LRC、ESLRC、YRC | 读取文件已有的逐字或逐词时间戳 |
| 普通 LRC | 按行同步。建议用 UTF-8 编码。 |
| MP3、WAV、FLAC、M4A、OGG、AAC、Opus | 本地歌曲或伴奏，实际解码能力取决于浏览器 |
| MP4、WebM、M4V 及常见图片 | 循环视频或静态背景。也可选封面取色的流体渐变和纯色。 |

## 常见问题

**可以完全离线使用吗？**

可以。下载解压后，播放页内置脚本和样式，不需要安装 Node.js、启动服务器或登录音乐平台。曲单、歌曲和视频保存在本地。换电脑时一起复制播放器和整个演出文件夹，重新授权读取文件夹即可。

**只有 MP3，能自动生成逐字歌词吗？**

不能。播放器按已有的时间轴渲染，不识别音频、不自动搜索歌词。只有逐行歌词时可直接使用 LRC。需要逐字、分人和和声时，可以用 [AMLL TTML Tool](https://github.com/amll-dev/amll-ttml-tool) 制作或校对 TTML。

**为什么示例有歌词却没有声音？**

《落日来信》和《深蓝电台》用于预览排版和动效，包内没有录音。请在「曲目」导入有权使用的本地音频，并搭配相同版本的歌词。播放器不连接 Apple Music，也不能播放受 DRM 保护的缓存文件。

**歌词比现场声音慢，怎么调？**

在「歌词 → 歌词偏移」增加正值，让歌词提前。若歌词比声音快则使用负值。只在某段开始错位时，请检查伴奏有没有剪掉前奏或间奏。固定偏移无法校正重新剪辑的时间轴。

**能只放背景视频和歌词吗？**

可以。选「舞台」预设会隐藏封面、歌曲信息和进度条。背景视频静音循环，暂停音乐时视频继续播放，不跟随音轨跳转。

## 开发与测试

建议使用 Node.js 22.12+ 或 24 及 npm。安装开发依赖需要联网，发行版可单独离线使用。

```sh
npm ci
npm run dev
```

`npm run build` 会检查 TypeScript、生成单文件 `dist/index.html`，并生成和校验 `release/Stage-Lyrics.zip`。安装 FFmpeg 并确保命令行可用后，执行以下测试。

```sh
npm run build
npx playwright install chromium --only-shell
npm test
```

自动化测试覆盖断网本地启动、竖屏至 4K、双窗口控制、逐字歌词、10 秒延迟、暂停续播、视频循环和配置读写。视频测试会解码实际输出，检查宽高、时长、音频截取与片尾静音。文件夹测试使用浏览器私有文件系统模拟选择结果。真实音响、投影、系统权限及设备延迟请在演出场地实测。

## 致谢与许可

歌词由 [Apple Music-like Lyrics（AMLL）](https://github.com/amll-dev/applemusic-like-lyrics) 渲染，界面基于 React、TypeScript、Vite 和 Lucide。视频合成使用 [Mediabunny](https://github.com/Vanilagy/mediabunny)，AAC 软件编码使用 @mediabunny/aac-encoder 和 FFmpeg。发行包在源码的 third-party/aac-encoder 目录附有 LGPL 许可、源码链接和重建说明。Stage Lyrics 是独立项目，与 Apple Inc. 无隶属关系。代码与随附原创示例按 [AGPL-3.0-only](LICENSE) 提供，第三方组件遵循各自许可。请确认自己有权使用演出素材。
