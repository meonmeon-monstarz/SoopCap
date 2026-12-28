# What to test before publishing

## Release sequence

Do these in order for every version. Nothing reaches users until step 7.

1. **Finish the changes.** Everything for the version is committed on `main`.
2. **Bump the version** in `extension/manifest.json` (fixes `1.1.2`, features `1.2.0`).
3. **Test** with the checklist below. Full pass about 25 minutes; for a small release, section 1 plus the sections for what changed (table at the end).
4. **Update the texts** that describe features:
   - README.md
   - store/listing.md, then the description and screenshots on the Developer Dashboard (if the popup or a window looks different)
   - PRIVACY.md (any new network use)
   - docs/arca/guide.html (new features marked "(x.y.z 버전부터)")
5. **Dashboard check** (only if `permissions` or `host_permissions` changed): fill in the reason for each new permission on the Privacy tab first, or the store refuses the submission.
6. **Commit and push** `main`.
7. **Push the tag** `v` + version ([RELEASING.md](RELEASING.md)). This builds the zip, submits it for review and makes the GitHub Release.
8. **After the store approves:**
   - remove the "(x.y.z 버전부터)" marks from the Arca guide;
   - paste the new guide into the Arca post (HTML mode, then back to normal view before saving);
   - retake any guide screenshots that changed, uploading them in the same post's editor.

If anything in step 3 fails, fix it before step 7: once a version is submitted, its number can't be reused.

## Checklist

### 0. Preparation

