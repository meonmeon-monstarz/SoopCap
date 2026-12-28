# SoopCap

A Chrome extension that captures animated images (WebP/GIF/MP4) from SOOP live streams, VODs and Clips. It reads frames straight from the `<video>` element, so SOOP UI is never in the capture: hover gradients, the Clip editor's bottom gradient, chat and the cursor.

## Install (developer mode)
1. Go to `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and choose the `extension/` folder.
3. The settings page opens automatically. Pick a hotkey, a save location and a filename template.

## Usage
| Action | How |
|---|---|
| Select a region | `Scroll Lock` (configurable), then drag. Recording includes everything from the moment you pressed the key (pre-roll, up to 5s by default) |
| Force 1:1 | Hold `Shift` while dragging (always on in Arcacon Mode) |
| Whole video | Click without dragging during selection |
| Move / resize the area | Any capture box (selecting, recording, the 영상 window, the Clip window): drag the size label (top left) to move it, the bottom-right corner to resize it. While a 움짤 records, resizing keeps the shape and the file keeps its size |
| Remember area | Tick **영역 기억하기** (off by default; in the 움짤 recording bar, under the box in the 영상 and Clip windows): the hotkey opens the same area next time; then `Enter`, the hotkey or a click inside starts. 영상 capture has its own remembered area, used by the Ctrl+` window and the Clip window |
| Delete / open folder | **삭제** on the "Saved as …" message (or in the 영상 window after saving) removes the file just saved. **폴더 열기** shows it in Explorer (Downloads mode only: Chrome doesn't let extensions open a folder you picked) |
| Follow the face (Beta) | **얼굴 따라가기** checkbox (움짤 recording bar, or under the box in the 영상 and Clip windows), in the popup or in settings, separately for 움짤 and 영상 (off by default); ticking it while a 움짤 records starts following from then: a chosen area moves with the face inside it. Runs on your computer with Google's MediaPipe face detector (bundled, Apache 2.0); works best when the face fills a good part of the box |
| Output format | WebP, GIF or MP4. **Arcacon Mode** saves a 200×200 square and switches to GIF (Arcacon doesn't take WebP). It remembers its own format, so turning it off brings back the one you used before. Arcacon GIFs over 10MB are remade at lower quality, then at 100×100; if that still isn't under 10MB, you get an error and the file is kept for trimming. A hotkey to toggle Arcacon Mode can be set in settings (none by default) |
| Stop recording | Press the hotkey again, or click the ■ Stop button |
| Cancel | `Esc` during selection, or **Cancel** while recording |
| Trim | **Trim** button on the save notification, or **마지막 캡처 자르기** in the popup's 움짤 캡처 card |
| Video capture (with sound) | `Ctrl + ~` (configurable). **Live**: opens a trim window with the last 1 minute (30s–2min in settings), taken from SOOP's own 10-minute Clip replay, so nothing is recorded in the background. **VOD**: the minute before the playhead. In the trim window the whole frame is saved unless you drag on the video to pick an area; click outside the box to go back to the whole frame. **Clip window**: opens on the 유저클립 tab; **SoopCap 저장** (bottom right) saves the blue range. Drag on the video to save only an area (click outside the box for the whole frame again). The blue range can be made shorter than SOOP's minimum for SoopCap 저장; SOOP's own 클립생성 is disabled while it's under 20s (캐치: 10s). Live needs a SOOP login; broadcasts with clips disabled can't be captured |
| Open the Clip window | `` ` `` (configurable, can be turned off) on a live stream or VOD opens SOOP's Clip (캐치 · 유저클립) window, the same as its own button. Ignored while typing in chat or any text field |
| Video output | MP4. Default **원본** (original stream quality, no re-encoding, so saving is instant); 1080p30 or 720p30 in settings for smaller files. Auto-split into parts under 50MB for Arca.live (`_1`, `_2`, …). Videos have their own save folder and file name format |
| Copy to clipboard | Turn on **클립보드에 자동 복사** in the popup or settings, or press **복사** on the save notification. Paste with `Ctrl+V` into a web editor such as an Arca.live post; the animation is kept. Chrome can't copy animated images as image files, so apps that only take image files (Discord, KakaoTalk) won't paste it |

## Save location
- **Chrome downloads folder**: saves to a subfolder of your Downloads folder. Always works.
- **Custom folder**: any folder you pick. If Chrome asks for permission, choose "Allow on every visit". If the permission is missing, the capture is kept in **임시 보관함** (temporary storage: the popup's link, or the toast's 보관함 열기 button) until you grant permission and save it, or send it to Downloads.

## Distribution
See [DISTRIBUTION.md](DISTRIBUTION.md). Build the store zip with `powershell -ExecutionPolicy Bypass -File scripts\package.ps1`.

## License
- SoopCap: MIT (`LICENSE`)
- Pretendard: SIL OFL 1.1 (`extension/fonts/Pretendard-OFL.txt`)
- mp4-muxer: MIT (`extension/vendor/mp4-muxer.LICENSE`)
