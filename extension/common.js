// Shared between content script, service worker, options and popup.
(function (root) {
  const DEFAULTS = {
    hotkey: { code: 'ScrollLock', key: 'ScrollLock', ctrl: false, alt: false, shift: false, meta: false },
    format: 'webp',          // 'webp' | 'mp4'
    fps: 30,                 // frame-rate cap
    quality: 0.9,            // WebP quality 0..1
    maxRes: '1080',          // '1080' (fit in 1920x1080) | 'native'
    maxSeconds: 60,          // auto-stop safety
    preroll: true,           // buffer from the hotkey press, before the region is chosen
    prerollSeconds: 5,       // max pre-roll kept
    arcacon: false,          // Arcacon Mode: 1:1 lock + fixed size
    arcaconSize: 200,
    saveMode: 'downloads',   // 'downloads' | 'folder'
    subfolder: 'SoopCap',
    template: '{nick}_{YYYY}{MM}{DD}_{hh}{mm}{ss}',
    toast: true,
    clipboard: false,        // copy each capture to the clipboard (as HTML <img>, so editors keep the animation)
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

  root.SC = { DEFAULTS, getSettings, setSettings, hotkeyLabel, renderTemplate, sanitize };
})(typeof self !== 'undefined' ? self : this);
