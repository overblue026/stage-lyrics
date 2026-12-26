# 在 iPhone 和 iPad 上使用 Stage Lyrics

适用于运行 iOS 或 iPadOS 16.5 及以上版本的 ARM64 真机。舞台、双区块编辑器和歌词动画来自与 Windows、Android 相同的离线资源。UIKit 负责窗口和目录授权，WKWebView 显示舞台，AVFoundation 在设备上写入 MP4。运行时无需启动服务器。

## 用 GitHub Actions 构建未签名 IPA

1. 将源码推到自己的 GitHub 仓库，保留根目录下的 `.github/workflows/ios-unsigned.yml`。推送身份需要有权写入仓库内容和工作流，仓库须允许 GitHub Actions 使用 macOS 托管运行器。工作流自身只申请读取源码的权限。
2. 首次推送到 `main` 或修改工作流、客户端和舞台源码时会自动触发。也可进入 **Actions → Build unsigned iOS IPA → Run workflow**，选择分支并运行。工作流位于默认分支后才会显示手动运行入口。
3. 打开成功的运行记录，从 **Artifacts** 下载 **Stage-Lyrics-iOS-Unsigned**。解开下载的 ZIP，保留里面的 `Stage-Lyrics-iOS-Unsigned.ipa` 和 `.ipa.sha256` 校验文件。工作流请求保留 30 天，实际时长受仓库策略限制。
4. 在 Windows PowerShell 中运行以下命令。两行摘要应一致，大小写不影响结果。

```powershell
(Get-FileHash -Algorithm SHA256 .\Stage-Lyrics-iOS-Unsigned.ipa).Hash
Get-Content .\Stage-Lyrics-iOS-Unsigned.ipa.sha256
```

工作流使用公开的无声示例。私人歌单、歌词、封面和音频留在本地，安装后再导入。构建不需要 Apple 账号、证书、私钥或描述文件。

## 签名和安装

**未签名 IPA 无法直接点开安装。** 在自己的电脑上，用可信的 iOS 签名和安装工具选择 IPA，使用自己的 Apple 开发签名身份和有效描述文件签名。开发安装需要描述文件包含目标设备。应用标识符默认为 `io.github.overblue026.stagelyrics`，可在签名工具内改为自己团队可用的标识符。

在设备上按系统提示信任电脑。开发版如需开启「开发者模式」，进入「设置 → 隐私与安全性 → 开发者模式」，按提示重启确认。应用的有效期取决于实际签名。更新安装尽量沿用相同团队和标识符，删除应用前应先把演出文件夹与成片复制到应用目录之外。

## 排练和导出

- **控制台**　长按舞台空白处约一秒。点「曲目」选择本地音频、封面和 TTML、LRC 或 YRC 歌词。封面和背景可从系统照片图库选取，混合轮换支持多选。曲单和素材自动保存在应用内。换机或卸载前点「我的演出 → 备份演出」。已有演出工程可用「更多 → 打开」直接选择包含 `playlist.json` 的目录。使用 iCloud 时，先把文件下载到本机再断网。
- **起播**　点「上台」回到干净画面。点击封面首次起播或重播默认等待 10 秒，等待期间再点可取消。播放时点一下暂停，再点立即继续。
- **布局**　在「布局 → 画幅」选好本曲比例，再点「编辑画布」，拖动封面或歌词，分别调整四角、透明度、亮度、阴影和高亮。字形大小跟随透视，选中歌词可调字号。每次拖动可单步撤销。点「应用」保存。舞台、副屏和成片使用同一画幅。
- **副屏**　接好投影，再点「副屏」。只有系统向应用提供独立外接显示场景时才能分离控制台。普通屏幕镜像会复制手机画面。
- **合成**　选择「导出」，应用暂停演出并使用精确逐帧合成。先用 1080p30 试导 5 秒。iOS 输出 H.264 MP4，有音轨时可选 AAC。视频背景建议使用本地 H.264 MP4。保持前台并预留临时空间。高分辨率、60 fps、导出耗时和温度取决于设备。可在「文件 → 浏览 → 我的 iPhone 或我的 iPad → Stage Lyrics」找到成片和单独导出的配置。

## 用 Mac 本地构建

安装完整 Xcode、Node.js 24 和 Python 3，确认 `xcrun --sdk iphoneos --show-sdk-path` 能定位真机 SDK。在源码根目录执行以下命令。

```sh
npm ci
npm run ios
npx playwright install webkit
npm run test:ios
python3 ios/verify.py release/Stage-Lyrics-iOS-Unsigned.ipa
(cd release && shasum -a 256 --check Stage-Lyrics-iOS-Unsigned.ipa.sha256)
```

打包脚本调用 Apple Clang 链接真机程序，关闭临时签名。校验程序会检查 ARM64 Mach-O 的目标平台、最低系统版本、签名命令、描述文件、应用图标和离线资源。WebKit 测试用两个独立页面和模拟的系统接口，检查触控、切歌、副屏、素材传递、透视光影、导出帧序与逐字动画。真机仍需逐项验证签名安装、文件授权、音频播放、外接投影、AVFoundation 编码、长视频和中途取消。

[返回项目说明](../README.md)
