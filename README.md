# SoopCap

A Chrome extension that captures animated images (WebP/MP4) from SOOP live streams, VODs and Clips. It reads frames straight from the `<video>` element, so SOOP UI is never in the capture: hover gradients, the Clip editor's bottom gradient, chat and the cursor.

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
| Stop recording | Press the hotkey again, or click the ■ Stop button |
| Cancel | `Esc` during selection, or **Cancel** while recording |
| Trim | **Trim** button on the save notification, or **Trim last capture** in the popup |
| Video capture (with sound) | `Ctrl + ~` (configurable). **Live**: opens a trim window with the last 1 minute (30s–2min in settings), taken from SOOP's own 10-minute Clip replay, so nothing is recorded in the background. **VOD**: the minute before the playhead. **Clip window**: opens on the 유저클립 tab; **SoopCap 저장** (bottom right) saves the blue range. Live needs a SOOP login; broadcasts with clips disabled can't be captured |
| Open the Clip window | `` ` `` (configurable, can be turned off) on a live stream opens SOOP's Clip (캐치 · 유저클립) window, the same as its own button. Ignored while typing in chat or any text field |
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
