# Stage Lyrics — offline lyrics player for live performances

[简体中文](README.md) · [Download the portable ZIP](https://github.com/overblue026/stage-lyrics/releases/latest/download/Stage-Lyrics.zip) · [Releases](https://github.com/overblue026/stage-lyrics/releases) · [Report an issue](https://github.com/overblue026/stage-lyrics/issues)

Stage Lyrics plays a local backing track and projects synchronized lyrics onto a second screen. The operator gets a setlist, a live preview, a countdown and the next line. The audience sees only the stage layout. It also works on one screen for rehearsals and karaoke.

![A local song playing with word-by-word highlighting and a fluid album background](docs/images/preview.webp)

## Run a show without Wi-Fi

1. Download **Stage-Lyrics.zip** from Releases and extract it. Choose the packaged ZIP, since GitHub's source archives require a build.
2. Open **打开播放器.html** in desktop Chrome or Edge. Press **S** or right-click the stage to open the console. The interface is in Simplified Chinese. The two original demos are silent so you can check the display without a recording.
3. Click **＋** in the setlist. In **曲目** (track), add your local audio, timed lyrics and cover. Use **保存** (save) and select an empty folder to store the media and playlist together.
4. Set the operating system to **Extend** displays. Click **独立舞台** (separate stage), allow the popup, move it to the projector or LED wall and press **F** in that window. Keep the main window open and visible. Only the main window outputs audio.
5. Click **演出前检查** (preflight), then rehearse with the actual speakers and screen. Click **锁定** (lock) to prevent accidental seeking, song changes and edits.

To move to another computer, copy the HTML file and the entire saved folder together. On the new computer, open the HTML, press **S**, click **打开文件夹** (open folder) and choose the directory containing `playlist.json`. The browser may ask for permission again.

![Operator view with setlist, live preview, next line and lyric settings](docs/images/console.jpg)

## Controls

| Key | Action |
| --- | --- |
| Space or cover click | Start after a 10-second delay. Press again to cancel. Pause and resume are immediate. |
| S | Open the console or return to the stage in single-screen mode |
| F | Toggle fullscreen in the current window |
| Left / Right | Seek by five seconds |
| Shift + Left / Right | Cue the previous or next song without autoplay |
| R | Reset to the beginning |
| B | Black out the stage while audio continues |

The **其他** tab changes the start delay from 0 to 30 seconds. The **结束** tab sets performer credits. They stay on screen at the end until you cue another track or restart.

## Choose a layout

- **经典** (classic) places the cover, title and artist on the left and scrolling lyrics on the right.
- **舞台** (stage) hides the cover, metadata and progress bar. Add a video under **背景** (background). It loops silently, independently of the song. You can align the lyric area left, center or right.
- **沉浸** (immersive) centers the lyrics for a dedicated projector or confidence monitor.

![Stage layout with a clear area on the left and timed lyrics on the right](docs/images/lyrics-only.jpg)

## Export a synchronized lyric video offline

Press **S → 导出视频** (export video) and scrub the preview. Pick an aspect ratio, resolution and frame rate, then click **开始合成** (start export). The app renders each frame locally. The output is independent of your screen dimensions and excludes the countdown and controls.

- Choose 16:9 for a stage screen, 9:16 for a phone, or 1:1, 4:3, 3:4 or 21:9. Custom sizes accept even dimensions from 128 to 4096 with up to 4096 × 2160 pixels in total. For centered text without the cover, choose **沉浸** and enable **歌词文字居中**.
- Export a full track or set a start and end time in seconds. You can append 3, 5, 8 or 10 seconds of silent credits. The background video loops silently. Include your local recording at the selected volume or export without audio.
- Choose MP4 (H.264, optional AAC) or WebM (VP9 or VP8, optional Opus) at 24, 25, 30, 50 or 60 fps. Try a short clip first. 4K depends on the browser and hardware. For large files, use **直接写入磁盘** to write directly to disk. Keep the window open.
- Preview and export share a canvas renderer and use the current lyric timing and offset. Text wrapping and motion can differ slightly from the live display.

![Offline lyric video compositor showing aspect ratios, output sizes and clip controls](docs/images/export.jpg)

## Files and synchronization

| Input | Support |
| --- | --- |
| [TTML sample](src/assets/afterglow.ttml) | Word timing, alternating duet lines, smaller backing vocals and translations when present in the file |
| Enhanced LRC, ESLRC, YRC | Word or syllable timing supplied by the file |
| Standard LRC | Line timing, preferably UTF-8 |
| Audio | MP3, WAV, FLAC, M4A, OGG, AAC, Opus, subject to browser support |
| Background | MP4, WebM, M4V, still images, solid color or a moving cover-derived gradient |

For a show with several tracks, create one subfolder per song. Put `music.mp3`, `lyrics.ttml`, `cover.jpg` and optionally `background.mp4` in each. Open the parent directory from the console. Without an existing playlist, the app scans the root and its immediate subfolders.

**Do I need an Apple Music account?** No. Stage Lyrics reads local media and uses [AMLL](https://github.com/amll-dev/applemusic-like-lyrics) for Apple Music–style lyric animation. It does not access streaming accounts or play DRM-protected files.

**Can it generate lyrics from audio?** It renders timestamps you provide. For custom word timing, duet and harmony annotations, see [AMLL TTML Tool](https://github.com/amll-dev/amll-ttml-tool).

**How do I compensate for sound system latency?** In **歌词** (lyrics), adjust **歌词偏移** (offset). Positive values show lyrics earlier. Negative values show them later. If the timing jumps after a cut, use a matching recording or retime that section.

## Build and test

Use Node.js 22.12+ or 24 and npm. Development dependencies require a network connection. The packaged player runs directly from disk.

```sh
npm ci
npm run dev
```

For a release build and browser tests, install FFmpeg on your PATH and run the following commands.

```sh
npm run build
npx playwright install chromium --only-shell
npm test
```

The build produces `dist/index.html` and `release/Stage-Lyrics.zip`. Playwright exercises the local file offline, two browser windows, responsive layouts up to 4K, playback, seeking, looping video, credits and configuration export. Export tests decode the generated files to check dimensions, duration, audio trim and silent credits. A separate loopback test uses browser file handles in origin-private storage in place of a native folder chooser.

## License

Stage Lyrics is an independent project with no affiliation to Apple Inc. The code and original demo assets are available under [AGPL-3.0-only](LICENSE). Video export uses [Mediabunny](https://github.com/Vanilagy/mediabunny) and the @mediabunny/aac-encoder FFmpeg fallback. The release includes LGPL notices, source links and rebuild instructions under third-party/aac-encoder in the source folder. Third-party components retain their own licenses. Use media you have permission to perform and display.