- [ ] Version in `extension/manifest.json` is bumped.
- [ ] Load the build you're about to ship: `chrome://extensions` → **Developer mode** → **Load unpacked** → `extension/`. Turn off the store copy of SoopCap while testing, so two copies don't both react to the hotkeys.
- [ ] Logged in to SOOP in that Chrome profile. Use a test account if you like.
- [ ] Have ready:
  - a live stream **with clips allowed** (its Clip button works),
  - a live stream **with clips blocked**, if you can find one,
  - a VOD (다시보기) longer than 10 minutes,
  - an Arca.live tab with a post editor open (don't publish; preview is enough).

### 1. Smoke test (every release)

- [ ] The extension loads with no errors on `chrome://extensions` (no red **Errors** button).
- [ ] The popup opens with two equal cards, 움짤 캡처 and 영상 캡처, each showing its hotkey. Nothing scrolls. The 아카콘 모드 row shows **단축키 없음** until a hotkey is set, then the key.
- [ ] On a live page, 영역 선택 시작 starts selecting and 직전 N초 가져오기 opens the video window. On other SOOP pages the video button is disabled.
- [ ] Changes in the popup (아카콘, 형식, 클립보드, 화질, 분할, 가져올 길이) show up in Settings, and each card's 설정 link opens its own tab.
- [ ] The settings page opens. Changing a setting shows "저장됨", and the change survives reopening the page.
- [ ] **Update path:** with a SOOP tab already open *before* reloading the extension, press the 움짤 hotkey **without** refreshing the tab. It must still work (no "Cannot read properties of undefined" error).

### 2. 움짤 capture (WebP / GIF / MP4)

- [ ] Live: hotkey → drag → stop. A "Saved as ….webp" message appears, and the file plays animated.
- [ ] Hover over the player while recording. The saved file has **no** SOOP UI or dark gradient.
- [ ] `Shift`+drag gives a square. Click without dragging captures the whole video.
- [ ] Pre-roll: the file starts from the moment you pressed the hotkey, not when you finished dragging.
- [ ] Clip popup: a capture of the Clip video excludes the Clip window's bottom gradient.
- [ ] Arcacon Mode: output is a 200×200 GIF that plays animated and uploads as an Arcacon.
- [ ] Arcacon 10MB limit: a long or busy capture that would pass 10MB is first remade at lower quality, then at 100×100 (the message says which). If even that is 10MB or more, the error **아카콘 등록을 위해 이미지 크기를 줄이는 데 실패했습니다.** appears with a 자르기 button, and the file is still saved.
- [ ] Arcacon hotkey: none by default. Set one in Settings → 움짤 캡처 → 아카콘 모드 단축키; pressing it on a SOOP page turns the mode on/off with a short message, and it's ignored while typing in chat. 지우기 removes it. Setting a key already used by another hotkey is refused.
- [ ] 영역 기억하기 (움짤): off by default. Tick it in the recording bar; next Scroll Lock opens the same area. Drag the size label to move, the bottom-right corner to resize (square in 아카콘 모드), then Enter / Scroll Lock / click inside starts. Dragging a new box outside starts at once. While selecting, no checkboxes are shown. While recording, both checkboxes (영역 기억하기, 얼굴 따라가기 Beta) are on the recording bar's second line, and nothing covers them.
- [ ] Moving / resizing while recording (without 영역 기억하기): drag the REC label to move, the corner to resize (same shape); the saved file has the original size and shows the new area.
- [ ] 얼굴 따라가기 (움짤, Beta, off by default): the checkbox is on the recording bar under 영역 기억하기, and in the popup. With a box around a face, the red recording box moves with the face, and the saved file follows it. Ticking it during recording starts following from that moment; unticking stops.
- [ ] 폴더 열기 on the "Saved as …" message (Downloads mode) opens Explorer with the file selected; in folder mode the button isn't shown. The 영상 window has it too.
- [ ] 삭제 on the "Saved as …" message deletes the file (Downloads and chosen-folder modes, and a capture kept in 임시 보관함); 자르기 afterwards can save it again.
- [ ] Format memory: pick MP4, turn Arcacon Mode on (GIF selected), then off (MP4 again). Pick WebP while Arcacon Mode is on; it stays WebP the next time it's turned on.
- [ ] GIF in normal mode, and the trim window's WebP / GIF / MP4 buttons, all save playable files.
- [ ] MP4 format: the file plays in Chrome and in Windows' player.
- [ ] Trim: **자르기** on the message opens the trim window, and saving a shorter range works.
- [ ] File name follows the template. `{nick}` is the streamer's nickname, including on Clip captures (the original streamer, not the clip maker).

### 3. Clipboard

- [ ] With **클립보드에 자동 복사** on, `Ctrl+V` in an Arca.live post inserts a **moving** image.
- [ ] Switch to another tab while it encodes. The message says copying failed, and the **복사** button then works.

### 4. 영상 캡처 (video)

**Live (Mode A)**
- [ ] Press `Ctrl + ~` right after a memorable moment. The window opens at once and the trim panel is ready within a few seconds.
- [ ] **The moment is in the clip.** Note how many seconds behind real time the end of the clip is. If it's more than about 10s, mention it in the release notes.
- [ ] Dragging the white playhead (or anywhere on the timeline) scrubs the preview; the edge handles change start/end; Shift+drag moves the range.
- [ ] Capture area: with no drag, the whole frame is saved. Dragging on the video draws a box (outside darkened, size shown), Shift makes it square, dragging inside moves it. Clicking outside the box, or Esc, goes back to the whole frame. A saved file has the box's size and still has sound.
- [ ] 영역 기억하기 (영상): tick it under the box; the next Ctrl+` window and the next Clip window open with the same area. Size label moves it, the corner resizes it, and the change is remembered. Unticking stops it; clicking outside the box (whole frame) forgets the area.
- [ ] 얼굴 따라가기 (영상, Beta, off by default): with an area around a face, the saved file keeps the face in frame as it moves (the label shows · 얼굴 따라가기). Saving takes a few seconds longer per minute.
- [ ] In the Ctrl+` window, ticking or unticking 얼굴 따라가기 applies from the playhead onward: a green strip under the timeline shows where it's on, the checkbox follows the playhead, and the saved file follows the face only there (the box stays put elsewhere).
- [ ] Space / `I` / `O` / `Enter` work. The saved MP4 has **sound** (also when the SOOP player was muted) and the right length.
- [ ] Default (원본) saves without a "변환 중" step, at the stream's own resolution. 1080p30 and 720p30 also save.

**VOD (Mode A)**
- [ ] Skip to the middle of a long VOD, then press `Ctrl + ~`. The clip ends at the playhead.
- [ ] Pressing it during the pre-roll ad gives a clear message instead of capturing the ad.

**Clip popup (Mode B)**
- [ ] On a live stream, `` ` `` opens SOOP's Clip window (same size and position as SOOP's own 캐치 & 유저클립 button). Also on a live URL without the broadcast number (`play.sooplive.com/<id>`).
- [ ] On a VOD, `` ` `` opens SOOP's Clip window for that VOD (like its 유저 클립 button), and SoopCap 저장 there saves the blue range.
- [ ] Typing `` ` `` in the chat box (and in the search box) types the character and does **not** open the Clip window.
- [ ] Turning the Clip-window hotkey off in settings (끄기) stops it.
- [ ] Opening the Clip popup lands on **유저클립**. Turning the setting off keeps 캐치.
- [ ] Capture area in the Clip popup: a hint appears over the video. Dragging draws a box (outside darkened, size shown) and the button reads **SoopCap 저장 · 영역**; dragging doesn't pause the video. Clicking outside the box (or Esc) goes back to the whole frame without pausing. A plain click with no box still pauses/plays as SOOP does. The saved file has the box's size and sound.
- [ ] Switching back to 캐치 by hand stays on 캐치.
- [ ] The **SoopCap 저장** button sits above the blue 클립생성 bar and doesn't cover it. Also check with a small and a large window.
- [ ] Short ranges: the blue range can be dragged below 20s (down to about 1s). While it's under 20s (캐치: 10s), 클립생성 is greyed out with a message, clicking it or pressing Enter in the title doesn't create a SOOP clip, and SoopCap 저장 still saves the short range. Widening it again restores 클립생성 and its text.
- [ ] The button (or `Ctrl + ~`) saves exactly the blue range, with sound. Check the first and last second against the editor preview.
- [ ] The 영상 window's result panel has 삭제, which removes all parts; hovering keeps the window open.
- [ ] Closing the Clip popup right after clicking 저장 doesn't stop the save. Closing SoopCap's own small window mid-save asks for confirmation.

**Rules and errors**
- [ ] A stream with clips blocked shows SOOP's "캐치와 유저클립을 생성할 수 없습니다" message, and **nothing is downloaded**.
- [ ] Logged out: live capture says a SOOP login is needed.
- [ ] Offline channel page: shows "지금 방송 중이 아니에요".

**Size and splitting**
- [ ] 50MB split on: a long range (e.g. 2 minutes at 1080p30) gives `_1`, `_2` files, **each under 50MB**, each playing with sound.
- [ ] Split off: one file.
- [ ] Upload one video part to an Arca.live post. It's accepted.

### 5. Saving

- [ ] Downloads mode: files land in the set subfolders (images and videos separately), named by each tab's own file name format.
- [ ] Folder mode: pick a folder → files land there. Pick a *different* folder for videos → videos go there, images don't.
- [ ] Remove the folder permission (site settings) → the capture goes to **임시 보관함**, the badge shows a count, and saving from 임시 보관함 works for both images and videos.

### 6. Before tagging

- [ ] Steps 4 and 5 of the release sequence are done.
- [ ] Optional: build the zip (`scripts\package.ps1`), load the unpacked contents of that zip, and repeat section 1. This catches files that are missing from the package.

## What to retest by area

| You changed… | Retest |
|---|---|
| `clipmin.js` (runs inside SOOP's Clip editor) | 4 (Clip popup: short ranges, 클립생성) |
| `content.js` (hotkeys, selection, Clip popup button) | 1, 2, 4 (Clip popup) |
| `face.js`, `track.js`, `vendor/mediapipe/` | 2 and 4 (얼굴 따라가기) |
| `encoders.js`, `vendor/mp4-muxer.js` | 2 (WebP + GIF + MP4), 3, 4 (all outputs) |
| `vcap.js`, `video.js`, `video.html` | 4 |
| `background.js` (Clip API, saving, metadata) | 1, 4, 5, file names in 2 |
| `saver.js`, `idb.js`, `pending.*`, `offscreen.*` | 5 |
| `options.*`, `popup.*`, `common.js` | 1 and the feature behind the setting |
| `manifest.json` | everything in 1, plus 6 |
| SOOP changed its site | 2 and 4. The Clip editor's layout, tabs and API are the most fragile parts |
