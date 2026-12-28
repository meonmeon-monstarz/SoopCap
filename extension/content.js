// SoopCap content script: hotkey -> range selector -> record from <video> -> save.
(() => {
  // When the extension is reloaded/updated, Chrome orphans the old copy of this script (chrome.runtime goes away)
  // and the service worker injects a fresh one. The fresh copy announces itself so the old one stands down.
  document.dispatchEvent(new CustomEvent('soopcap:takeover'));
  let retired = false;
  document.addEventListener('soopcap:takeover', () => { retired = true; }, { once: true });
  const alive = () => { try { return !!(chrome.runtime && chrome.runtime.id); } catch (_) { return false; } };

  let settings = SC.DEFAULTS;
  SC.getSettings().then(s => { settings = s; });
  chrome.storage.onChanged.addListener(ch => { if (ch.settings) settings = Object.assign({}, SC.DEFAULTS, ch.settings.newValue); });

  /** state: 'idle' | 'selecting' | 'recording' | 'saving' */
  let state = 'idle';
  let host = null, shadow = null;
  let lastCapture = null; // { frames, width, height, ctx }

  // ---------------------------------------------------------------- styles
  const CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; font-family: Pretendard, 'Pretendard Variable', 'SoopCap Pretendard', -apple-system, 'Malgun Gothic', sans-serif; }
  .layer { position: fixed; inset: 0; z-index: 2147483647; }
  .sel { cursor: crosshair; }
  .dim { position: absolute; inset: 0; background: rgba(12,13,14,.45); }
  .vidframe { position: absolute; outline: 1px dashed rgba(68,163,255,.9); outline-offset: -1px; pointer-events: none; }
  .box { position: absolute; border: 2px solid #0182ff; box-shadow: 0 0 0 99999px rgba(12,13,14,.45); pointer-events: none; }
  .box.rec { border-color: #ef565f; box-shadow: none; }
  .box .dims { position: absolute; left: -2px; top: -26px; padding: 3px 8px; border-radius: 6px; background: #0182ff; color: #fcfcfd; font-size: 12px; font-weight: 600; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .box.rec .dims { background: #ef565f; }
  .hint { position: absolute; left: 50%; top: 20px; transform: translateX(-50%); display: flex; gap: 6px; align-items: center;
          padding: 9px 14px; border-radius: 10px; background: #232529; color: #e2e4e9; font-size: 13px; border: 1px solid #2f3137;
          box-shadow: 0 6px 24px rgba(0,0,0,.45); white-space: nowrap; pointer-events: none; }
  .hint b { color: #44a3ff; font-weight: 600; }
  .kbd { display: inline-block; padding: 1px 6px; border-radius: 4px; background: #3b3d45; color: #fcfcfd; font-size: 11px; font-weight: 600; }
  .sep { width: 1px; height: 12px; background: #464a53; margin: 0 4px; }
  .badge { padding: 2px 7px; border-radius: 999px; background: #0182ff; color: #fff; font-size: 11px; font-weight: 700; }
  .ctrl { position: absolute; display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 12px; border-radius: 999px;
          background: #232529; border: 1px solid #2f3137; color: #e2e4e9; font-size: 13px; box-shadow: 0 6px 24px rgba(0,0,0,.5); pointer-events: auto; user-select: none; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: #ef565f; animation: blink 1s infinite; }
  @keyframes blink { 50% { opacity: .3; } }
  .time { font-variant-numeric: tabular-nums; font-weight: 600; min-width: 42px; }
  .sub { color: #9196a1; font-size: 12px; font-variant-numeric: tabular-nums; }
  button { font: inherit; cursor: pointer; border: 0; border-radius: 999px; padding: 6px 12px; font-size: 13px; font-weight: 600; }
  .stop { background: #ef565f; color: #fff; display: flex; align-items: center; gap: 6px; }
  .stop i { width: 9px; height: 9px; background: #fff; border-radius: 2px; display: inline-block; }
  .ghost { background: #3b3d45; color: #e2e4e9; }
  .ghost:hover { background: #464a53; }
  .danger { background: #3b3d45; color: #ff8a90; }
  .danger:hover { background: #ef565f; color: #fff; }
  .primary { background: #0182ff; color: #fff; }
  .primary:hover { background: #1b61c3; }
  .toast { position: fixed; right: 24px; bottom: 24px; z-index: 2147483647; display: flex; align-items: center; gap: 12px; max-width: 520px;
           padding: 12px 12px 12px 16px; border-radius: 12px; background: #232529; border: 1px solid #2f3137; color: #e2e4e9;
           font-size: 13px; box-shadow: 0 10px 32px rgba(0,0,0,.5); animation: up .18s ease-out; pointer-events: auto; }
  .toast .msg { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .toast .t1 { font-weight: 600; color: #fcfcfd; }
  .toast .t2 { color: #9196a1; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .toast.err .t1 { color: #ef565f; }
  .toast .acts { display: flex; gap: 6px; flex-shrink: 0; }
  @keyframes up { from { transform: translateY(8px); opacity: 0; } }
  .modal { position: fixed; inset: 0; z-index: 2147483647; background: rgba(12,13,14,.7); display: flex; align-items: center; justify-content: center; pointer-events: auto; }
  .panel { width: min(760px, 92vw); background: #1c1e22; border: 1px solid #2f3137; border-radius: 16px; color: #e2e4e9; box-shadow: 0 20px 60px rgba(0,0,0,.6); overflow: hidden; }
  .phead { display: flex; align-items: center; justify-content: space-between; padding: 14px 18px; border-bottom: 1px solid #2f3137; }
  .phead h3 { margin: 0; font-size: 15px; font-weight: 700; color: #fcfcfd; }
  .x { background: transparent; color: #9196a1; font-size: 18px; padding: 2px 8px; }
  .x:hover { color: #fcfcfd; }
  .stage { background: #0c0d0e; display: flex; align-items: center; justify-content: center; height: min(420px, 55vh); }
  .stage canvas { max-width: 100%; max-height: 100%; image-rendering: auto; }
  .pbody { padding: 16px 18px; display: flex; flex-direction: column; gap: 14px; }
  .range { position: relative; height: 36px; }
  .track { position: absolute; left: 0; right: 0; top: 15px; height: 6px; border-radius: 3px; background: #3b3d45; }
  .fill { position: absolute; top: 15px; height: 6px; background: #0182ff; border-radius: 3px; }
  .head { position: absolute; top: 8px; width: 2px; height: 20px; background: #fcfcfd; pointer-events: none; }
  .handle { position: absolute; top: 6px; width: 14px; height: 24px; margin-left: -7px; border-radius: 4px; background: #fcfcfd; cursor: ew-resize; box-shadow: 0 0 0 2px #0182ff; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .info { color: #9196a1; font-size: 12px; font-variant-numeric: tabular-nums; }
  .info b { color: #e2e4e9; font-weight: 600; }
  .seg { display: inline-flex; background: #2f3137; border-radius: 999px; padding: 3px; }
  .seg button { background: transparent; color: #9196a1; padding: 5px 12px; }
  .seg button.on { background: #464a53; color: #fcfcfd; }
  .grow { flex: 1; }
  .cshade { position: absolute; background: rgba(12,13,14,.55); display: none; }
  .cbox { position: absolute; border: 2px solid #0182ff; display: none; }
  .cbox .dims { position: absolute; left: -2px; top: -24px; padding: 2px 7px; border-radius: 5px; background: #0182ff; color: #fcfcfd; font-size: 11px; font-weight: 700; white-space: nowrap; pointer-events: auto; cursor: move; }
  .rs { position: absolute; right: -7px; bottom: -7px; width: 14px; height: 14px; background: #fff; border: 2px solid #0182ff; border-radius: 3px; cursor: nwse-resize; pointer-events: auto; }
  .opts { position: absolute; left: -2px; top: calc(100% + 6px); display: flex; flex-direction: column; align-items: flex-start; gap: 4px; pointer-events: none; }
  .mem { display: flex; align-items: center; gap: 5px; background: rgba(12,13,14,.78); color: #fcfcfd; font-size: 12px; padding: 3px 9px 3px 6px; border-radius: 6px; white-space: nowrap; cursor: pointer; pointer-events: auto; }
  .mem input { margin: 0; accent-color: #0182ff; cursor: pointer; }
  .low > .opts { top: auto; bottom: 6px; left: 6px; }
  .box .dims.mv { cursor: move; pointer-events: auto; }
  .box.rec .rs { pointer-events: auto; }
  .ctrl { flex-direction: column; align-items: stretch; gap: 6px; border-radius: 14px; padding: 6px 6px 7px 12px; }
  .ctrl .r1, .ctrl .r2 { display: flex; align-items: center; gap: 8px; }
  .ctrl .r2 { gap: 14px; padding: 5px 0 0; border-top: 1px solid #2f3137; }
  .ctrl .chk { display: flex; align-items: center; gap: 5px; font-size: 12px; color: #e2e4e9; white-space: nowrap; cursor: pointer; }
  .ctrl .chk input { margin: 0; accent-color: #0182ff; cursor: pointer; }
  .chint { position: absolute; transform: translateX(-50%); padding: 5px 12px; border-radius: 999px; background: rgba(0,0,0,.72); color: #fff; font-size: 12.5px; white-space: nowrap; transition: opacity .3s; opacity: 0; }
  .chint b { color: #44a3ff; font-weight: 600; }
  `;

  function ensureHost() {
    if (host && host.isConnected) { reparent(); return; }
    host = document.createElement('soopcap-root');
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;display:block;';
    shadow = host.attachShadow({ mode: 'closed' });
    const st = document.createElement('style');
    st.textContent = CSS;
    shadow.appendChild(st);
    reparent();
  }
  function reparent() {
    const fs = document.fullscreenElement;
    const parent = fs && fs.tagName !== 'VIDEO' ? fs : document.documentElement;
    if (host.parentNode !== parent) parent.appendChild(host);
  }
  document.addEventListener('fullscreenchange', () => { if (host) reparent(); });

  // Pretendard fallback (SOOP already ships Pretendard; this covers other pages/frames)
  try {
    const f = new FontFace('SoopCap Pretendard', `url(${chrome.runtime.getURL('fonts/PretendardVariable.woff2')})`, { weight: '45 920' });
    document.fonts.add(f); f.load().catch(() => {});
  } catch (_) {}

  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

  // ---------------------------------------------------------------- video discovery
  function contentRect(v) {
    const r = v.getBoundingClientRect();
    const vw = v.videoWidth, vh = v.videoHeight;
    if (!vw || !vh || !r.width || !r.height) return null;
    const fit = getComputedStyle(v).objectFit || 'contain';
    let w = r.width, h = r.height;
    if (fit === 'contain' || fit === 'scale-down' || fit === 'cover') {
      const s = fit === 'cover' ? Math.max(r.width / vw, r.height / vh) : Math.min(r.width / vw, r.height / vh);
      w = vw * (fit === 'scale-down' ? Math.min(s, 1) : s); h = vh * (fit === 'scale-down' ? Math.min(s, 1) : s);
    } else if (fit === 'none') { w = vw; h = vh; }
    const x = r.left + (r.width - w) / 2, y = r.top + (r.height - h) / 2;
    return { x, y, w, h, sx: vw / w, sy: vh / h, vis: clipToViewport({ x, y, w, h }) };
  }
  function clipToViewport(r) {
    const x1 = Math.max(0, r.x), y1 = Math.max(0, r.y);
    const x2 = Math.min(innerWidth, r.x + r.w), y2 = Math.min(innerHeight, r.y + r.h);
    return x2 > x1 && y2 > y1 ? { x: x1, y: y1, w: x2 - x1, h: y2 - y1 } : null;
  }
  function candidates() {
    const out = [];
    const walk = (rootNode) => {
      rootNode.querySelectorAll('video').forEach(v => out.push(v));
    };
    walk(document);
    return out.filter(v => v.readyState >= 2 && v.videoWidth > 0 && getComputedStyle(v).visibility !== 'hidden')
      .map(v => ({ v, cr: contentRect(v) }))
      .filter(c => c.cr && c.cr.vis && c.cr.vis.w > 40 && c.cr.vis.h > 40);
  }
  function videoAt(x, y, list) {
    // The topmost <video> under the pointer wins. The Clip editor panel sits ABOVE the live player, which keeps
    // playing underneath - "largest/playing" would grab the live video behind the panel.
    try {
      for (const node of document.elementsFromPoint(x, y)) {
        if (node.tagName === 'VIDEO') { const c = list.find(c => c.v === node); if (c) return c; }
      }
    } catch (_) {}
    const hits = list.filter(c => x >= c.cr.vis.x && x <= c.cr.vis.x + c.cr.vis.w && y >= c.cr.vis.y && y <= c.cr.vis.y + c.cr.vis.h);
    if (hits.length) {
      // pointer-events:none videos are invisible to elementsFromPoint: later in the DOM ~ painted on top
      return hits.reduce((a, b) => (list.indexOf(b) > list.indexOf(a) ? b : a));
    }
    // pointer not over any video: prefer playing, then on-screen area
    return list.slice().sort((a, b) => (Number(!b.v.paused) - Number(!a.v.paused)) || (b.cr.vis.w * b.cr.vis.h - a.cr.vis.w * a.cr.vis.h))[0] || null;
  }
  function largest(list) { return list.reduce((a, b) => (b.cr.vis.w * b.cr.vis.h > a.cr.vis.w * a.cr.vis.h ? b : a)); }

  // ---------------------------------------------------------------- hotkey
  function matchHotkey(e, h) {
    h = h || settings.hotkey || SC.DEFAULTS.hotkey;
    return e.code === h.code && !!e.ctrlKey === !!h.ctrl && !!e.altKey === !!h.alt && !!e.shiftKey === !!h.shift && !!e.metaKey === !!h.meta;
  }
  function isTyping(e) {
    const t = e.composedPath ? e.composedPath()[0] : e.target;
    if (!t || !t.tagName) return false;
    return t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);
  }
  window.addEventListener('keydown', e => {
    if (retired) return;
    const ch = settings.clipHotkey === undefined ? SC.DEFAULTS.clipHotkey : settings.clipHotkey;
    if (ch && matchHotkey(e, ch) && !e.repeat && window === window.top && /^(play|vod)\./.test(location.hostname)) {
      // a bare key like ` must never fire while typing in chat (or any input / editable field), or mid-IME composition
      if (e.isComposing || ((!ch.ctrl && !ch.alt && !ch.meta) && isTyping(e))) return;
      e.preventDefault(); e.stopPropagation();
      openClipWindow();
      return;
    }
    const ah = settings.arcHotkey;
    if (ah && matchHotkey(e, ah) && !e.repeat && window === window.top) {
      if (e.isComposing || ((!ah.ctrl && !ah.alt && !ah.meta) && isTyping(e))) return;
      e.preventDefault(); e.stopPropagation();
      if (!alive()) { toast('확장 프로그램이 새로고침되었어요', '이 탭을 새로고침(F5)하면 다시 쓸 수 있어요.', null, true); return; }
      const on = !settings.arcacon, later = state !== 'idle' ? ' · 다음 캡처부터 적용' : '';
      SC.setSettings({ arcacon: on }).then(s => {
        settings = s;
        toast(on ? '아카콘 모드 켜짐' : '아카콘 모드 꺼짐', (on ? `1:1 · ${s.arcaconSize}×${s.arcaconSize} · ` : '출력 형식 ') + SC.outFormat(s).toUpperCase() + later, null, false, 2500);
      }).catch(() => {});
      return;
    }
    if (matchHotkey(e, settings.videoHotkey || SC.DEFAULTS.videoHotkey) && !e.repeat) {
      if (window !== window.top) return;
      e.preventDefault(); e.stopPropagation();
      if (!alive()) { toast('확장 프로그램이 새로고침되었어요', '이 탭을 새로고침(F5)하면 다시 캡처할 수 있어요.', null, true); return; }
      videoCapture();
      return;
    }
    if (!matchHotkey(e)) return;
    if (!alive() && state === 'idle') {
      // orphaned and no replacement injected (e.g. old Chrome without scripting): tell the user once
      e.preventDefault(); e.stopPropagation();
      toast('확장 프로그램이 새로고침되었어요', '이 탭을 새로고침(F5)하면 다시 캡처할 수 있어요.', null, true);
      return;
    }
    const h = settings.hotkey || {};
    const printable = (h.code || '').match(/^(Key|Digit|Backquote|Minus|Equal|Bracket|Semicolon|Quote|Comma|Period|Slash|Backslash|Space)/);
    if (printable && !h.ctrl && !h.alt && !h.meta && isTyping(e)) return;
    e.preventDefault(); e.stopPropagation();
    toggle();
  }, true);

  chrome.runtime.onMessage.addListener((msg) => {
    if (retired) return;
    if (msg && msg.type === 'soopcap:toggle' && window === window.top) toggle();
    if (msg && msg.type === 'soopcap:edit-last' && window === window.top && lastCapture) openTrim();
    if (msg && msg.type === 'soopcap:video' && window === window.top) videoCapture();
  });

  function toggle() {
    if (state === 'idle') startSelect();
    else if (state === 'selecting') { if (selStart) selStart(); else cancelSelect(); }
    else if (state === 'recording') stopRecording();
  }

  // ---------------------------------------------------------------- selection
  let selCleanup = null;
  function startSelect() {
    const list = candidates();
    ensureHost();
    if (!list.length) { toast('재생 중인 영상을 찾지 못했어요', '영상이 재생 중인지 확인해 주세요.', null, true); return; }
    state = 'selecting';
    const arc = !!settings.arcacon;
    const layer = el('div', 'layer sel');
    layer.style.pointerEvents = 'auto';
    const dim = el('div', 'dim');
    const frame = el('div', 'vidframe');
    const box = el('div', 'box'); box.style.display = 'none';
    const dims = el('div', 'dims mv'); box.appendChild(dims); dims.title = '끌어서 옮기기';
    const rs = el('div', 'rs'); rs.title = '끌어서 크기 조절'; box.appendChild(rs);
    // (영역 기억하기 / 얼굴 따라가기 checkboxes are in the recording bar, not here)
    box.style.pointerEvents = 'none'; [dims, rs].forEach(e => { e.style.pointerEvents = 'auto'; });
    const hk = SC.hotkeyLabel(settings.hotkey);
    const hint = el('div', 'hint',
      (settings.preroll ? '<span class="dot"></span><span>미리 녹화 중</span><span class="sep"></span>' : '') +
      (arc ? '<span class="badge">아카콘</span>' : '') +
      `<span><b>드래그</b>로 영역 선택</span><span class="sep"></span>` +
      (arc ? '1:1 고정' : '<span class="kbd">Shift</span> 1:1') +
      `<span class="sep"></span><span>클릭: 영상 전체</span><span class="sep"></span><span class="kbd">Esc</span><span>취소</span>`);
    layer.append(dim, frame, box, hint);
    shadow.appendChild(layer);

    let cur = videoAt(innerWidth / 2, innerHeight / 2, list);
    const showFrame = c => { const r = c.cr.vis; Object.assign(frame.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' }); };
    showFrame(cur);
    startPreroll(cur.v); // begin buffering immediately so the moment that triggered the hotkey is kept

    let start = null, rect = null, shift = false, lastPt = null;
    let mode = null, ready = false, r0 = null, moved = false; // ready: a box is placed and waits for Enter / hotkey / click inside
    const readyHint = () => {
      hint.innerHTML = (settings.preroll ? '<span class="dot"></span><span>미리 녹화 중</span><span class="sep"></span>' : '') + (arc ? '<span class="badge">아카콘</span>' : '') +
        `<span class="kbd">Enter</span><span>·</span><span class="kbd">${hk}</span><span>·</span><span>영역 안 클릭: <b>녹화 시작</b></span><span class="sep"></span><span>바깥 드래그: 새 영역</span><span class="sep"></span><span class="kbd">Esc</span><span>취소</span>`;
      hint.style.display = '';
    };
    // 영역 기억하기: the area is kept as fractions of the video picture
    const saveArea = r => {
      if (!settings.rememberArea || !r) return;
      const c = cur.cr, a = { x: (r.x - c.x) / c.w, y: (r.y - c.y) / c.h, w: r.w / c.w, h: r.h / c.h };
      const k = v => +Math.max(0, Math.min(1, v)).toFixed(4);
      settings.savedArea = { x: k(a.x), y: k(a.y), w: k(a.w), h: k(a.h) };
      SC.setSettings({ savedArea: settings.savedArea });
    };
    const inRect = p => rect && p.x >= rect.x && p.x <= rect.x + rect.w && p.y >= rect.y && p.y <= rect.y + rect.h;
    const clampToVideo = r => { const b = cur.cr.vis; const x = Math.max(b.x, Math.min(b.x + b.w - r.w, r.x)), y = Math.max(b.y, Math.min(b.y + b.h - r.h, r.y)); return { ...r, x, y }; };
    const compute = (p) => {
      const b = cur.cr.vis;
      const px = Math.max(b.x, Math.min(b.x + b.w, p.x)), py = Math.max(b.y, Math.min(b.y + b.h, p.y));
      let dx = px - start.x, dy = py - start.y;
      if (arc || shift) {
        const sx = Math.sign(dx) || 1, sy = Math.sign(dy) || 1;
        // max square that fits inside the video bounds in that direction
        const limX = sx > 0 ? b.x + b.w - start.x : start.x - b.x;
        const limY = sy > 0 ? b.y + b.h - start.y : start.y - b.y;
        const s = Math.min(Math.max(Math.abs(dx), Math.abs(dy)), limX, limY);
        dx = s * sx; dy = s * sy;
      }
      return { x: Math.min(start.x, start.x + dx), y: Math.min(start.y, start.y + dy), w: Math.abs(dx), h: Math.abs(dy) };
    };
    const draw = () => {
      if (!rect) return;
      box.style.display = 'block';
      Object.assign(box.style, { left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px' });
      const vw = Math.round(rect.w * cur.cr.sx), vh = Math.round(rect.h * cur.cr.sy);
      dims.textContent = arc ? `${vw}×${vh} → ${settings.arcaconSize}×${settings.arcaconSize}` : `${vw}×${vh}`;
      dims.style.top = rect.y < 30 ? '4px' : '-26px';
      dims.style.left = rect.y < 30 ? '4px' : '-2px';
      dim.style.display = 'none';
    };
    const begin = r => {
      saveArea(r);
      finishSelect();
      // on a live page, recording something other than the main (largest) player = the Clip editor's video
      const typeHint = /^play\./.test(location.hostname) && list.length > 1 && largest(list).v !== cur.v ? 'clip' : null;
      startRecording(cur.v, r, typeHint);
    };
    selStart = () => { if (ready && rect) begin(rect); else cancelSelect(); }; // hotkey while selecting
    { // reopen the remembered area
      const a = settings.rememberArea && settings.savedArea, c = cur.cr;
      if (a && a.w > 0 && a.h > 0) {
        let r = { x: c.x + a.x * c.w, y: c.y + a.y * c.h, w: a.w * c.w, h: a.h * c.h };
        if (arc) { const m = Math.min(r.w, r.h); r.w = r.h = m; }
        rect = clampToVideo(r); ready = true; draw(); readyHint();
      }
    }
    const onDown = e => {
      if (e.button !== 0) return;
      const pt = { x: e.clientX, y: e.clientY };
      if (rect && (e.target === rs || e.target === dims || (ready && inRect(pt)))) {
        e.preventDefault(); e.stopPropagation();
        mode = e.target === rs ? 'size' : e.target === dims ? 'move' : 'press'; r0 = { ...rect }; start = pt; moved = false; shift = e.shiftKey;
        return;
      }
      mode = null;
      e.preventDefault(); e.stopPropagation();
      const hit = videoAt(e.clientX, e.clientY, list);
      if (hit && hit.v !== cur.v) startPreroll(hit.v);
      cur = hit || cur; showFrame(cur);
      start = { x: e.clientX, y: e.clientY }; shift = e.shiftKey; rect = { x: start.x, y: start.y, w: 0, h: 0 };
      hint.style.display = 'none';
    };
    const onMove = e => {
      lastPt = { x: e.clientX, y: e.clientY };
      if (!start) { if (!ready) { const c = videoAt(e.clientX, e.clientY, list); if (c && c !== cur) { cur = c; showFrame(cur); } } return; }
      if (mode) {
        const dx = e.clientX - start.x, dy = e.clientY - start.y;
        if (!moved && Math.hypot(dx, dy) < 4) return;
        moved = true;
        if (mode === 'size') {
          const b = cur.cr.vis;
          let w = Math.max(12, Math.min(b.x + b.w - r0.x, r0.w + dx)), h = Math.max(12, Math.min(b.y + b.h - r0.y, r0.h + dy));
          if (arc || e.shiftKey) { const m = Math.min(Math.max(w, h), b.x + b.w - r0.x, b.y + b.h - r0.y); w = h = m; }
          rect = { ...r0, w, h };
        } else rect = clampToVideo({ ...r0, x: r0.x + dx, y: r0.y + dy }); // move (size label, or drag inside the box)
        draw(); return;
      }
      shift = e.shiftKey; rect = compute(lastPt); draw();
    };
    const onUp = e => {
      if (!start || e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      if (mode) { // adjusted the placed box (or clicked inside it: start)
        const m = mode; mode = null; start = null;
        if (m === 'press' && !moved) { begin(rect); return; }
        ready = true; saveArea(rect); readyHint(); return;
      }
      let r = rect;
      if (!r || r.w < 8 || r.h < 8) {
        // click = whole video (arcacon: biggest centered square around click)
        const b = cur.cr.vis;
        if (arc) {
          const s = Math.min(b.w, b.h);
          const cx = Math.max(b.x + s / 2, Math.min(b.x + b.w - s / 2, start.x));
          const cy = Math.max(b.y + s / 2, Math.min(b.y + b.h - s / 2, start.y));
          r = { x: cx - s / 2, y: cy - s / 2, w: s, h: s };
        } else r = { ...b };
      }
      begin(r);
    };
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelSelect(); return; }
      if (e.key === 'Enter' && e.type === 'keydown' && ready && rect) { e.preventDefault(); e.stopPropagation(); begin(rect); return; }
      if (e.key === 'Shift' && start && lastPt) { shift = e.type === 'keydown'; rect = compute(lastPt); draw(); }
    };
    const block = e => { e.preventDefault(); e.stopPropagation(); };
    layer.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    layer.addEventListener('click', block); layer.addEventListener('dblclick', block); layer.addEventListener('contextmenu', e => { block(e); cancelSelect(); });
    selCleanup = () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
      layer.remove();
      selCleanup = null; selStart = null;
    };
  }
  let selStart = null; // set while selecting: the hotkey starts a placed box
  function finishSelect() { if (selCleanup) selCleanup(); }
  function cancelSelect() { finishSelect(); stopPreroll(); state = 'idle'; }

  // ---------------------------------------------------------------- pre-roll + recording
  // A sampler starts in 'pre' mode the instant the hotkey is pressed: it buffers FULL video frames (ring buffer,
  // settings.prerollSeconds). When the region is chosen it switches to 'rec' mode (cropped frames) without a gap,
  // and the buffered full frames are cropped in the background. So the capture begins at the key press.
  let pre = null;   // sampler in 'pre' mode (selecting)
  let rec = null;   // sampler in 'rec' mode
  const MAX_INFLIGHT = 8; // encoder backpressure: drop frames instead of piling up memory

  function newSampler(video) {
    return { video, mode: 'pre', frames: [], inflight: 0, dropped: 0, nextT: null, lastT: null, handle: 0, stopped: false,
      fps: Math.max(1, Math.min(60, settings.fps || 30)) };
  }
  function schedule(s) { s.handle = s.video.requestVideoFrameCallback((n, m) => onFrame(s, m)); }

  function startPreroll(video) {
    stopPreroll();
    if (!settings.preroll) return;
    const vw = video.videoWidth, vh = video.videoHeight;
    const canvas = new OffscreenCanvas(vw, vh);
    const ctx = canvas.getContext('2d', { alpha: false });
    try { ctx.drawImage(video, 0, 0); ctx.getImageData(0, 0, 1, 1); } catch (_) { return; } // tainted -> no pre-roll
    const s = newSampler(video);
    Object.assign(s, { canvas, ctx, quality: 0.95, preSec: Math.max(1, Math.min(15, settings.prerollSeconds || 5)) });
    schedule(s);
    pre = s;
  }
  function stopPreroll() {
    if (!pre) return;
    pre.stopped = true;
    try { pre.video.cancelVideoFrameCallback(pre.handle); } catch (_) {}
    pre = null;
  }

  function startRecording(video, rect, typeHint) {
    const cr = contentRect(video);
    // map viewport rect -> intrinsic video pixels
    let sx = (rect.x - cr.x) * cr.sx, sy = (rect.y - cr.y) * cr.sy;
    let sw = rect.w * cr.sx, sh = rect.h * cr.sy;
    sx = Math.max(0, Math.round(sx)); sy = Math.max(0, Math.round(sy));
    sw = Math.min(video.videoWidth - sx, Math.round(sw)); sh = Math.min(video.videoHeight - sy, Math.round(sh));
    const arc = !!settings.arcacon;
    if (arc) { const s = Math.min(sw, sh); sw = sh = s; }
    let ow, oh;
    if (arc) { ow = oh = settings.arcaconSize || 200; }
    else {
      let k = 1;
      if (settings.maxRes === '1080') k = Math.min(1, 1920 / sw, 1080 / sh);
      ow = Math.max(2, Math.round(sw * k)); oh = Math.max(2, Math.round(sh * k));
    }
    const fmt = SC.outFormat(settings);
    if (fmt === 'mp4') { ow -= ow % 2; oh -= oh % 2; }

    const canvas = new OffscreenCanvas(ow, oh);
    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    try {
      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, ow, oh);
      ctx.getImageData(0, 0, 1, 1);
    } catch (err) {
      stopPreroll();
      state = 'idle';
      toast('이 영상은 캡처할 수 없어요', '브라우저가 영상 픽셀 접근을 막았습니다 (보호된 영상 또는 교차 출처).', [copyDiag('tainted', err, video)], true, 12000);
      console.warn('[SoopCap] tainted', err);
      return;
    }

    state = 'recording';
    const quality = fmt === 'mp4' ? 0.95 : Math.max(0.3, Math.min(1, settings.quality));
    let s = pre && pre.video === video && !pre.stopped ? pre : null;
    pre = null;
    if (!s) { stopPreroll(); s = newSampler(video); schedule(s); }
    const meta = pageMeta();
    if (typeHint) meta.type = typeHint;
    // ask the service worker for the real streamer (VOD/Clip: original streamer, not the uploader) while recording
    const metaP = alive() ? chrome.runtime.sendMessage({ type: 'soopcap:meta', hint: { type: meta.type, title: meta.title } }).catch(() => null) : null;
    Object.assign(s, { mode: 'rec', sx, sy, sw, sh, ow, oh, fmt, arc, canvas, ctx, quality, startWall: performance.now(), meta, metaP });
    // 얼굴 따라가기 (test): only for a chosen area, not the whole video
    if (settings.faceFollow && (sw < video.videoWidth - 2 || sh < video.videoHeight - 2) && alive()) startFollow(s);

    // crop the buffered full frames in the background, one at a time
    const crop = { sx, sy, sw, sh, vw: video.videoWidth, vh: video.videoHeight };
    let chain = Promise.resolve();
    const raw = s.frames.filter(e => e.raw);
    s.preDur = raw.length ? raw[raw.length - 1].t - raw[0].t : 0;
    for (const e of raw) {
      const prev = e.p;
      e.p = chain = chain.then(() => prev).then(() => cropRaw(e, crop, ow, oh, quality));
    }

    rec = s;
    buildRecUI(rect);
    s.timer = setInterval(tickUI, 200);
    // video element could be replaced by the player (quality switch) -> stop gracefully
    s.watch = setInterval(() => {
      if (!video.isConnected) stopRecording('영상 요소가 바뀌어 녹화를 멈췄어요');
      else if (rec && performance.now() - rec.startWall > settings.maxSeconds * 1000) stopRecording(`최대 ${settings.maxSeconds}초에 도달했어요`);
    }, 250);
  }

  // 얼굴 따라가기 (test): about 10 times a second, send a small picture of the area around the box to the offscreen page,
  // which finds faces (SOOP pages can't run the detector); onFrame then eases the box toward the face.
  function startFollow(s) {
    s.fol = new SCFollow({ x: s.sx, y: s.sy, w: s.sw, h: s.sh }, s.video.videoWidth, s.video.videoHeight);
    s.folT = null;
    const cv = new OffscreenCanvas(256, 256), c = cv.getContext('2d');
    let busy = false;
    s.folTimer = setInterval(async () => {
      if (busy || s.stopped || !alive()) return;
      busy = true;
      try {
        const r = s.fol.region(), k = Math.min(1, 256 / Math.max(r.w, r.h));
        cv.width = Math.max(16, Math.round(r.w * k)); cv.height = Math.max(16, Math.round(r.h * k));
        c.drawImage(s.video, r.x, r.y, r.w, r.h, 0, 0, cv.width, cv.height);
        const img = await blobToDataUrl(await cv.convertToBlob({ type: 'image/jpeg', quality: 0.85 }));
        const res = await chrome.runtime.sendMessage({ type: 'soopcap:face-detect', img });
        if (res && res.ok) s.fol.feed(res.faces.map(f => ({ x: r.x + f.x / k, y: r.y + f.y / k, w: f.w / k, h: f.h / k })), performance.now() / 1000);
        else if (res && !s.folWarned) { s.folWarned = true; console.warn('[SoopCap] face detection', res.error); }
      } catch (_) { /* keep recording without following */ } finally { busy = false; }
    }, 100);
  }

  async function cropRaw(e, c, ow, oh, quality) {
    if (!e.blob) return;
    const kx = e.vw / c.vw, ky = e.vh / c.vh; // source resolution may have changed (ABR switch)
    const bmp = await createImageBitmap(e.blob, Math.round(c.sx * kx), Math.round(c.sy * ky), Math.max(1, Math.round(c.sw * kx)), Math.max(1, Math.round(c.sh * ky)),
      { resizeWidth: ow, resizeHeight: oh, resizeQuality: 'high' });
    const cv = new OffscreenCanvas(ow, oh);
    cv.getContext('2d', { alpha: false }).drawImage(bmp, 0, 0);
    bmp.close();
    e.blob = await cv.convertToBlob({ type: 'image/webp', quality });
    e.raw = false;
  }

  function onFrame(s, meta) {
    if (s.stopped) return;
    const t = meta.mediaTime;
    const step = 1 / s.fps;
    if (s.mode === 'pre' && s.lastT !== null && t < s.lastT - 0.001) s.frames = []; // seeked backwards while selecting
    if (s.nextT === null || t < s.lastT - 0.001 || t - s.nextT > 1) s.nextT = t; // first frame / seek / gap
    if (t + 0.004 >= s.nextT) {
      s.nextT += step;
      if (s.nextT < t) s.nextT = t + step;
      if (s.inflight >= MAX_INFLIGHT) s.dropped++;
      else {
        let entry;
        if (s.mode === 'pre') {
          const vw = s.video.videoWidth, vh = s.video.videoHeight;
          if (s.canvas.width !== vw || s.canvas.height !== vh) { s.canvas.width = vw; s.canvas.height = vh; }
          s.ctx.drawImage(s.video, 0, 0);
          entry = { t, blob: null, raw: true, vw, vh };
          while (s.frames.length && t - s.frames[0].t > s.preSec) s.frames.shift();
        } else {
          if (s.fol) { const c = s.fol.step(s.folT === null ? 0 : t - s.folT); s.folT = t; s.sx = c.x; s.sy = c.y; }
          s.ctx.drawImage(s.video, s.sx, s.sy, s.sw, s.sh, 0, 0, s.ow, s.oh);
          entry = { t, blob: null };
        }
        s.frames.push(entry);
        s.inflight++;
        entry.p = s.canvas.convertToBlob({ type: 'image/webp', quality: s.quality })
          .then(b => { entry.blob = b; }, () => {})
          .finally(() => { s.inflight--; });
      }
    }
    s.lastT = t;
    schedule(s);
  }

  let recUI = null;
  function buildRecUI(rect) {
    ensureHost();
    const layer = el('div', 'layer'); layer.style.pointerEvents = 'none';
    const pad = 3;
    const box = el('div', 'box rec');
    Object.assign(box.style, { left: rect.x - pad + 'px', top: rect.y - pad + 'px', width: rect.w + pad * 2 + 'px', height: rect.h + pad * 2 + 'px', borderWidth: '2px' });
    const dims = el('div', 'dims', `REC · ${rec.ow}×${rec.oh}${rec.arc ? ' · 아카콘' : ''}${rec.fol ? ' · 얼굴 따라가기' : ''}`); box.appendChild(dims);
    if (rect.y < 34) { dims.style.top = '4px'; dims.style.left = '4px'; }
    const ctrl = el('div', 'ctrl');
    const time = el('span', 'time', '0.0s');
    const sub = el('span', 'sub', '0f');
    const stop = el('button', 'stop', `<i></i>정지 <span class="kbd">${SC.hotkeyLabel(settings.hotkey)}</span>`);
    stop.addEventListener('click', e => { e.stopPropagation(); stopRecording(); });
    const cancel = el('button', 'ghost', '취소');
    cancel.addEventListener('click', e => { e.stopPropagation(); stopRecording(null, true); });
    // 영역 기억하기 and 얼굴 따라가기 (checking it starts following from now on) live in the bar, so nothing covers them
    const { mem, memChk, face, faceChk } = areaOpts(settings.rememberArea, !!rec.fol, 'chk');
    const r1 = el('div', 'r1'), r2 = el('div', 'r2');
    r1.append(el('span', 'dot'), time, sub, el('span', 'grow'), stop, cancel); r2.append(mem, face);
    ctrl.append(r1, r2);
    layer.append(box, ctrl);
    shadow.appendChild(layer);
    // place the bar below the box, or above if no room; keep it on screen
    const below = rect.y + rect.h + pad + 10, cw = ctrl.offsetWidth || 320, ch = ctrl.offsetHeight || 76;
    ctrl.style.left = Math.max(8, Math.min(innerWidth - cw - 8, rect.x)) + 'px';
    ctrl.style.top = (below + ch < innerHeight ? below : Math.max(8, rect.y - pad - ch - 8)) + 'px';
    if (rec.fol) box.style.transition = 'left .2s linear, top .2s linear';
    faceChk.addEventListener('change', () => {
      settings.faceFollow = faceChk.checked; SC.setSettings({ faceFollow: faceChk.checked });
      const r = rec; if (!r) return;
      if (faceChk.checked && !r.fol) { startFollow(r); recUI.box.style.transition = 'left .2s linear, top .2s linear'; }
      else if (!faceChk.checked && r.fol) { clearInterval(r.folTimer); r.fol = null; }
      dims.textContent = `REC · ${r.ow}×${r.oh}${r.arc ? ' · 아카콘' : ''}${r.fol ? ' · 얼굴 따라가기' : ''}`;
    });
    // move (drag the label) / resize (bottom-right corner, same shape: the file keeps its size) while recording
    const rs = el('div', 'rs'); rs.title = '끌어서 크기 조절'; box.appendChild(rs);
    dims.classList.add('mv'); dims.title = '끌어서 옮기기';
    const recDrag = kind => e => {
      if (e.button !== 0 || !rec) return;
      e.preventDefault(); e.stopPropagation();
      const r = rec, cr = contentRect(r.video); if (!cr) return;
      const x0 = e.clientX, y0 = e.clientY, s0 = { sx: r.sx, sy: r.sy, sw: r.sw, sh: r.sh };
      const VW = r.video.videoWidth, VH = r.video.videoHeight;
      box.style.transition = 'none';
      const mv = ev => {
        const dx = (ev.clientX - x0) * cr.sx, dy = (ev.clientY - y0) * cr.sy;
        if (kind === 'move') { r.sx = Math.round(Math.max(0, Math.min(VW - s0.sw, s0.sx + dx))); r.sy = Math.round(Math.max(0, Math.min(VH - s0.sh, s0.sy + dy))); }
        else {
          const k = Math.max(16 / s0.sw, 16 / s0.sh, Math.min((VW - s0.sx) / s0.sw, (VH - s0.sy) / s0.sh, Math.max((s0.sw + dx) / s0.sw, (s0.sh + dy) / s0.sh)));
          r.sw = Math.round(s0.sw * k); r.sh = Math.round(s0.sh * k);
        }
        if (r.fol) { Object.assign(r.fol, { w: r.sw, h: r.sh, cx: r.sx + r.sw / 2, cy: r.sy + r.sh / 2, tx: r.sx + r.sw / 2, ty: r.sy + r.sh / 2, face: null, off: null }); }
        placeRecBox();
      };
      const up = () => { window.removeEventListener('pointermove', mv, true); window.removeEventListener('pointerup', up, true); if (r.fol) box.style.transition = 'left .2s linear, top .2s linear'; };
      window.addEventListener('pointermove', mv, true); window.addEventListener('pointerup', up, true);
    };
    dims.addEventListener('pointerdown', recDrag('move'));
    rs.addEventListener('pointerdown', recDrag('size'));
    memChk.addEventListener('change', () => {
      settings.rememberArea = memChk.checked;
      const r = rec, patch = { rememberArea: memChk.checked };
      if (memChk.checked && r) { const k = v => +Math.max(0, Math.min(1, v)).toFixed(4); patch.savedArea = settings.savedArea = { x: k(r.sx / r.video.videoWidth), y: k(r.sy / r.video.videoHeight), w: k(r.sw / r.video.videoWidth), h: k(r.sh / r.video.videoHeight) }; }
      SC.setSettings(patch);
    });
    recUI = { layer, time, sub, box, pad, dims };
  }
  function placeRecBox() {
    if (!rec || !recUI) return;
    const cr = contentRect(rec.video), p = recUI.pad;
    if (!cr) return;
    Object.assign(recUI.box.style, { left: cr.x + rec.sx / cr.sx - p + 'px', top: cr.y + rec.sy / cr.sy - p + 'px', width: rec.sw / cr.sx + p * 2 + 'px', height: rec.sh / cr.sy + p * 2 + 'px' });
  }
  // the checkboxes under a capture box: 영역 기억하기, 얼굴 따라가기 (test)
  function areaOpts(remember, follow, cls = 'mem') {
    const opts = el('div', 'opts');
    const mem = el('label', cls, '<input type="checkbox">영역 기억하기'), face = el('label', cls, '<input type="checkbox">얼굴 따라가기 <span style="opacity:.6">Beta</span>');
    opts.append(mem, face);
    const memChk = mem.querySelector('input'), faceChk = face.querySelector('input');
    memChk.checked = !!remember; faceChk.checked = !!follow;
    [mem, face].forEach(l => l.addEventListener('pointerdown', e => e.stopPropagation()));
    return { opts, mem, memChk, face, faceChk };
  }
  function tickUI() {
    if (!rec || !recUI) return;
    if (rec.fol) placeRecBox(); // show where the box has moved to
    const el2 = rec.frames.length ? rec.frames[rec.frames.length - 1].t - rec.frames[0].t : 0;
    recUI.time.textContent = el2.toFixed(1) + 's';
    recUI.sub.textContent = rec.frames.length + 'f' + (rec.preDur > 0.05 ? ` · 미리녹화 ${rec.preDur.toFixed(1)}s` : '') + (rec.video.paused ? ' · 일시정지됨' : '');
  }

  async function stopRecording(reason, discard) {
    if (!rec || rec.stopped) return;
    const r = rec; r.stopped = true; rec = null;
    try { r.video.cancelVideoFrameCallback(r.handle); } catch (_) {}
    clearInterval(r.timer); clearInterval(r.watch); clearInterval(r.folTimer);
    if (recUI) { recUI.layer.remove(); recUI = null; }
    if (discard) { state = 'idle'; return; }
    state = 'saving';
    try {
      await Promise.all(r.frames.map(f => f.p));
      if (r.dropped) console.info('[SoopCap] dropped frames (encoder busy):', r.dropped);
      const frames = buildTimeline(r.frames, r.fps);
      if (frames.length < 2) { toast('녹화된 프레임이 부족해요', '선택한 영상이 재생 중일 때 다시 시도해 주세요.', [copyDiag('noframes', null, r.video, r)], true, 12000); return; }
      lastCapture = { frames, width: r.ow, height: r.oh, fps: r.fps, fmt: r.fmt, arc: r.arc, meta: r.meta, metaP: r.metaP, quality: r.quality };
      await saveCapture(lastCapture, 0, frames.length, r.fmt, reason);
    } catch (err) {
      console.error('[SoopCap]', err);
      toast('저장 실패', String(err && err.message || err), [copyDiag('save', err, r.video, r)], true, 12000);
    } finally {
      state = 'idle';
    }
  }

  // Convert sampled media timestamps into per-frame durations (ms).
  function buildTimeline(raw, fps) {
    const step = 1000 / fps;
    const frames = raw.filter(f => f.blob);
    return frames.map((f, i) => {
      let d = i + 1 < frames.length ? (frames[i + 1].t - f.t) * 1000 : step;
      if (!(d > 0) || d > 1000) d = step;
      return { blob: f.blob, dur: d };
    });
  }

  // ---------------------------------------------------------------- saving
  function pageMeta() {
    const h = location.hostname, p = location.pathname.split('/').filter(Boolean);
    let streamer = '', type = 'live';
    if (/^play\./.test(h)) { streamer = p[0] || ''; type = 'live'; }
    else if (/^vod\./.test(h)) { type = 'vod'; } // streamer comes from the view API (see background resolveMeta)
    else if (/^(ch|bj)\./.test(h)) { streamer = p[0] || ''; type = 'vod'; }
    const q = new URLSearchParams(location.search); // Clip editor tab: stbbs.../vodclip/?bj_id=<id>
    if (!streamer) streamer = q.get('bj_id') || q.get('szBjId') || q.get('bjid') || '';
    if (/vodclip|clip/i.test(location.pathname)) type = 'clip';
    let title = document.title.replace(/\s*[|\-–]\s*(SOOP|숲|아프리카TV).*$/i, '').trim();
    return { streamer, nick: '', title, type };
  }

  // Fallback when the extension context is gone: plain <a download> into Chrome's default Downloads folder.
  function directDownload(blob, filename) {
    const name = filename.split('/').pop();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    (document.body || document.documentElement).appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return { ok: true, name, where: '다운로드 (확장 프로그램이 새로고침되어 기본 폴더에 저장)', fallback: false };
  }

  async function blobToDataUrl(blob) {
    return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
  }

  const ARCACON_LIMIT = 10 * 1000 * 1000; // Arca.live: Arcacon files must be under 10MB
  // the full-size steps lower the quality only; the last steps shrink to 100×100 (Arcacon's other size)
  const GIF_STEPS = [{ colors: 255, same: 18 }, { colors: 160, same: 26 }, { colors: 96, same: 36 }, { colors: 64, same: 48 },
    { size: 100, colors: 255, same: 18 }, { size: 100, colors: 128, same: 30 }, { size: 100, colors: 64, same: 48 }];
  async function saveCapture(cap, from, to, fmt, note) {
    const frames = cap.frames.slice(from, to);
    const dur = frames.reduce((a, f) => a + f.dur, 0) / 1000;
    let blob, ext, outW = cap.width, outH = cap.height, fitFailed = false;
    if (fmt === 'mp4') {
      const t = toast('MP4 인코딩 중…', `${frames.length}프레임`, null, false, 0);
      blob = await SCEnc.encodeMp4(frames, cap.width, cap.height, cap.fps, p => t.set('MP4 인코딩 중… ' + Math.round(p * 100) + '%'));
      t.close(); ext = 'mp4';
    } else if (fmt === 'gif') {
      let t = frames.length > 60 || cap.width * cap.height > 300000 ? toast('GIF 만드는 중…', `${frames.length}프레임`, null, false, 0) : null;
      // Arcacon takes files under 10MB. Too big: lower the quality first, then shrink to 100×100, then give up with an error.
      const steps = cap.arc ? GIF_STEPS.filter(st => !st.size || st.size < cap.width) : [GIF_STEPS[0]];
      let label = 'GIF 만드는 중… ';
      for (let i = 0; i < steps.length; i++) {
        const st = steps[i];
        if (st.size) outW = outH = st.size;
        blob = await SCEnc.encodeGif(frames, outW, outH, p => t && t.set(label + Math.round(p * 100) + '%'), st);
        if (blob.size < ARCACON_LIMIT) {
          if (i > 0) note = [note, `10MB에 맞춰 ${st.size ? `${st.size}×${st.size}로 줄였어요` : '화질을 낮췄어요'} (${st.colors}색)`].filter(Boolean).join(' · ');
          break;
        }
        if (!cap.arc) break;
        if (i === steps.length - 1) { fitFailed = true; break; }
        label = `10MB가 넘어 다시 만드는 중 (${i + 1}/${steps.length - 1})… `;
        if (!t) t = toast(label, `${(blob.size / 1048576).toFixed(1)}MB → 10MB 미만으로`, null, false, 0);
      }
      if (t) t.close(); ext = 'gif';
    } else {
      blob = await SCEnc.muxAnimatedWebP(frames, cap.width, cap.height, 0); ext = 'webp';
    }
    // copy right away, while the page still has focus from the stop key/click
    const copied = settings.clipboard ? await copyBlob(blob) : null;
    const copyBtn = { label: '복사', fn: () => copyBlob(blob), keep: true };
    const clipNote = copied === true ? ' · 클립보드에 복사됨' : copied === false ? ' · ⚠ 클립보드 복사 실패 — 복사 버튼을 눌러 주세요' : '';
    const meta = await resolvedMeta(cap);
    const base = SC.renderTemplate(settings.template, {
      ...meta, width: outW, height: outH, dur: dur.toFixed(1), mode: cap.arc ? 'arcacon' : 'normal',
    });
    const filename = `${base}.${ext}`;
    let res;
    if (alive()) {
      try { res = await sendToBackground(blob, filename, { width: outW, height: outH, dur, streamer: meta.streamer, nick: meta.nick, arc: cap.arc }); }
      catch (err) { if (alive()) throw err; }
    }
    if (!res) res = directDownload(blob, filename); // extension was reloaded mid-capture: don't lose the file
    const sizeMb = (blob.size / 1048576).toFixed(blob.size > 10485760 ? 1 : 2);
    const shortName = (res.name || filename).split('/').pop();
    const openBtn = res.del && res.del.dl != null ? { label: '폴더 열기', fn: () => chrome.runtime.sendMessage({ type: 'soopcap:show-saved', dl: res.del.dl }).catch(() => {}) } : null;
    const delBtn = res.del ? { label: '삭제', danger: true, fn: async () => {
      const r = await chrome.runtime.sendMessage({ type: 'soopcap:delete-saved', del: res.del }).catch(err => ({ ok: false, error: String(err && err.message || err) }));
      if (r && r.ok) toast('삭제했어요', `${shortName} · 다시 저장하려면 자르기`, [{ label: '자르기', fn: openTrim }], false, 6000);
      else toast('삭제하지 못했어요', (r && r.error) || '', null, true, 8000);
    } } : null;
    const warn = cap.arc && blob.size >= ARCACON_LIMIT ? ' · ⚠ 아카콘 10MB 초과 — 자르기로 짧게 줄여 주세요' : '';
    if (res.pending) {
      // not written (e.g. folder permission missing) but safe in the extension's 임시 보관함
      const why = res.reason === 'permission' ? '저장 폴더 쓰기 권한이 없어요' : res.reason === 'nofolder' ? '저장 폴더가 선택되지 않았어요' : (res.error || '저장하지 못했어요');
      toast('임시 보관함에 보관했어요', `${why} · ${filename.split('/').pop()} · ${sizeMb}MB — 보관함에서 권한 허용 후 저장하세요`,
        [{ label: '보관함 열기', primary: true, fn: openPending }, copyBtn, { label: '자르기', fn: openTrim }, delBtn].filter(Boolean), true, 15000);
      return;
    }
    if (!res.ok) throw new Error(res.error || '저장 응답 없음');
    if (fitFailed) { // even 100×100 at the lowest quality is 10MB or more: the file is saved, but it won't upload as an Arcacon
      toast('아카콘 등록을 위해 이미지 크기를 줄이는 데 실패했습니다.', `${res.name} · ${outW}×${outH} · ${dur.toFixed(1)}s · ${sizeMb}MB — 파일은 저장했어요. 자르기로 짧게 줄여 다시 저장해 주세요.`,
        [{ label: '자르기', primary: true, fn: openTrim }, openBtn, copyBtn, delBtn].filter(Boolean), true, 15000);
      return;
    }
    if (settings.toast || warn || copied === false) {
      toast(`Saved as ${res.name}`,
        `${res.where} · ${outW}×${outH} · ${dur.toFixed(1)}s · ${sizeMb}MB${warn}${clipNote}` + (note ? ` · ${note}` : ''),
        [openBtn, copyBtn, { label: '자르기', primary: false, fn: openTrim }, delBtn].filter(Boolean), false, copied === false ? 12000 : 7000);
    }
  }

  // Chrome's clipboard can't hold an animated WebP/MP4 as an image, so put it in as HTML:
  // web editors (e.g. Arca.live) paste the <img>/<video> and keep the animation.
  async function copyBlob(blob) {
    try {
      const url = await blobToDataUrl(blob);
      const tag = blob.type === 'video/mp4' ? `<video src="${url}" autoplay loop muted playsinline></video>` : `<img src="${url}">`;
      const items = { 'text/html': new Blob([tag], { type: 'text/html' }) };
      if (blob.type === 'image/webp' && ClipboardItem.supports && ClipboardItem.supports('web image/webp')) items['web image/webp'] = blob;
      await navigator.clipboard.write([new ClipboardItem(items)]);
      return true;
    } catch (err) { console.warn('[SoopCap] clipboard copy failed', err); return false; }
  }

  function openPending() { if (alive()) chrome.runtime.sendMessage({ type: 'soopcap:open-pending' }).catch(() => {}); }

  async function resolvedMeta(cap) {
    if (!cap.metaResolved) {
      const r = cap.metaP ? await Promise.race([cap.metaP, new Promise(res => setTimeout(() => res(null), 3000))]) : null;
      const m = { ...cap.meta };
      if (r) {
        if (r.streamer) m.streamer = r.streamer;
        if (r.nick) m.nick = r.nick;
        if (r.type && r.type !== 'live') m.type = r.type;
        if (!m.title && r.title) m.title = r.title;
      }
      if (!m.streamer) m.streamer = 'soop';
      cap.metaResolved = m;
    }
    return cap.metaResolved;
  }

  // Runtime messages are JSON and capped at 64MB: send the file in 6MB base64 chunks (multiple of 3 bytes).
  async function sendToBackground(blob, filename, info) {
    const CH = 6 * 1024 * 1024;
    const total = Math.max(1, Math.ceil(blob.size / CH));
    const b = await chrome.runtime.sendMessage({ type: 'soopcap:save-begin', filename, mime: blob.type, total, info });
    if (!b || !b.ok) throw new Error((b && b.error) || '저장 시작 실패');
    for (let i = 0; i < total; i++) {
      const url = await blobToDataUrl(blob.slice(i * CH, (i + 1) * CH));
      const r = await chrome.runtime.sendMessage({ type: 'soopcap:save-chunk', id: b.id, i, b64: url.slice(url.indexOf(',') + 1) });
      if (!r || !r.ok) throw new Error((r && r.error) || '전송 실패');
    }
    return chrome.runtime.sendMessage({ type: 'soopcap:save-end', id: b.id });
  }

  // Error toasts carry a "copy details" button so problems on SOOP pages I can't see can be reported.
  function copyDiag(kind, err, video, r) {
    const info = {
      v: chrome.runtime && chrome.runtime.getManifest ? chrome.runtime.getManifest().version : '?',
      kind, error: err ? String(err && err.message || err) : null,
      page: location.origin + location.pathname, frame: window === window.top ? 'top' : 'iframe',
      videos: document.querySelectorAll('video').length,
      video: video ? { src: (video.currentSrc || '').slice(0, 5) === 'blob:' ? 'blob' : (video.currentSrc || '').split('?')[0].slice(0, 80),
        crossOrigin: video.crossOrigin, readyState: video.readyState, paused: video.paused, size: `${video.videoWidth}x${video.videoHeight}`,
        rect: (() => { const b = video.getBoundingClientRect(); return `${Math.round(b.width)}x${Math.round(b.height)}`; })() } : null,
      rec: r ? { frames: r.frames.length, dropped: r.dropped, out: `${r.ow}x${r.oh}`, fmt: r.fmt, preDur: r.preDur } : null,
    };
    return { label: '정보 복사', fn: () => navigator.clipboard.writeText(JSON.stringify(info)).catch(() => prompt('복사해서 보내 주세요', JSON.stringify(info))), keep: true };
  }

  // ---------------------------------------------------------------- toast
  let toastEl = null;
  function toast(t1, t2, actions, isErr, ms = 5000) {
    ensureHost();
    if (toastEl) toastEl.remove();
    const box = el('div', 'toast' + (isErr ? ' err' : ''));
    const msg = el('div', 'msg');
    const a = el('div', 't1'); a.textContent = t1;
    const b = el('div', 't2'); b.textContent = t2 || '';
    msg.append(a, b);
    box.appendChild(msg);
    const acts = el('div', 'acts');
    (actions || []).forEach(x => { const btn = el('button', x.primary ? 'primary' : x.danger ? 'danger' : 'ghost'); btn.textContent = x.label; btn.onclick = () => { if (!x.keep) close(); const r = x.fn(); if (x.keep) Promise.resolve(r).then(ok => { btn.textContent = ok === false ? '복사 실패' : '복사됨'; }); }; acts.appendChild(btn); });
    const xb = el('button', 'x', '×'); xb.onclick = () => close(); acts.appendChild(xb);
    box.appendChild(acts);
    shadow.appendChild(box);
    toastEl = box;
    let timer = ms ? setTimeout(close, ms) : 0;
    box.addEventListener('mouseenter', () => clearTimeout(timer));
    box.addEventListener('mouseleave', () => { if (ms) timer = setTimeout(close, 2500); });
    function close() { clearTimeout(timer); box.remove(); if (toastEl === box) toastEl = null; }
    return { close, set: (s) => { a.textContent = s; } };
  }

  // ---------------------------------------------------------------- trim editor
  function openTrim() {
    if (!lastCapture) return;
    ensureHost();
    const cap = lastCapture, N = cap.frames.length;
    const starts = []; let acc = 0; cap.frames.forEach(f => { starts.push(acc); acc += f.dur; });
    const total = acc;
    let a = 0, b = N, pos = 0, playing = true, fmt = cap.fmt;

    const modal = el('div', 'modal');
    const panel = el('div', 'panel');
    const head = el('div', 'phead', `<h3>자르기${cap.arc ? ' <span class="badge">아카콘</span>' : ''}</h3>`);
    const xb = el('button', 'x', '×'); head.appendChild(xb);
    const stage = el('div', 'stage');
    const cv = document.createElement('canvas'); cv.width = cap.width; cv.height = cap.height;
    if (cap.arc) { cv.style.width = '320px'; cv.style.height = '320px'; cv.style.imageRendering = 'pixelated'; }
    stage.appendChild(cv);
    const body = el('div', 'pbody');
    const range = el('div', 'range');
    const track = el('div', 'track'), fill = el('div', 'fill'), ph = el('div', 'head');
    const h1 = el('div', 'handle'), h2 = el('div', 'handle');
    range.append(track, fill, ph, h1, h2);
    const row = el('div', 'row');
    const info = el('div', 'info');
    const play = el('button', 'ghost', '일시정지');
    const seg = el('div', 'seg');
    const fmts = { webp: el('button', '', 'WebP'), gif: el('button', '', 'GIF'), mp4: el('button', '', 'MP4') };
    seg.append(fmts.webp, fmts.gif, fmts.mp4);
    const save = el('button', 'primary', '저장');
    row.append(info, el('div', 'grow'), play, seg, save);
    body.append(range, row);
    panel.append(head, stage, body);
    modal.appendChild(panel);
    modal.style.pointerEvents = 'auto';
    shadow.appendChild(modal);

    const ctx = cv.getContext('2d');
    const pct = i => (i >= N ? total : starts[i]) / total * 100;
    const fmtT = ms => (ms / 1000).toFixed(2) + 's';
    const refresh = () => {
      h1.style.left = pct(a) + '%'; h2.style.left = pct(b) + '%';
      fill.style.left = pct(a) + '%'; fill.style.width = (pct(b) - pct(a)) + '%';
      ph.style.left = pct(pos) + '%';
      const len = (b >= N ? total : starts[b]) - starts[a];
      info.innerHTML = `<b>${fmtT(starts[a])}</b> – <b>${fmtT(b >= N ? total : starts[b])}</b> · ${fmtT(len)} · ${b - a}프레임 · ${cap.width}×${cap.height}`;
      for (const k in fmts) fmts[k].className = fmt === k ? 'on' : '';
    };
    let drawing = false, wantPos = -1;
    const show = async (i) => {
      wantPos = i;
      if (drawing) return;
      drawing = true;
      while (wantPos >= 0) {
        const k = wantPos; wantPos = -1;
        try { const bmp = await createImageBitmap(cap.frames[k].blob); ctx.drawImage(bmp, 0, 0); bmp.close(); } catch (_) {}
      }
      drawing = false;
    };
    let timer = 0, alive = true;
    const loop = () => {
      if (!alive) return;
      if (playing) { pos = pos + 1 >= b || pos < a ? a : pos + 1; show(pos); ph.style.left = pct(pos) + '%'; }
      timer = setTimeout(loop, playing ? cap.frames[pos].dur : 100);
    };
    const idxAt = clientX => {
      const r = track.getBoundingClientRect();
      const ms = Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * total;
      let i = 0; while (i < N && starts[i] + cap.frames[i].dur / 2 < ms) i++;
      return i;
    };
    const drag = (which) => (e) => {
      e.preventDefault(); e.stopPropagation();
      const wasPlaying = playing; playing = false;
      const mv = ev => {
        const i = idxAt(ev.clientX);
        if (which === 1) { a = Math.min(i, b - 2); pos = a; } else { b = Math.max(i, a + 2); pos = b - 1; }
        show(pos); refresh();
      };
      const up = () => { window.removeEventListener('pointermove', mv, true); window.removeEventListener('pointerup', up, true); playing = wasPlaying; pos = a; };
      window.addEventListener('pointermove', mv, true); window.addEventListener('pointerup', up, true);
    };
    h1.addEventListener('pointerdown', drag(1)); h2.addEventListener('pointerdown', drag(2));
    track.addEventListener('pointerdown', e => { const i = Math.min(Math.max(idxAt(e.clientX), a), b - 1); pos = i; show(i); refresh(); });
    play.onclick = () => { playing = !playing; play.textContent = playing ? '일시정지' : '재생'; };
    for (const k in fmts) fmts[k].onclick = () => { fmt = k; refresh(); };
    const close = () => { alive = false; clearTimeout(timer); modal.remove(); window.removeEventListener('keydown', onKey, true); };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } if (e.key === ' ') { e.preventDefault(); e.stopPropagation(); play.onclick(); } };
    window.addEventListener('keydown', onKey, true);
    xb.onclick = close;
    modal.addEventListener('pointerdown', e => { if (e.target === modal) close(); });
    save.onclick = async () => {
      save.disabled = true; save.textContent = '저장 중…';
      try {
        let f = fmt; let w = cap.width, h = cap.height;
        const c2 = f === 'mp4' && (w % 2 || h % 2) ? { ...cap, width: w - (w % 2), height: h - (h % 2) } : cap;
        close();
        await saveCapture(c2, a, b, f);
      } catch (err) { toast('저장 실패', String(err && err.message || err), null, true); }
    };
    refresh(); show(0); loop();
  }

  // ---------------------------------------------------------------- 영상 캡처 (video)
  // Live: SOOP keeps the last ~10 minutes for its Clip feature; the capture window fetches that replay directly.
  // VOD: the window fetches the VOD's own pieces around the playhead. Clip editor: saves the range selected in blue.
  const isClipEditor = () => /^stbbs\./.test(location.hostname) && /\/vodclip\//.test(location.pathname);
  let lastVideoAt = 0;
  function videoCapture() {
    if (Date.now() - lastVideoAt < 1500) return; // double press
    lastVideoAt = Date.now();
    const p = location.pathname.split('/').filter(Boolean);
    let job = null;
    if (isClipEditor()) return clipSave();
    if (/^play\./.test(location.hostname) && p[0]) {
      job = { mode: 'live', bj: p[0], broadNo: /^\d+$/.test(p[1] || '') ? p[1] : '', seconds: settings.videoSeconds };
    } else if (/^vod\./.test(location.hostname) && p[0] === 'player' && /^\d+$/.test(p[1] || '')) {
      const list = candidates().filter(c => c.v.duration > 0 && isFinite(c.v.duration));
      const main = list.length ? largest(list).v : null;
      if (!main) { toast('재생 중인 VOD를 찾지 못했어요', '영상이 재생된 뒤 다시 눌러 주세요.', null, true); return; }
      job = { mode: 'vod', titleNo: p[1], pos: main.currentTime, dur: main.duration, seconds: settings.videoSeconds };
    } else {
      toast('여기서는 영상 캡처를 할 수 없어요', 'SOOP 생방송, VOD(다시보기), Clip 창에서 사용할 수 있어요.', null, true);
      return;
    }
    chrome.runtime.sendMessage({ type: 'soopcap:video-start', job }).catch(err => toast('영상 캡처 창을 열지 못했어요', String(err && err.message || err), null, true));
  }

  // Open SOOP's own Clip window, the way its "캐치 & 유저클립" button does (same URL, window name and size).
  // Runs inside the key press, so Chrome allows the popup; the editor sees this live page as its referrer.
  let broadNoCache = '';
  const liveBroadNo = (bj) => fetch(`https://api-live.${location.hostname.split('.').slice(1).join('.')}/api/v1/live/player-view?streamerId=${encodeURIComponent(bj)}&broadNo=&type=live&pwd=&playerType=html5&streamType=common&quality=HD&mode=landing&fromApi=0&isRevive=false`, { credentials: 'include' })
    .then(r => r.json()).then(j => (j && j.data && j.data.isBroadcasting && j.data.broadNo) ? String(j.data.broadNo) : '').catch(() => '');
  if (/^play\./.test(location.hostname) && window === window.top) {
    const p0 = location.pathname.split('/').filter(Boolean);
    if (p0[0] && !/^\d+$/.test(p0[1] || '')) liveBroadNo(p0[0]).then(n => { broadNoCache = n; }); // URL without the broadcast number
  }
  function openClipWindow() {
    if (/^vod\./.test(location.hostname)) {
      // VOD: SOOP's own (hidden) 유저 클립 button opens the editor at the current playback time; a click from the key press is allowed
      const b = document.querySelector('button.user_clip');
      if (b) b.click();
      else toast('이 VOD에서는 Clip 창을 열 수 없어요', '유저 클립을 만들 수 없는 영상이거나, 페이지가 아직 준비되지 않았어요.', null, true);
      return;
    }
    const p = location.pathname.split('/').filter(Boolean);
    const bj = p[0];
    if (!bj) return;
    const root = location.hostname.split('.').slice(1).join('.');
    const url = no => `https://stbbs.${root}/vodclip/index.php/?bj_id=${encodeURIComponent(bj)}&broad_no=${no}&type=catch&system=html5&second=0&midroll=0`;
    const features = 'width=840,height=795,top=50,left=500, toolbar=no,location=no,directories=no,status=no,menubar=no,scrollbars=no,resizable=no';
    const no = /^\d+$/.test(p[1] || '') ? p[1] : broadNoCache;
    if (no) { window.open(url(no), 'userClip', features); return; }
    // number not known yet: open the window now (while the key press still allows popups), point it once we know
    const w = window.open('about:blank', 'userClip', features);
    liveBroadNo(bj).then(n => {
      if (!n) { if (w) w.close(); toast('지금 방송 중이 아니에요', 'Clip 창은 생방송에서만 열 수 있어요.', null, true); return; }
      broadNoCache = n;
      if (w) w.location.href = url(n);
    });
  }

  let clipCropNow = () => null; // set by the Clip editor setup below
  function clipSave() {
    const track = document.querySelector('#clip-track');
    const video = document.querySelector('#player_area video') || document.querySelector('video');
    const durText = (document.querySelector('.time-duration') || {}).textContent || '';
    const toSec = t => t.trim().split(':').reduce((a, x) => a * 60 + (+x || 0), 0);
    const m3u8 = performance.getEntriesByType('resource').map(e => e.name).filter(u => /\.m3u8(\?|$)/.test(u)).pop();
    if (!track || !video || !(video.duration > 0) || !m3u8) { toast('Clip 영상이 아직 준비되지 않았어요', '영상이 재생된 뒤 다시 눌러 주세요.', null, true); return; }
    const a = +track.dataset.starttime, b = +track.dataset.endtime;
    if (!(b > a)) { toast('저장할 구간을 찾지 못했어요', '아래 타임라인에서 파란 구간을 선택해 주세요.', null, true); return; }
    // the editor shows the last N minutes of its playlist: editor time + (video length - editor length) = playlist time
    const off = durText ? Math.max(0, video.duration - toSec(durText)) : 0;
    const q = new URLSearchParams(location.search);
    const job = { mode: 'clip', m3u8, from: a + off, to: b + off, editorDur: video.duration, bj: q.get('bj_id') || '', broadNo: q.get('broad_no') || '', crop: clipCropNow() };
    chrome.runtime.sendMessage({ type: 'soopcap:video-start', job })
      .then(() => toast(`${Math.round(b - a)}초 구간${job.crop ? '(선택 영역)' : ''}을 저장하는 중…`, '작은 창에서 진행 상황을 보여 드려요.', null, false, 3000))
      .catch(err => toast('저장 창을 열지 못했어요', String(err && err.message || err), null, true));
  }

  // Clip popup: open on 유저클립 (up to 5 min) instead of 캐치, and add a SoopCap 저장 button at the bottom right.
  if (isClipEditor() && window === window.top) {
    let tabDone = false, tabTries = 0, tabWait = false;
    const setup = async () => {
      if (retired) return;
      const s = await SC.getSettings();
      const clipTab = document.querySelector('#topnav_make_clip_btn');
      if (clipTab && clipTab.classList.contains('on')) tabDone = true; // once on 유저클립, leave the user's choice alone
      // the editor ignores tab clicks until its player and timeline are set up: click then, and retry if it didn't take
      if (!tabDone && !tabWait && s.clipAutoTab && clipTab && tabTries < 3 && document.querySelector('#clip-track')) {
        const v = document.querySelector('#player_area video') || document.querySelector('video');
        if (v && v.readyState >= 1) {
          tabWait = true; tabTries++;
          setTimeout(() => { if (!clipTab.classList.contains('on')) clipTab.click(); setTimeout(() => { tabWait = false; setup(); }, 800); }, 300);
        }
      }
      if (!document.getElementById('soopcap-clip-save') && document.querySelector('#clip-track')) {
        const btn = document.createElement('button');
        btn.id = 'soopcap-clip-save'; btn.type = 'button';
        btn.innerHTML = `<b>SoopCap 저장</b><span>${SC.hotkeyLabel(s.videoHotkey)}</span>`;
        btn.title = '파란색으로 선택한 구간을 내 PC에 MP4로 저장 (소리 포함)';
        btn.style.cssText = 'position:fixed;right:14px;bottom:72px;z-index:2147483646;height:40px;padding:0 16px;display:flex;align-items:center;gap:8px;border-radius:8px;border:1.5px solid #fff;background:#17191c;color:#fcfcfd;font:600 14px Pretendard,"Malgun Gothic",sans-serif;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.35)';
        btn.querySelector('span').style.cssText = 'padding:1px 6px;border-radius:4px;background:#3b3d45;font-size:11px';
        btn.addEventListener('mouseenter', () => { btn.style.background = '#2f3137'; });
        btn.addEventListener('mouseleave', () => { btn.style.background = '#17191c'; });
        btn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); clipSave(); });
        document.body.appendChild(btn);
        // sit just above SOOP's blue 클립생성 bar instead of covering it
        const place = () => { const bar = document.querySelector('.u_clip_submit'); const r = bar && bar.getBoundingClientRect(); if (r && r.height) btn.style.bottom = Math.round(window.innerHeight - r.top + 10) + 'px'; };
        place(); window.addEventListener('resize', place); setTimeout(place, 1000);
        restoreClip(s);
        watchTrack();
        setTimeout(() => { drawArea(); flashHint(6000); }, 1200);
      }
    };

    // Capture area: the whole frame unless the user drags on the video (no click needed, unlike 움짤).
    // A click outside the box goes back to the whole frame. Clicks without a drag still reach SOOP's player.
    let clipCrop = null; // fractions of the video frame
    let ui = null, hintT = 0, cd = null, swallow = false;
    const clipVideo = () => document.querySelector('#player_area video') || document.querySelector('video');
    const els = () => {
      if (ui && ui.layer.isConnected) return ui;
      ensureHost();
      const layer = el('div', 'layer'); layer.style.pointerEvents = 'none';
      const shades = [0, 1, 2, 3].map(() => layer.appendChild(el('div', 'cshade')));
      const box = layer.appendChild(el('div', 'cbox')), dims = box.appendChild(el('div', 'dims')), hint = layer.appendChild(el('div', 'chint'));
      const rs = box.appendChild(el('div', 'rs'));
      const { opts, mem, face, faceChk } = areaOpts(settings.videoRememberArea, settings.videoFaceFollow); box.appendChild(opts);
      faceChk.addEventListener('change', e => { settings.videoFaceFollow = e.target.checked; SC.setSettings({ videoFaceFollow: e.target.checked }); drawArea(); });
      dims.title = '끌어서 옮기기'; rs.title = '끌어서 크기 조절';
      dims.addEventListener('pointerdown', handleDrag('move'));
      rs.addEventListener('pointerdown', handleDrag('size'));
      mem.querySelector('input').addEventListener('change', e => { settings.videoRememberArea = e.target.checked; SC.setSettings({ videoRememberArea: e.target.checked }); rememberClip(); });
      shadow.prepend(layer); // under 움짤 selection and toasts
      return (ui = { layer, shades, box, dims, hint, mem, face });
    };
    const drawArea = () => {
      const v = clipVideo(), cr = v && contentRect(v);
      if (!cr) return;
      const u = els(), on = !!clipCrop && state === 'idle';
      u.hint.style.left = cr.x + cr.w / 2 + 'px'; u.hint.style.top = cr.y + 10 + 'px';
      u.hint.innerHTML = clipCrop ? '영역 밖을 클릭하면 <b>전체 화면</b>으로 돌아가요' : '화면을 드래그하면 <b>캡처 영역</b>을 고를 수 있어요 · 지금은 전체 화면';
      u.box.style.display = on ? 'block' : 'none';
      u.shades.forEach(e => { e.style.display = on ? 'block' : 'none'; });
      if (on) {
        const L = cr.x + clipCrop.x * cr.w, T = cr.y + clipCrop.y * cr.h, W = clipCrop.w * cr.w, H = clipCrop.h * cr.h;
        Object.assign(u.box.style, { left: L + 'px', top: T + 'px', width: W + 'px', height: H + 'px' });
        [[cr.x, cr.y, cr.w, T - cr.y], [cr.x, T + H, cr.w, cr.y + cr.h - T - H], [cr.x, T, L - cr.x, H], [L + W, T, cr.x + cr.w - L - W, H]]
          .forEach(([x, y, w, h], i) => Object.assign(u.shades[i].style, { left: x + 'px', top: y + 'px', width: Math.max(0, w) + 'px', height: Math.max(0, h) + 'px' }));
        u.dims.textContent = `${Math.round(clipCrop.w * v.videoWidth)}×${Math.round(clipCrop.h * v.videoHeight)}` + (settings.videoFaceFollow ? ' · 얼굴 따라가기' : '');
        u.dims.style.top = clipCrop.y * cr.h < 26 ? '2px' : '-24px';
        u.box.classList.toggle('low', (clipCrop.y + clipCrop.h) * cr.h > cr.h - 56);
        u.mem.querySelector('input').checked = !!settings.videoRememberArea; u.face.querySelector('input').checked = !!settings.videoFaceFollow;
      }
      const b = document.getElementById('soopcap-clip-save');
      if (b) b.querySelector('b').textContent = clipCrop ? 'SoopCap 저장 · 영역' : 'SoopCap 저장';
    };
    // move (size label) / resize (bottom-right corner); Shift keeps it square
    const handleDrag = kind => e => {
      if (e.button !== 0 || !clipCrop) return;
      const v = clipVideo(), cr = v && contentRect(v);
      if (!cr) return;
      e.preventDefault(); e.stopPropagation();
      const p0 = where(e, cr), c0 = { ...clipCrop };
      const mv = ev => {
        ev.preventDefault(); ev.stopPropagation();
        const p = where(ev, cr);
        if (kind === 'move') clipCrop = { ...c0, x: Math.max(0, Math.min(1 - c0.w, c0.x + p.x - p0.x)), y: Math.max(0, Math.min(1 - c0.h, c0.y + p.y - p0.y)) };
        else {
          let w = Math.max(32 / v.videoWidth, Math.min(1 - c0.x, p.x - c0.x)), h = Math.max(32 / v.videoHeight, Math.min(1 - c0.y, p.y - c0.y));
          if (ev.shiftKey) { const side = Math.min(Math.max(w * cr.w, h * cr.h), (1 - c0.x) * cr.w, (1 - c0.y) * cr.h); w = side / cr.w; h = side / cr.h; }
          clipCrop = { ...c0, w, h };
        }
        drawArea();
      };
      const up = ev => {
        window.removeEventListener('pointermove', mv, true); window.removeEventListener('pointerup', up, true);
        ev.stopPropagation(); swallow = true; setTimeout(() => { swallow = false; }, 400);
        drawArea(); rememberClip();
      };
      window.addEventListener('pointermove', mv, true); window.addEventListener('pointerup', up, true);
    };
    // 영역 기억하기: the area comes back next time a Clip window (or Ctrl+` window) opens; the whole frame forgets it
    const rememberClip = () => {
      if (!settings.videoRememberArea) return;
      const a = clipCrop ? { x: +clipCrop.x.toFixed(4), y: +clipCrop.y.toFixed(4), w: +clipCrop.w.toFixed(4), h: +clipCrop.h.toFixed(4) } : null;
      settings.videoSavedArea = a; SC.setSettings({ videoSavedArea: a });
    };
    const restoreClip = st => { const a = st.videoRememberArea && st.videoSavedArea; if (!clipCrop && a && a.w > 0 && a.h > 0) clipCrop = { ...a }; };
    const flashHint = ms => { const u = els(); u.hint.style.opacity = 1; clearTimeout(hintT); hintT = setTimeout(() => { u.hint.style.opacity = 0; }, ms); };
    const where = (e, cr) => ({ x: Math.max(0, Math.min(1, (e.clientX - cr.x) / cr.w)), y: Math.max(0, Math.min(1, (e.clientY - cr.y) / cr.h)) });
    const insideRect = (e, cr) => e.clientX >= cr.x && e.clientX <= cr.x + cr.w && e.clientY >= cr.y && e.clientY <= cr.y + cr.h;
    window.addEventListener('pointerdown', e => {
      if (e.button !== 0 || state !== 'idle' || retired) return;
      if (host && e.target === host) return; // SoopCap's own handles and checkbox
      const v = clipVideo(), cr = v && contentRect(v);
      if (!cr || !insideRect(e, cr)) return;
      if (e.target.closest && e.target.closest('button, a, input, textarea, [role=button], [role=slider]')) return; // SOOP's own controls
      const p = where(e, cr);
      const inBox = !!clipCrop && p.x >= clipCrop.x && p.x <= clipCrop.x + clipCrop.w && p.y >= clipCrop.y && p.y <= clipCrop.y + clipCrop.h;
      cd = { sx: e.clientX, sy: e.clientY, p0: p, inBox, c0: clipCrop && { ...clipCrop }, moved: false, v };
    }, true);
    window.addEventListener('pointermove', e => {
      const v = clipVideo(), cr = v && contentRect(v);
      if (!cr) return;
      if (!cd) { if (state === 'idle' && insideRect(e, cr)) { drawArea(); flashHint(2500); } return; }
      if (!cd.moved) { if (Math.hypot(e.clientX - cd.sx, e.clientY - cd.sy) < 6) return; cd.moved = true; }
      e.preventDefault(); e.stopPropagation();
      const p = where(e, cr);
      if (cd.inBox) {
        const c = cd.c0;
        clipCrop = { ...c, x: Math.max(0, Math.min(1 - c.w, c.x + p.x - cd.p0.x)), y: Math.max(0, Math.min(1 - c.h, c.y + p.y - cd.p0.y)) };
      } else {
        let x1 = p.x, y1 = p.y;
        if (e.shiftKey) { // square, in screen pixels
          const side = Math.min(Math.max(Math.abs(x1 - cd.p0.x) * cr.w, Math.abs(y1 - cd.p0.y) * cr.h),
            (x1 >= cd.p0.x ? 1 - cd.p0.x : cd.p0.x) * cr.w, (y1 >= cd.p0.y ? 1 - cd.p0.y : cd.p0.y) * cr.h);
          x1 = cd.p0.x + Math.sign(x1 - cd.p0.x || 1) * side / cr.w;
          y1 = cd.p0.y + Math.sign(y1 - cd.p0.y || 1) * side / cr.h;
        }
        clipCrop = { x: Math.min(cd.p0.x, x1), y: Math.min(cd.p0.y, y1), w: Math.abs(x1 - cd.p0.x), h: Math.abs(y1 - cd.p0.y) };
      }
      drawArea();
    }, true);
    window.addEventListener('pointerup', e => {
      if (!cd) return;
      const c = cd; cd = null;
      if (c.moved) {
        swallow = true; e.preventDefault(); e.stopPropagation();
        if (clipCrop && (clipCrop.w * c.v.videoWidth < 32 || clipCrop.h * c.v.videoHeight < 32)) clipCrop = null; // too small to be meant
        if (clipCrop && clipCrop.w > 0.985 && clipCrop.h > 0.985) clipCrop = null;
      } else if (clipCrop && !c.inBox) { clipCrop = null; swallow = true; e.stopPropagation(); } // back to the whole frame
      if (swallow) setTimeout(() => { swallow = false; }, 400);
      drawArea(); flashHint(3000); rememberClip();
    }, true);
    window.addEventListener('click', e => { if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); } }, true);
    document.addEventListener('selectstart', e => { if (cd && cd.moved) e.preventDefault(); }, true);
    window.addEventListener('resize', () => drawArea());
    window.addEventListener('keydown', e => { if (e.key === 'Escape' && clipCrop && state === 'idle') { clipCrop = null; drawArea(); rememberClip(); } }, true);
    clipCropNow = () => clipCrop;

    // Short ranges are for SoopCap 저장 only (clipmin.js lets the timeline go below SOOP's minimum):
    // SOOP's own 클립생성 stays off while the range is shorter than SOOP's minimum.
    const soopMin = () => { const c = document.querySelector('#topnav_make_catch_btn'); return c && c.classList.contains('on') ? 10 : 20; }; // SOOP's own minimums (유저클립 20s, 캐치 10s)
    const rangeLen = () => { const t = document.querySelector('#clip-track'); return t && t.dataset.endtime != null ? +t.dataset.endtime - +t.dataset.starttime : Infinity; };
    const isShort = () => rangeLen() < soopMin() - 0.01;
    let weDisabled = false, origText = null;
    const guardSubmit = () => {
      const btn = document.querySelector('.u_clip_submit');
      if (!btn) return;
      const span = btn.querySelector('span') || btn;
      if (isShort()) {
        if (!weDisabled) { origText = span.textContent; weDisabled = true; }
        btn.disabled = true; btn.setAttribute('aria-disabled', 'true'); btn.classList.add('disabled');
        btn.style.opacity = '.55'; btn.style.cursor = 'not-allowed';
        span.textContent = `SOOP 클립은 최소 ${soopMin()}초예요 · 짧은 구간은 SoopCap 저장으로 받을 수 있어요`;
      } else if (weDisabled) {
        weDisabled = false;
        btn.disabled = false; btn.setAttribute('aria-disabled', 'false'); btn.classList.remove('disabled');
        btn.style.opacity = ''; btn.style.cursor = '';
        if (origText != null) span.textContent = origText;
      }
    };
    const blockShort = e => {
      if (!isShort()) return;
      const t = e.target;
      if (e.type === 'submit' || (t.closest && t.closest('.u_clip_submit'))) {
        e.preventDefault(); e.stopImmediatePropagation();
        toast(`SOOP 클립은 최소 ${soopMin()}초예요`, '이 구간은 오른쪽 아래 SoopCap 저장으로 내 PC에 받을 수 있어요.', null, true, 5000);
      }
    };
    document.addEventListener('click', blockShort, true);
    document.addEventListener('submit', blockShort, true);
    const watchTrack = () => {
      const t = document.querySelector('#clip-track');
      if (!t || t.__scWatched) return;
      t.__scWatched = true;
      new MutationObserver(guardSubmit).observe(t, { attributes: true, attributeFilter: ['data-starttime', 'data-endtime'] });
      ['#topnav_make_catch_btn', '#topnav_make_clip_btn'].forEach(sel => { const b = document.querySelector(sel); if (b) new MutationObserver(() => setTimeout(guardSubmit, 0)).observe(b, { attributes: true, attributeFilter: ['class'] }); });
      guardSubmit();
    };
    const mo = new MutationObserver(() => setup());
    const start = () => { setup(); mo.observe(document.body, { childList: true, subtree: true }); setTimeout(() => mo.disconnect(), 30000); };
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
    document.addEventListener('soopcap:takeover', () => { const b = document.getElementById('soopcap-clip-save'); if (b) b.remove(); if (ui) ui.layer.remove(); retired = true; }, { once: true });
  }
})();
