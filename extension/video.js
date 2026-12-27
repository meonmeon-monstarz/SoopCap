// 영상 캡처 window: get SOOP's own video pieces (live Clip replay / VOD / Clip editor range), trim, encode, save.
(async () => {
  const $ = id => document.getElementById(id);
  const job = JSON.parse(decodeURIComponent(location.hash.slice(1) || '{}'));
  let settings = await SC.getSettings();
  let quality = settings.videoQuality, split = !!settings.videoSplit;
  const ac = new AbortController();
  const root = (() => { try { const h = new URL(job.tabUrl).hostname; return /co\.kr$/.test(h) ? 'sooplive.co.kr' : h.split('.').slice(-2).join('.'); } catch (_) { return 'sooplive.com'; } })();
  const type = job.mode === 'vod' ? 'vod' : job.mode === 'clip' ? 'clip' : 'live';
  const metaP = chrome.runtime.sendMessage({ type: 'soopcap:video-meta', url: job.tabUrl, hint: { type } }).catch(() => ({}));
  metaP.then(m => { $('src').textContent = [type === 'live' ? 'LIVE 다시보기' : type === 'vod' ? 'VOD' : 'Clip 구간', m && (m.nick || m.streamer), m && m.title].filter(Boolean).join(' · '); });
  if (job.mode === 'clip') document.body.classList.add('clip');

  const busy = (t, frac, sub) => { $('busy').style.display = ''; $('busy').classList.remove('err'); $('bt').textContent = t; $('bp').style.width = Math.round((frac || 0) * 100) + '%'; $('bs').textContent = sub || ''; };
  const fail = (err) => { $('busy').style.display = ''; $('busy').classList.add('err'); $('bt').textContent = '영상 캡처 실패'; $('bp').style.width = '0'; $('bs').textContent = String(err && err.message || err); console.error(err); };
  const mb = n => (n / 1048576).toFixed(n > 10 * 1048576 ? 0 : 1) + 'MB';
  const fmt = t => { t = Math.max(0, t); const m = Math.floor(t / 60), s = t - m * 60; return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`; };

  $('close').onclick = () => window.close();
  window.addEventListener('beforeunload', e => {
    if (saving && !finished) { e.preventDefault(); e.returnValue = ''; return; } // closing now would lose the file
    ac.abort();
  });

  // ---------------------------------------------------------------- source -> pieces
  async function mediaPlaylist(url) {
    let text = await SCVid.fetchText(url, ac.signal);
    let pl = SCVid.parsePlaylist(text, url);
    if (pl.variants) { // master: highest variant
      const v = pl.variants.sort((a, b) => b.bandwidth - a.bandwidth)[0];
      text = await SCVid.fetchText(v.url, ac.signal); pl = SCVid.parsePlaylist(text, v.url);
    }
    if (!pl.segs || !pl.segs.length || !pl.map) throw new Error('지원하지 않는 영상 형식이에요');
    return pl;
  }
  const cover = (pl, a, b) => pl.segs.filter(s => s.start + s.dur > a + 1e-3 && s.start < b - 1e-3);

  async function locate() {
    const want = Math.max(5, +job.seconds || settings.videoSeconds || 60);
    if (job.mode === 'live') {
      busy('SOOP 다시보기 정보를 받는 중…', 0.02);
      const info = await chrome.runtime.sendMessage({ type: 'soopcap:clip-info', bj: job.bj, broadNo: job.broadNo, root });
      if (!info || !info.ok) throw new Error((info && info.error) || '다시보기 정보를 받지 못했어요');
      const pl = await mediaPlaylist(info.url);
      const segs = cover(pl, pl.total - want - 0.5, pl.total + 1);
      return { pl, segs, sel: [Math.max(0, pl.total - want), pl.total] };
    }
    if (job.mode === 'vod') {
      busy('VOD 정보를 받는 중…', 0.02);
      const r = await fetch(`https://api.m.${root}/station/video/a/view`, { method: 'POST', credentials: 'include', body: new URLSearchParams({ nTitleNo: job.titleNo, nApiLevel: '11', nPlaylistIdx: '0' }) }).then(r => r.json());
      const files = (r && r.data && r.data.files) || [];
      if (!files.length) throw new Error((r && r.data && r.data.message) || 'VOD 파일 정보를 받지 못했어요 (로그인이 필요한 영상일 수 있어요)');
      // match the playing part by length; a ~30s pre-roll ad matches nothing
      const file = files.find(f => Math.abs(f.duration / 1000 - job.dur) < 3) || (files.length === 1 && job.dur > 90 ? files[0] : null);
      if (!file) throw new Error('재생 중인 VOD 파트를 찾지 못했어요. 광고가 끝난 뒤 다시 시도해 주세요.');
      const qi = file.quality_info || [];
      const q = SC.VIDEO_QUALITY[quality] || SC.VIDEO_QUALITY['720p30'];
      // a 720p source is far cheaper to download and decode than 1080p when the output is 720p anyway
      const pick = (q.maxH && q.maxH <= 720 && qi.find(x => /^720/.test(x.label))) || qi.find(x => x.name === 'original') || qi.find(x => x.file) || { file: file.file };
      const pl = await mediaPlaylist(pick.file);
      const end = Math.min(pl.total, job.pos), start = Math.max(0, end - want);
      return { pl, segs: cover(pl, start - 0.5, end + 0.5), sel: [start, end] };
    }
    if (job.mode === 'clip') {
      busy('Clip 구간을 준비하는 중…', 0.02);
      const pl = await mediaPlaylist(job.m3u8);
      if (job.editorDur && Math.abs(pl.total - job.editorDur) > 4) throw new Error('Clip 창의 영상이 갱신됐어요. Clip 창을 다시 열고 시도해 주세요.');
      return { pl, segs: cover(pl, job.from - 0.5, job.to + 0.5), sel: [job.from, job.to] };
    }
    throw new Error('알 수 없는 캡처 요청이에요');
  }

  let media, sel, preview;
  async function load() {
    const { pl, segs, sel: abs } = await locate();
    if (!segs.length) throw new Error('선택한 구간의 영상이 없어요');
    busy('영상을 받는 중…', 0.05, `${segs.length}조각`);
    const init = await SCVid.fetchBytes(pl.map.url, pl.map.range, ac.signal);
    const pieces = await SCVid.downloadSegments(segs, { signal: ac.signal, onProgress: (bytes, n) => busy('영상을 받는 중…', 0.05 + 0.9 * n / segs.length, `${mb(bytes)} · ${n}/${segs.length}`) });
    media = SCVid.demux(init, pieces);
    const base = segs[0].start; // media time 0 = start of the first downloaded piece
    sel = [Math.max(0, abs[0] - base), Math.min(media.duration, abs[1] - base)];
  }

  // ---------------------------------------------------------------- trim UI (live / VOD)
  const v = $('v');
  let scrubbing = false;
  function layout() {
    const D = media.duration;
    $('sel').style.left = (sel[0] / D * 100) + '%';
    $('sel').style.right = (100 - sel[1] / D * 100) + '%';
    $('range').textContent = `${fmt(sel[0])} ~ ${fmt(sel[1])} (${(sel[1] - sel[0]).toFixed(1)}초)`;
    $('est').textContent = estimate();
    document.querySelectorAll('#q button').forEach(b => b.classList.toggle('on', b.dataset.v === quality));
    $('split').checked = split;
  }
  function estimate() {
    const q = SC.VIDEO_QUALITY[quality], d = sel[1] - sel[0];
    const audio = media.audio ? 330000 : 0;
    let bytes;
    if (crop) { // re-encoded: the chosen bitrate, or the source's bits per pixel for the area (as vcap does)
      const V = media.video, span = media.duration || 1, src = V.samples.reduce((n, s) => n + s.data.byteLength, 0) * 8 / span;
      const br = q.bitrate || Math.max(1.5e6, Math.min(16e6, src * crop.w * crop.h * 1.25));
      bytes = (br + audio) * d / 8;
    } else if (q.bitrate) bytes = (q.bitrate + audio) * d / 8;
    else bytes = media.video.samples.filter(s => s.pts >= sel[0] && s.pts < sel[1]).reduce((n, s) => n + s.data.byteLength, 0) + audio * d / 8;
    const parts = split ? Math.max(1, Math.ceil(bytes / (settings.videoSplitMB * 1e6 * 0.95))) : 1;
    return `· 약 ${mb(bytes)}${parts > 1 ? ` · ${parts}개 파일로 분할` : ''}${crop ? ` · 영역 ${cropPx().w}×${cropPx().h}` : ''}`;
  }
  function tick() {
    if (!media) return;
    $('ph').style.left = (v.currentTime / media.duration * 100) + '%';
    if (crop && $('facechk').checked !== followAt(v.currentTime)) $('facechk').checked = followAt(v.currentTime); // the checkbox shows the state at the playhead
    if (!v.paused && !scrubbing && v.currentTime >= sel[1]) v.currentTime = sel[0];
    $('play').textContent = v.paused ? '▶' : '❚❚';
    requestAnimationFrame(tick);
  }
  function bindTimeline() {
    const tl = $('tl');
    const toT = x => { const r = tl.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left) / r.width)) * media.duration; };
    // edge handles: start/end · Shift+drag inside the range: move it · anything else (white playhead, track): scrub
    let drag = null;
    tl.addEventListener('pointerdown', e => {
      const t = toT(e.clientX);
      if (e.target === $('hl')) drag = { k: 'l' };
      else if (e.target === $('hr')) drag = { k: 'r' };
      else if (e.target === $('sel') && e.shiftKey) drag = { k: 'm', t0: t, s0: sel.slice() };
      else { drag = { k: 's', resume: !v.paused }; v.pause(); v.currentTime = t; scrubbing = true; }
      tl.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    tl.addEventListener('pointermove', e => {
      if (!drag) return;
      const t = toT(e.clientX), D = media.duration, MIN = 0.5;
      if (drag.k === 's') { v.currentTime = t; return; }
      if (drag.k === 'l') { sel[0] = Math.min(t, sel[1] - MIN); v.currentTime = sel[0]; }
      else if (drag.k === 'r') { sel[1] = Math.max(t, sel[0] + MIN); v.currentTime = Math.max(sel[0], sel[1] - 1.5); }
      else { const d = Math.max(-drag.s0[0], Math.min(D - drag.s0[1], t - drag.t0)); sel = [drag.s0[0] + d, drag.s0[1] + d]; }
      layout();
    });
    const end = () => {
      if (drag && drag.k === 's') { scrubbing = false; if (drag.resume) v.play().catch(() => {}); }
      drag = null;
    };
    tl.addEventListener('pointerup', end);
    tl.addEventListener('pointercancel', end);
    $('play').onclick = () => { if (v.paused) { if (v.currentTime < sel[0] || v.currentTime >= sel[1]) v.currentTime = sel[0]; v.play(); } else v.pause(); };
    document.querySelectorAll('#q button').forEach(b => b.onclick = () => { quality = b.dataset.v; layout(); });
    $('split').onchange = e => { split = e.target.checked; layout(); };
    $('save').onclick = () => save();
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape') { if (crop && !saving) { crop = null; placeArea(); layout(); rememberNow(); return; } return window.close(); }
      if (saving) return;
      if (e.key === 'Enter') { e.preventDefault(); save(); }
      else if (e.code === 'Space') { e.preventDefault(); $('play').click(); }
      else if (e.code === 'KeyI') { sel[0] = Math.min(v.currentTime, sel[1] - 0.5); layout(); }
      else if (e.code === 'KeyO') { sel[1] = Math.max(v.currentTime, sel[0] + 0.5); layout(); }
      else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') { e.preventDefault(); v.currentTime = Math.max(0, Math.min(media.duration, v.currentTime + (e.code === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 5 : 1))); }
    });
  }


  // ---------------------------------------------------------------- capture area (whole frame unless the user drags one)
  let crop = null; // {x, y, w, h} as fractions of the video frame; null = whole frame
  const area = $('area'), box = $('box');
  const srcW = () => media.video.track.width, srcH = () => media.video.track.height;
  const cropPx = () => crop && { x: Math.round(crop.x * srcW()), y: Math.round(crop.y * srcH()), w: Math.round(crop.w * srcW()) & ~1, h: Math.round(crop.h * srcH()) & ~1 };
  function placeArea() {
    if (!media || !v.videoWidth) return;
    const st = $('stage').getBoundingClientRect(), r = v.getBoundingClientRect();
    Object.assign(area.style, { left: r.left - st.left + 'px', top: r.top - st.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    area.classList.add('on');
    box.classList.toggle('on', !!crop); area.classList.toggle('crop', !!crop); drawFollow();
    if (crop) {
      Object.assign(box.style, { left: crop.x * r.width + 'px', top: crop.y * r.height + 'px', width: crop.w * r.width + 'px', height: crop.h * r.height + 'px' });
      const L = crop.x * r.width, T = crop.y * r.height, R = (crop.x + crop.w) * r.width, B = (crop.y + crop.h) * r.height;
      const sh = area.querySelectorAll('.shade'); // darken everything outside the box
      [[0, 0, r.width, T], [0, B, r.width, r.height - B], [0, T, L, B - T], [R, T, r.width - R, B - T]].forEach(([x, y, w, h], i) => Object.assign(sh[i].style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' }));
      const px = cropPx(); $('dim').textContent = `${px.w}×${px.h}` + (followAny(sel ? sel[0] : 0, sel ? sel[1] : Infinity) ? ' · 얼굴 따라가기' : '');
      $('dim').style.top = crop.y * r.height < 26 ? '2px' : '-24px'; // keep the label inside the stage
      box.classList.toggle('low', (crop.y + crop.h) * r.height > r.height - 56); // checkbox inside the box near the bottom edge
      $('memchk').checked = !!settings.videoRememberArea; $('facechk').checked = followAt(v.currentTime);
    }
    $('areahint').innerHTML = crop ? '영역 밖을 클릭하면 <b>전체 화면</b>으로 돌아가요' : '화면을 드래그하면 <b>캡처 영역</b>을 고를 수 있어요 · 지금은 전체 화면';
  }
  let hintTimer = 0;
  const flashHint = (ms = 2500) => { $('areahint').style.opacity = 1; clearTimeout(hintTimer); hintTimer = setTimeout(() => { $('areahint').style.opacity = 0; }, ms); };
  function bindArea() {
    const frac = e => { const r = area.getBoundingClientRect(); return { r, x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) }; };
    let ad = null;
    area.addEventListener('pointerdown', e => {
      if (e.button !== 0 || saving) return;
      if (e.target.closest('#opts')) return; // the checkboxes
      const p = frac(e);
      const inBox = crop && p.x >= crop.x && p.x <= crop.x + crop.w && p.y >= crop.y && p.y <= crop.y + crop.h;
      ad = e.target === $('rs') ? { k: 'size', p0: p, c0: { ...crop } }
        : inBox || e.target === $('dim') ? { k: 'move', p0: p, c0: { ...crop } } : { k: 'new', p0: p, moved: false };
      area.setPointerCapture(e.pointerId); e.preventDefault();
    });
    area.addEventListener('pointermove', e => {
      flashHint();
      if (!ad) return;
      const p = frac(e), r = p.r;
      if (ad.k === 'size') { // bottom-right corner: resize, top-left stays put (Shift: square)
        const c = ad.c0;
        let w = Math.max(32 / srcW(), Math.min(1 - c.x, p.x - c.x)), h = Math.max(32 / srcH(), Math.min(1 - c.y, p.y - c.y));
        if (e.shiftKey) { const side = Math.min(Math.max(w * r.width, h * r.height), (1 - c.x) * r.width, (1 - c.y) * r.height); w = side / r.width; h = side / r.height; }
        crop = { ...c, w, h };
      } else if (ad.k === 'move') {
        const c = ad.c0;
        crop = { ...c, x: Math.max(0, Math.min(1 - c.w, c.x + p.x - ad.p0.x)), y: Math.max(0, Math.min(1 - c.h, c.y + p.y - ad.p0.y)) };
      } else {
        if (!ad.moved && Math.hypot((p.x - ad.p0.x) * r.width, (p.y - ad.p0.y) * r.height) < 5) return; // still a click
        ad.moved = true;
        let x1 = p.x, y1 = p.y;
        if (e.shiftKey) { // square, in screen pixels
          const side = Math.min(Math.max(Math.abs(x1 - ad.p0.x) * r.width, Math.abs(y1 - ad.p0.y) * r.height),
            (x1 >= ad.p0.x ? 1 - ad.p0.x : ad.p0.x) * r.width, (y1 >= ad.p0.y ? 1 - ad.p0.y : ad.p0.y) * r.height);
          x1 = ad.p0.x + Math.sign(x1 - ad.p0.x || 1) * side / r.width;
          y1 = ad.p0.y + Math.sign(y1 - ad.p0.y || 1) * side / r.height;
        }
        crop = { x: Math.min(ad.p0.x, x1), y: Math.min(ad.p0.y, y1), w: Math.abs(x1 - ad.p0.x), h: Math.abs(y1 - ad.p0.y) };
      }
      placeArea(); layout();
    });
    const end = () => {
      if (!ad) return;
      if (ad.k === 'new' && !ad.moved) crop = null; // a click outside the box: back to the whole frame
      if (crop && (crop.w * srcW() < 32 || crop.h * srcH() < 32)) crop = null; // too small to be meant
      if (crop && crop.w > 0.985 && crop.h > 0.985) crop = null;
      ad = null; placeArea(); layout(); flashHint(3000); rememberNow();
    };
    area.addEventListener('pointerup', end);
    area.addEventListener('pointercancel', end);
    window.addEventListener('resize', placeArea);
    $('facechk').addEventListener('change', e => { settings.videoFaceFollow = e.target.checked; SC.setSettings({ videoFaceFollow: e.target.checked }); setFollowFrom(v.currentTime, e.target.checked); placeArea(); });
    $('memchk').addEventListener('change', e => { settings.videoRememberArea = e.target.checked; SC.setSettings({ videoRememberArea: e.target.checked }); rememberNow(); });
  }
  // 영역 기억하기: keep the area for the next Ctrl+` window and Clip editor (back to the whole frame forgets it)
  function rememberNow() {
    if (!settings.videoRememberArea) return;
    const a = crop ? { x: +crop.x.toFixed(4), y: +crop.y.toFixed(4), w: +crop.w.toFixed(4), h: +crop.h.toFixed(4) } : null;
    settings.videoSavedArea = a; SC.setSettings({ videoSavedArea: a });
  }
  const savedArea = () => { const a = settings.videoRememberArea && settings.videoSavedArea; return a && a.w > 0 && a.h > 0 && a.x >= 0 && a.y >= 0 && a.x + a.w <= 1.001 && a.y + a.h <= 1.001 ? { ...a } : null; };

  // 얼굴 따라가기 (test): the chosen box follows the face inside it, looking for it 10 times a second
  // In this window 얼굴 따라가기 is set along the clip: ticking or unticking applies from the playback position onward.
  // marks: [{ t, on }] in clip time, sorted; the green strip on the timeline shows where it's on.
  let fmarks = [{ t: 0, on: !!settings.videoFaceFollow }];
  const followAt = t => { let on = false; for (const m of fmarks) { if (m.t <= t + 1e-6) on = m.on; else break; } return on; };
  const followAny = (a, b) => fmarks.some((m, i) => m.on && m.t < b && (i + 1 >= fmarks.length || fmarks[i + 1].t > a));
  function setFollowFrom(t, on) {
    fmarks = fmarks.filter(m => m.t < t - 1e-6);
    if (!fmarks.length) fmarks.push({ t: 0, on: false });
    fmarks.push({ t: Math.max(0, t), on });
    drawFollow();
  }
  function drawFollow() {
    const box = $('fsegs'); if (!box || !media) return;
    box.innerHTML = '';
    const D = media.duration;
    fmarks.forEach((m, i) => {
      if (!m.on) return;
      const end = i + 1 < fmarks.length ? fmarks[i + 1].t : D;
      if (end <= m.t) return;
      const d = document.createElement('div'); d.className = 'fseg';
      d.style.left = (m.t / D * 100) + '%'; d.style.width = ((end - m.t) / D * 100) + '%';
      box.appendChild(d);
    });
    box.style.display = crop ? '' : 'none';
  }

  async function makeFollow() {
    busy('얼굴 인식 준비 중…', 0);
    let det;
    try { det = await SCFace.load(); } catch (err) { console.warn('[SoopCap] face detector', err); return null; } // save without following
    const fol = new SCFollow(cropPx(), srcW(), srcH());
    let lastDet = -Infinity, lastT = null;
    let wasOn = null;
    return (frame, t, kx, ky) => {
      const dt = lastT === null ? 0 : t - lastT; lastT = t;
      const on = job.mode === 'clip' ? true : followAt(t);
      if (on && wasOn === false) { fol.face = null; fol.off = null; fol.tx = fol.cx; fol.ty = fol.cy; } // turned on again: lock onto the face from where the box is now
      wasOn = on;
      if (!on) return fol.step(0); // off: the box stays where it is
      if (t - lastDet >= 0.1) { lastDet = t; try { fol.feed(SCFace.detectIn(det, frame, fol.region(), kx, ky), t); } catch (_) {} }
      return fol.step(dt);
    };
  }

  // ---------------------------------------------------------------- save
  let saving = false, finished = false, savedWhere = '';
  async function save() {
    if (saving || !media) return;
    saving = true;
    v.pause();
    $('save').disabled = true;
    try {
      settings = await SC.getSettings();
      if (settings.videoSaveMode === 'folder') {
        const h = await SCdb.idbGet('videoDirHandle').catch(() => null);
        if (h && (await h.queryPermission({ mode: 'readwrite' })) !== 'granted') await h.requestPermission({ mode: 'readwrite' }).catch(() => {});
      }
      const q = SC.VIDEO_QUALITY[quality] || SC.VIDEO_QUALITY['720p30'];
      const follow = crop && (job.mode === 'clip' ? settings.videoFaceFollow : followAny(sel[0], sel[1])) ? await makeFollow() : null;
      const label = follow ? '얼굴을 따라가며 변환 중…' : '변환 중…';
      busy(q.bitrate || crop ? label : '파일 만드는 중…', 0);
      const out = await SCVid.build(media, {
        from: sel[0], to: sel[1], maxH: q.maxH, fps: q.fps, bitrate: q.bitrate, crop: cropPx(),
        split, maxBytes: settings.videoSplitMB * 1e6, signal: ac.signal, follow,
        onProgress: (ph, f) => busy(label, f, `${Math.round(f * 100)}%`),
      });
      busy('저장 중…', 1);
      const meta = await Promise.race([metaP, new Promise(r => setTimeout(() => r({}), 3000))]) || {};
      const m = { streamer: meta.streamer || job.bj || 'soop', nick: meta.nick || '', title: meta.title || '', type };
      const baseName = SC.renderTemplate(settings.videoTemplate || settings.template, { ...m, width: out.width, height: out.height, dur: out.duration.toFixed(1), mode: 'video' });
      const results = [];
      for (let i = 0; i < out.parts.length; i++) {
        const blob = out.parts[i];
        const filename = out.parts.length > 1 ? `${baseName}_${i + 1}.mp4` : `${baseName}.mp4`;
        const id = crypto.randomUUID();
        const [a, b] = out.ranges[i];
        await SCdb.pendingPut({ id, kind: 'video', filename, mime: 'video/mp4', size: blob.size, created: Date.now(), blob,
          width: out.width, height: out.height, dur: b - a, streamer: m.streamer, nick: m.nick });
        busy('저장 중…', (i + 1) / out.parts.length, `${i + 1}/${out.parts.length}`);
        const r = await chrome.runtime.sendMessage({ type: 'soopcap:save-stored', id });
        results.push({ ...(r || { ok: false, error: '응답 없음' }), filename, size: blob.size });
      }
      done(results);
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      fail(err);
      saving = false; finished = false; $('save').disabled = false;
      setTimeout(() => { if (media && job.mode !== 'clip') $('busy').style.display = 'none'; }, 4000);
    }
  }

  function done(results) {
    finished = true;
    const okAll = results.every(r => r.ok);
    const pending = results.some(r => r.pending);
    $('busy').style.display = '';
    $('busy').classList.toggle('err', !okAll);
    $('bt').textContent = okAll ? `저장했어요 · ${results.length > 1 ? results.length + '개 파일' : results[0].name || results[0].filename}`
      : pending ? '임시 보관함에 보관했어요' : '저장하지 못했어요';
    $('bp').style.width = '100%';
    savedWhere = (results.find(r => r.where) || {}).where || '';
    $('bs').textContent = results.map(r => `${r.name || r.filename} · ${mb(r.size)}${r.ok ? '' : ' · ' + (r.error || '실패')}`).join('\n') + (savedWhere ? `\n${savedWhere}` : '') + (pending ? '\n폴더 권한을 허용한 뒤 임시 보관함에서 저장하세요' : '');
    chrome.runtime.sendMessage({ type: 'soopcap:badge' }).catch(() => {});
    let t = 0;
    // 삭제: remove what was just saved (all parts)
    const dels = results.map(r => r.del).filter(Boolean);
    const dl = dels.find(d => d.dl != null);
    if (dl) { // 폴더 열기: Explorer with the (first) file selected
      const open = Object.assign(document.createElement('button'), { className: 'btn-primary', textContent: '폴더 열기' });
      open.style.marginTop = '8px';
      open.onclick = () => { clearInterval(t); chrome.downloads.show(dl.dl); };
      $('busy').appendChild(open);
    }
    if (dels.length) {
      const del = Object.assign(document.createElement('button'), { className: 'btn-ghost', textContent: results.length > 1 ? `삭제 (${results.length}개 파일)` : '삭제' });
      del.style.cssText = 'margin-top:8px;color:#ff8a90';
      del.onclick = async () => {
        clearInterval(t); del.disabled = true;
        const rs = await Promise.all(dels.map(d => chrome.runtime.sendMessage({ type: 'soopcap:delete-saved', del: d }).catch(err => ({ ok: false, error: String(err && err.message || err) }))));
        const ok = rs.every(r => r && r.ok);
        $('bt').textContent = ok ? '삭제했어요' : '일부를 삭제하지 못했어요';
        $('bs').textContent = ok ? '창을 닫아도 돼요' : rs.filter(r => !r || !r.ok).map(r => (r && r.error) || '실패').join('\n');
        del.remove();
        chrome.runtime.sendMessage({ type: 'soopcap:badge' }).catch(() => {});
      };
      $('busy').appendChild(del);
    }
    if (okAll) {
      // fast path: the user wants to go upload; close by itself unless they're looking at it
      let left = job.mode === 'clip' ? 3 : 4;
      t = setInterval(() => { if ($('busy').matches(':hover')) return; if (--left <= 0) { clearInterval(t); window.close(); } }, 1000);
    } else if (pending) {
      chrome.runtime.sendMessage({ type: 'soopcap:open-pending' }).catch(() => {});
    }
  }

  // ---------------------------------------------------------------- go
  try {
    await load();
    if (job.mode === 'clip') { crop = job.crop && job.crop.w > 0 && job.crop.h > 0 ? job.crop : null; await save(); return; }
    preview = await SCVid.build(media, { from: 0, to: media.duration + 1, maxH: 0, fps: 0, split: false });
    v.src = URL.createObjectURL(preview.parts[0]);
    await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('미리보기를 재생할 수 없어요')); });
    v.currentTime = sel[0];
    $('busy').style.display = 'none';
    crop = savedArea();
    bindTimeline(); bindArea(); layout(); tick();
    requestAnimationFrame(() => { placeArea(); flashHint(6000); });
    v.play().catch(() => {});
    window.focus();
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    fail(err);
  }
})();
