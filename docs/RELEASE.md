# Stage Lyrics 2.1.0 · Windows x64、Android 与 iOS

- **Stage-Lyrics-Windows-x64.zip** 完整解压后运行 `Stage Lyrics.exe`。按 S 或右键打开控制台，按 F 全屏。
- **Stage-Lyrics-Android.apk** 适用于 Android 10 及以上。安装后长按舞台空白处进入控制台。请保持 Android System WebView 为较新版本。
- **Stage-Lyrics-iOS-Unsigned.ipa** 适用于 iPhone 和 iPad，安装前请按 [iOS 指南](IOS.md) 签名。

演出文件夹沿用 `playlist.json`。应用自带两组无声演示，正式演出请导入自己有权使用的伴奏和歌词。

## 主要改动

- 新增多套命名曲单、本地素材去重和自动恢复。导入音频会读取本地标签，可联网匹配歌曲资料、封面和同步歌词。音频留在本机。
- 封面、背景支持 GIF、APNG 和动态 WebP。混合轮换支持图片与静音视频按歌曲时间淡入切换。iOS 支持系统照片选择器。
- Windows 可独立调整操作界面文字。导出显示实际倍速、剩余时间与成功后的总耗时。
- 合成时使用独立的 AMLL 舞台。精确模式按帧推进逐字遮罩、延音、行间滚动、视频和片尾字幕。两档均按设备可用速度输出所有帧，默认快速。打开导出会暂停演出，返回后需手动恢复。
- 双区块画布支持安全边界、对齐吸附、四角透视、撤销和重做。专辑与歌词可单独设置不透明度、亮度、阴影和高亮光晕。
- 增强逐字上浮、延音与光效，修正引入圆点左侧裁切。导出支持自定义尺寸、24 至 60 fps、码率、片段范围和结束字幕。
- 桌面端优先使用可用的共享纹理和硬件编码，提供兼容模式。安卓端使用本地虚拟显示和 MediaCodec，视频保存至 Movies/Stage Lyrics。

## 设备与验证范围

已经在 Linux 上使用同版 Electron 检查软件路径，包括 MP4、WebM、4K 短样本和音轨同步。APK 通过编译和签名校验。未签名 IPA 已完成 ARM64 真机包结构检查和 WebKit 模拟桥接测试。Windows 显卡共享纹理、安卓实体设备上的离屏显示与编解码、现场外接屏仍需实测。4K、60 fps 可用性和速度随设备变化。建议先导出数秒检查效果。Windows 便携包未使用商业代码签名证书。

[使用指南](https://github.com/overblue026/stage-lyrics#readme) · [English](https://github.com/overblue026/stage-lyrics/blob/main/README.en.md)
