# What to test before publishing

Run this before every tag push ([RELEASING.md](RELEASING.md)). A full pass takes about 20 minutes. If a release only touches one area, do **section 1** plus that area's section (see the table at the end).

Mark each box. If anything fails, fix it before tagging: once a version is submitted, its number can't be reused.

## 0. Preparation

- [ ] Version in `extension/manifest.json` is bumped.
- [ ] Load the build you're about to ship: `chrome://extensions` → **Developer mode** → **Load unpacked** → `extension/`. Turn off the store copy of SoopCap while testing, so two copies don't both react to the hotkeys.
- [ ] Logged in to SOOP in that Chrome profile. Use a test account if you like.
- [ ] Have ready:
  - a live stream **with clips allowed** (its Clip button works),
  - a live stream **with clips blocked**, if you can find one,
  - a VOD (다시보기) longer than 10 minutes,
  - an Arca.live tab with a post editor open (don't publish; preview is enough).

## 1. Smoke test (every release)

- [ ] The extension loads with no errors on `chrome://extensions` (no red **Errors** button).
- [ ] The popup opens and shows both hotkeys (움짤 and 영상 캡처).
- [ ] The settings page opens. Changing a setting shows "저장됨", and the change survives reopening the page.
- [ ] **Update path:** with a SOOP tab already open *before* reloading the extension, press the 움짤 hotkey **without** refreshing the tab. It must still work (no "Cannot read properties of undefined" error).

## 2. 움짤 capture (WebP / MP4)

- [ ] Live: hotkey → drag → stop. A "Saved as ….webp" message appears, and the file plays animated.
- [ ] Hover over the player while recording. The saved file has **no** SOOP UI or dark gradient.
- [ ] `Shift`+drag gives a square. Click without dragging captures the whole video.
- [ ] Pre-roll: the file starts from the moment you pressed the hotkey, not when you finished dragging.
- [ ] Clip popup: a capture of the Clip video excludes the Clip window's bottom gradient.
- [ ] Arcacon Mode: output is exactly 200×200, and the message warns if the file is over 10MB.
- [ ] MP4 format: the file plays in Chrome and in Windows' player.
- [ ] Trim: **자르기** on the message opens the trim window, and saving a shorter range works.
- [ ] File name follows the template. `{nick}` is the streamer's nickname, including on Clip captures (the original streamer, not the clip maker).

## 3. Clipboard

- [ ] With **클립보드에 자동 복사** on, `Ctrl+V` in an Arca.live post inserts a **moving** image.
- [ ] Switch to another tab while it encodes. The message says copying failed, and the **복사** button then works.

## 4. 영상 캡처 (video)

**Live (Mode A)**
- [ ] Press `Ctrl + ~` right after a memorable moment. The window opens at once and the trim panel is ready within a few seconds.
- [ ] **The moment is in the clip.** Note how many seconds behind real time the end of the clip is. If it's more than about 10s, mention it in the release notes.
- [ ] Dragging the white playhead (or anywhere on the timeline) scrubs the preview; the edge handles change start/end; Shift+drag moves the range.
- [ ] Space / `I` / `O` / `Enter` work. The saved MP4 has **sound** (also when the SOOP player was muted) and the right length.
- [ ] Default (원본) saves without a "변환 중" step, at the stream's own resolution. 1080p30 and 720p30 also save.

**VOD (Mode A)**
- [ ] Skip to the middle of a long VOD, then press `Ctrl + ~`. The clip ends at the playhead.
- [ ] Pressing it during the pre-roll ad gives a clear message instead of capturing the ad.

**Clip popup (Mode B)**
- [ ] On a live stream, `` ` `` opens SOOP's Clip window (same size and position as SOOP's own 캐치 & 유저클립 button). Also on a live URL without the broadcast number (`play.sooplive.com/<id>`).
- [ ] Typing `` ` `` in the chat box (and in the search box) types the character and does **not** open the Clip window.
- [ ] Turning the Clip-window hotkey off in settings (끄기) stops it.
- [ ] Opening the Clip popup lands on **유저클립**. Turning the setting off keeps 캐치.
- [ ] Switching back to 캐치 by hand stays on 캐치.
- [ ] The **SoopCap 저장** button sits above the blue 클립생성 bar and doesn't cover it. Also check with a small and a large window.
- [ ] The button (or `Ctrl + ~`) saves exactly the blue range, with sound. Check the first and last second against the editor preview.
- [ ] Closing the Clip popup right after clicking 저장 doesn't stop the save. Closing SoopCap's own small window mid-save asks for confirmation.

**Rules and errors**
- [ ] A stream with clips blocked shows SOOP's "캐치와 유저클립을 생성할 수 없습니다" message, and **nothing is downloaded**.
- [ ] Logged out: live capture says a SOOP login is needed.
- [ ] Offline channel page: shows "지금 방송 중이 아니에요".

**Size and splitting**
- [ ] 50MB split on: a long range (e.g. 2 minutes at 1080p30) gives `_1`, `_2` files, **each under 50MB**, each playing with sound.
- [ ] Split off: one file.
- [ ] Upload one video part to an Arca.live post. It's accepted.

## 5. Saving

- [ ] Downloads mode: files land in the set subfolders (images and videos separately), named by each tab's own file name format.
- [ ] Folder mode: pick a folder → files land there. Pick a *different* folder for videos → videos go there, images don't.
- [ ] Remove the folder permission (site settings) → the capture goes to **임시 보관함**, the badge shows a count, and saving from 임시 보관함 works for both images and videos.

## 6. Before tagging

- [ ] If `permissions` or `host_permissions` changed in `manifest.json`: the reason for each new permission is filled in on the Developer Dashboard (texts are in `store/listing.md`), and [PRIVACY.md](../../PRIVACY.md) covers any new network use.
- [ ] README and the store description mention new features.
- [ ] Optional: build the zip (`scripts\package.ps1`), load the unpacked contents of that zip, and repeat section 1. This catches files that are missing from the package.

## What to retest by area

| You changed… | Retest |
|---|---|
| `content.js` (hotkeys, selection, Clip popup button) | 1, 2, 4 (Clip popup) |
| `encoders.js`, `vendor/mp4-muxer.js` | 2 (WebP + MP4), 3, 4 (all outputs) |
| `vcap.js`, `video.js`, `video.html` | 4 |
| `background.js` (Clip API, saving, metadata) | 1, 4, 5, file names in 2 |
| `saver.js`, `idb.js`, `pending.*`, `offscreen.*` | 5 |
| `options.*`, `popup.*`, `common.js` | 1 and the feature behind the setting |
| `manifest.json` | everything in 1, plus 6 |
| SOOP changed its site | 2 and 4. The Clip editor's layout, tabs and API are the most fragile parts |
