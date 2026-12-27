// Shared between content script, service worker, options and popup.
(function (root) {
  const DEFAULTS = {
    hotkey: { code: 'ScrollLock', key: 'ScrollLock', ctrl: false, alt: false, shift: false, meta: false },
    format: 'webp',          // 'webp' | 'gif' | 'mp4' — normal captures
    arcFormat: 'gif',        // same choices, used while Arcacon Mode is on (Arcacon takes GIF, not WebP)
    fps: 30,                 // frame-rate cap
    quality: 0.9,            // WebP quality 0..1
    maxRes: '1080',          // '1080' (fit in 1920x1080) | 'native'
    maxSeconds: 60,          // auto-stop safety
    preroll: true,           // buffer from the hotkey press, before the region is chosen
    prerollSeconds: 5,       // max pre-roll kept
    arcacon: false,          // Arcacon Mode: 1:1 lock + fixed size
    arcaconSize: 200,
    arcHotkey: null,         // toggles Arcacon Mode; none by default
    faceFollow: false,       // test: the 움짤 box follows the face inside it
    videoFaceFollow: false,  // test: the same for 영상 capture (a chosen area only)
    rememberArea: false,     // 움짤: open the last area again on the hotkey
    savedArea: null,         // { x, y, w, h } as fractions of the video frame
    videoRememberArea: false, // 영상 (Ctrl+` window and Clip editor): the same
    videoSavedArea: null,
    saveMode: 'downloads',   // 'downloads' | 'folder'
    subfolder: 'SoopCap',
    template: '{nick}_{YYYY}{MM}{DD}_{hh}{mm}{ss}',
    toast: true,
    clipboard: false,        // copy each capture to the clipboard (as HTML <img>, so editors keep the animation)
    // 영상 캡처 (video): grabs SOOP's own replay/VOD pieces, with audio
    videoHotkey: { code: 'Backquote', key: '`', ctrl: true, alt: false, shift: false, meta: false },
    clipHotkey: { code: 'Backquote', key: '`', ctrl: false, alt: false, shift: false, meta: false }, // opens SOOP's Clip window on live pages (null = off)
    videoSeconds: 60,        // Mode A: how far back from now (live) / the playhead (VOD)
    videoQuality: 'source',  // 'source' (no re-encode: fastest) | '1080p30' | '720p30'
    videoSplit: true,        // split into parts under videoSplitMB (Arca.live: one video < 50MB)
    videoSplitMB: 50,
    videoSaveMode: 'downloads', // 'downloads' | 'folder' (own folder, separate from images)
    videoSubfolder: 'SoopCap/영상',
    videoTemplate: '{nick}_{YYYY}{MM}{DD}_{hh}{mm}{ss}',
    clipAutoTab: true,       // open the Clip popup on the 유저클립 tab instead of 캐치
  };
  const VIDEO_QUALITY = {
    '720p30': { maxH: 720, fps: 30, bitrate: 4_000_000, label: '720p 30fps' },
    '1080p30': { maxH: 1080, fps: 30, bitrate: 7_000_000, label: '1080p 30fps' },
    source: { maxH: 0, fps: 0, bitrate: 0, label: '원본 (변환 없음)' },
  };

  const LEGACY_DEFAULT_TEMPLATE = '{streamer}_{YYYY}{MM}{DD}_{hh}{mm}{ss}';

  async function getSettings() {
    const s = await chrome.storage.local.get('settings');
    const out = Object.assign({}, DEFAULTS, s.settings || {});
    if (out.template === LEGACY_DEFAULT_TEMPLATE) out.template = DEFAULTS.template; // untouched old default -> {nick}
    return out;
  }
  async function setSettings(patch) {
    const cur = await getSettings();
    const next = Object.assign(cur, patch);
    await chrome.storage.local.set({ settings: next });
    return next;
  }

  function hotkeyLabel(h) {
    if (!h) return '';
    const parts = [];
    if (h.ctrl) parts.push('Ctrl');
    if (h.alt) parts.push('Alt');
    if (h.shift) parts.push('Shift');
    if (h.meta) parts.push('Win');
    let k = h.code || h.key || '';
    k = k.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num ');
    const names = { ScrollLock: 'Scroll Lock', Pause: 'Pause', Backquote: '`', Insert: 'Insert', Space: 'Space' };
    parts.push(names[k] || k);
    return parts.join(' + ');
  }

  function pad(n, w = 2) { return String(n).padStart(w, '0'); }

  function sanitize(s) {
    return String(s || '')
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[. ]+$/, '')
      .slice(0, 120);
  }

  // ctx: { streamer, nick, title, type, width, height, dur, mode }
  function renderTemplate(tpl, ctx, date = new Date()) {
    const map = {
      streamer: ctx.streamer || 'soop',
      nick: ctx.nick || ctx.streamer || 'soop',
      title: ctx.title || '',
      type: ctx.type || 'live',
      mode: ctx.mode || 'normal',
      width: ctx.width || 0,
      height: ctx.height || 0,
      dur: ctx.dur != null ? ctx.dur : '',
      YYYY: date.getFullYear(),
      YY: pad(date.getFullYear() % 100),
      MM: pad(date.getMonth() + 1),
      DD: pad(date.getDate()),
      hh: pad(date.getHours()),
      mm: pad(date.getMinutes()),
      ss: pad(date.getSeconds()),
      ms: pad(date.getMilliseconds(), 3),
    };
    map.date = `${map.YYYY}${map.MM}${map.DD}`;
    map.time = `${map.hh}${map.mm}${map.ss}`;
    const out = String(tpl || DEFAULTS.template).replace(/\{(\w+)\}/g, (m, k) => (k in map ? sanitize(map[k]) : m));
    // allow sub-folders in template via "/", sanitize each segment
    const segs = out.split('/').map(sanitize).filter(Boolean);
    return segs.length ? segs.join('/') : 'soopcap';
  }

  // output format in effect: Arcacon Mode keeps its own choice, so turning it off brings back the normal one
  const outFormat = s => (s.arcacon ? s.arcFormat : s.format) || 'webp';

  root.SC = { DEFAULTS, outFormat, VIDEO_QUALITY, getSettings, setSettings, hotkeyLabel, renderTemplate, sanitize };
})(typeof self !== 'undefined' ? self : this);
