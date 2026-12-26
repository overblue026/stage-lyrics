# Stage Lyrics · Offline lyric video maker and stage player

[中文说明](README.md) · [Windows x64 portable ZIP](https://github.com/overblue026/stage-lyrics/releases/latest/download/Stage-Lyrics-Windows-x64.zip) · [Android APK](https://github.com/overblue026/stage-lyrics/releases/latest/download/Stage-Lyrics-Android.apk) · [iOS unsigned IPA guide (中文)](docs/IOS.md)

Stage Lyrics for Windows, Android, iPhone and iPad plays local backing tracks and projects Apple Music-style synchronized lyrics for live shows, karaoke, rehearsals and LED walls. It can also render MP4 or WebM lyric videos on the device. The interface is in Chinese. No subscription, server, network connection or external encoding program is needed to run it.

![Stage Lyrics with word-level highlighting and synchronized vocals](docs/images/preview.webp)

## First show

1. On Windows 10 or 11 x64, extract the entire archive and launch `Stage Lyrics.exe`. Press **S** or right-click to open the console. On Android 10 or later, install the APK and long-press an empty area of the stage. A current Android System WebView is recommended. On iOS or iPadOS 16.5+, sign the device IPA with your own development identity and provisioning profile before installation. Long-press the stage to open the console.
2. Choose 曲目 to import an audio track, cover and timed lyrics. The included examples are silent. Use recordings you have permission to play. Plain LRC provides line timing. Enhanced LRC, YRC and word-timed TTML support word highlighting. For alternating duet lines and smaller background vocals, use TTML with singer and harmony tags.
3. The app automatically saves the current show and reports save failures. Each named show has separate settings. Media is copied to a local content-addressed library. The app restores the last selection at time zero. Use 我的演出 → 备份演出 to back up the playlist with all original files. Use 更多 → 打开 to import a show, including version 1 playlists.
4. Click the cover or press Space. The first start and replay wait ten seconds by default. A second click cancels the countdown. Pause and resume are immediate. Change the delay in 更多.
5. On Windows use Extend mode, choose 副屏, move the output window onto the projector and press **F**. The console controls audio. On Android and iOS the connected display must be available as a separate presentation display.

| Keyboard | Action |
| --- | --- |
| S / F | Console / fullscreen |
| Space / R | Toggle playback / reset to start |
| Left / Right | Seek five seconds |
| Shift + Left / Right | Previous / next song |
| B | Black out the stage while audio continues |

## Import and organize

Enter just a song title under 曲目 and press Enter to fill in the best available artist, album, cover and synchronized lyrics. Use 换版 to compare alternatives or 撤销 to undo. You can also import a folder with audio, matching timed lyrics and cover art. The player reads local tags, filenames and embedded images. To fill gaps it can query the AMLL TTML database, LRCLIB and iTunes using song and artist names. Duration comparison happens locally. Audio stays on the device. Turn off 自动联网 under 曲目 → 匹配设置 for fully offline imports. Compare versions by duration and lyric preview. The player uses existing timed lyrics and does not transcribe audio.

GIF, animated WebP and APNG work as covers and backgrounds. Use 背景 → 混合轮换 to combine photos, animations and muted videos. Each entry defaults to eight seconds with a one-second fade. Set cue times and adjust crop, zoom, position and opacity individually. The sequence follows playback, seeking and export. A standalone ambient video loops independently. iOS also supports the system photo picker.

On Windows use Ctrl plus or minus to resize text, sliders and buttons and Ctrl 0 to restore the default. The stage and export keep their own typography.

## Edit the stage

Choose a per-song aspect ratio in 布局 → 画幅. New songs inherit it from the preceding song. Open 编辑画布 and position the album and lyric blocks within adjustable margins. Drag corners for perspective, pinch to resize, or use the numeric sliders. Snap to the center and adjacent edges. Hold Alt to suspend snapping. Each block has separate opacity, brightness, shadow, glow color and softness controls. Text reflows to fit the projected plane. Select 歌词 and adjust 字号 to fine-tune the font size. Each drag is a single undo step. Ctrl+Z undoes it and Ctrl+Y redoes it. Apply to save your layout.

![Perspective editor with safety guides, lyric sizing, snapping and alignment controls](docs/images/editor.jpg)

The 歌词 panel controls word lift, sustained note duration, enlargement, glow, spring behavior, blur, translations, duet and harmony display. Hide the cover for a lyrics-only layout over a looping muted video. Use 布局 → 片尾 for end credits.

## Export locally

Open 导出. The main stage, preview, external display and export share the song’s aspect ratio and text alignment. Other screen sizes use centered letterboxing. Pick an output resolution or enter one even dimension to derive the other. Choose frame rate, bitrate, in and out points, end credits and audio. Check a short excerpt before committing to a full song.

- Opening export pauses the show or cancels a pending countdown. Resume manually after completion or cancellation. All exports use precise frame stepping, with extra simulation steps at lower frame rates. The renderer waits for every frame, so slower devices may take longer than playback.
- Windows uses Electron offscreen rendering, WebCodecs and Mediabunny. Compatible drivers can share GPU textures. Use 高级 → 兼容模式 if texture sharing causes problems. Choose where to save the result.
- Android uses an app-owned virtual display, OpenGL ES, MediaCodec and MediaMuxer. The app does not record your screen. Stay in the foreground and leave space for temporary files. Look in Movies/Stage Lyrics for the result.
- iOS uses WebKit and AVFoundation for H.264 MP4 export with optional AAC audio. Find the result in Files → On My iPhone or On My iPad → Stage Lyrics. Keep the app in the foreground.
- H.264/AAC MP4 and VP8 or VP9/Opus WebM availability depends on your device. 4K and 60 fps are device-dependent. The Linux Electron software path has been tested with real outputs including a short 4K sample. The APK passes signature verification. Windows GPU sharing, Android and iOS device playback and encoding still require hardware testing.

![Offline export settings with live stage preview](docs/images/export.jpg)

## Build an unsigned iOS IPA

Push the source with `.github/workflows/ios-unsigned.yml` to the main branch or run **Actions → Build unsigned iOS IPA → Run workflow**. Download the **Stage-Lyrics-iOS-Unsigned** artifact and extract the IPA and its SHA-256 checksum. No Apple credentials are needed for this build. You must sign the IPA before installing it. On a Mac with Xcode and Node.js 24, use `npm ci` and `npm run ios` to build locally.

## Build and license

Use Node.js 22.12+ or 24 with npm. Run `npm ci`, then `npm run build`. Use `npm run windows` for the Windows archive. The Android build uses JDK 21, Android SDK 35, Kotlin 2.1.21 and `npm run android` on Linux. See [build and testing instructions](docs/BUILD.md) for environment variables, signing and validation.

Stage Lyrics uses [AMLL](https://github.com/amll-dev/applemusic-like-lyrics), React, Vite, Electron, Kotlin, Lucide and [Mediabunny](https://github.com/Vanilagy/mediabunny). See [AGPL-3.0-only](LICENSE) and the bundled NOTICE.txt for component licenses and the AAC encoder's FFmpeg source information. This independent project is unaffiliated with Apple Inc.
