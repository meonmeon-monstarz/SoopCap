(async () => {
  const $ = id => document.getElementById(id);
  let s = await SC.getSettings();
  const flash = () => { $('saved').classList.add('show'); clearTimeout(flash.t); flash.t = setTimeout(() => $('saved').classList.remove('show'), 900); };
  const set = async patch => { s = await SC.setSettings(patch); render(); flash(); };
  const seg = (id, key, conv = v => v) => document.querySelectorAll(`#${id} button`).forEach(b => b.onclick = () => set({ [key]: conv(b.dataset.v) }));

  const TOKENS = [
    ['{streamer}', '스트리머 ID'], ['{nick}', '스트리머 닉네임'], ['{title}', '페이지 제목'], ['{type}', 'live/vod'], ['{mode}', 'normal/arcacon'],
    ['{YYYY}', '연'], ['{MM}', '월'], ['{DD}', '일'], ['{hh}', '시'], ['{mm}', '분'], ['{ss}', '초'], ['{ms}', '밀리초'],
    ['{date}', 'YYYYMMDD'], ['{time}', 'hhmmss'], ['{width}', '가로'], ['{height}', '세로'], ['{dur}', '길이(초)'],
  ];
  TOKENS.forEach(([t, d]) => {
    const c = document.createElement('button'); c.className = 'chip'; c.textContent = t; c.title = d;
    c.onclick = () => { const i = $('tpl'); const p = i.selectionStart ?? i.value.length; i.value = i.value.slice(0, p) + t + i.value.slice(i.selectionEnd ?? p); i.focus(); i.selectionStart = i.selectionEnd = p + t.length; i.dispatchEvent(new Event('input')); };
    $('chips').appendChild(c);
  });

  async function folderStatus() {
    const h = await SCdb.idbGet('dirHandle').catch(() => null);
    $('fname').textContent = h ? '📁 ' + h.name : '선택된 폴더 없음';
    if (!h) { $('fstat').textContent = ''; $('regrant').style.display = 'none'; return; }
    const p = await h.queryPermission({ mode: 'readwrite' });
    $('fstat').textContent = p === 'granted' ? '· 쓰기 허용됨' : '· 권한 필요';
    $('fstat').className = 'status ' + (p === 'granted' ? 'ok' : 'bad');
    $('regrant').style.display = p === 'granted' ? 'none' : '';
  }

  function render() {
    $('hkbtn').textContent = SC.hotkeyLabel(s.hotkey);
    document.querySelectorAll('#fmt button').forEach(b => b.classList.toggle('on', b.dataset.v === s.format));
    document.querySelectorAll('#maxres button').forEach(b => b.classList.toggle('on', b.dataset.v === s.maxRes));
    document.querySelectorAll('#arcsize button').forEach(b => b.classList.toggle('on', +b.dataset.v === s.arcaconSize));
    $('fps').value = String(s.fps);
    $('q').value = Math.round(s.quality * 100); $('qv').textContent = Math.round(s.quality * 100);
    $('maxsec').value = s.maxSeconds;
    $('pre').checked = s.preroll; $('presec').value = s.prerollSeconds; $('presec').disabled = !s.preroll;
    $('arc').checked = s.arcacon; $('toast').checked = s.toast; $('clip').checked = s.clipboard;
    document.querySelectorAll('input[name=sm]').forEach(r => r.checked = r.value === s.saveMode);
    $('r-dl').classList.toggle('on', s.saveMode === 'downloads'); $('r-fd').classList.toggle('on', s.saveMode === 'folder');
    if (document.activeElement !== $('sub')) $('sub').value = s.subfolder;
    if (document.activeElement !== $('tpl')) $('tpl').value = s.template;
    preview();
  }
  function preview() {
    const name = SC.renderTemplate($('tpl').value, { streamer: 'soopstreamer', nick: '숲스트리머', title: '방송 제목', type: 'live', width: 1280, height: 720, dur: '4.2', mode: s.arcacon ? 'arcacon' : 'normal' });
    $('pv').textContent = (s.saveMode === 'downloads' ? '다운로드/' + (s.subfolder ? SC.sanitize(s.subfolder) + '/' : '') : ($('fname').textContent.replace('📁 ', '') + '/')) + name + '.' + (s.arcacon ? 'webp' : s.format);
  }

  // hotkey recorder
  let recording = false;
  $('hkbtn').onclick = () => { recording = true; $('hkbtn').classList.add('rec'); $('hkbtn').textContent = '키를 누르세요…'; };
  window.addEventListener('keydown', e => {
    if (!recording) return;
    e.preventDefault();
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
    recording = false; $('hkbtn').classList.remove('rec');
    if (e.key === 'Escape') { render(); return; }
    set({ hotkey: { code: e.code, key: e.key, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey } });
  }, true);
  $('hkreset').onclick = () => set({ hotkey: SC.DEFAULTS.hotkey });

  seg('fmt', 'format'); seg('maxres', 'maxRes'); seg('arcsize', 'arcaconSize', Number);
  $('fps').onchange = e => set({ fps: +e.target.value });
  $('q').oninput = e => { $('qv').textContent = e.target.value; };
  $('q').onchange = e => set({ quality: +e.target.value / 100 });
  $('maxsec').onchange = e => set({ maxSeconds: Math.max(3, Math.min(600, +e.target.value || 60)) });
  $('pre').onchange = e => set({ preroll: e.target.checked });
  $('presec').onchange = e => set({ prerollSeconds: Math.max(1, Math.min(15, +e.target.value || 5)) });
  $('arc').onchange = e => set({ arcacon: e.target.checked });
  $('toast').onchange = e => set({ toast: e.target.checked });
  $('clip').onchange = e => set({ clipboard: e.target.checked });
  document.querySelectorAll('input[name=sm]').forEach(r => r.onchange = () => set({ saveMode: r.value }));
  $('sub').onchange = e => set({ subfolder: SC.sanitize(e.target.value) });
  $('tpl').oninput = preview;
  $('tpl').onchange = e => set({ template: e.target.value.trim() || SC.DEFAULTS.template });

  $('pick').onclick = async (e) => {
    e.preventDefault();
    try {
      const h = await showDirectoryPicker({ id: 'soopcap', mode: 'readwrite', startIn: 'downloads' });
      await SCdb.idbSet('dirHandle', h);
      await set({ saveMode: 'folder' });
      await folderStatus(); preview();
    } catch (err) { if (err.name !== 'AbortError') alert(err.message); }
  };
  $('regrant').onclick = async (e) => {
    e.preventDefault();
    const h = await SCdb.idbGet('dirHandle');
    if (h) await h.requestPermission({ mode: 'readwrite' });
    folderStatus();
  };
  await folderStatus();
  render();
})();
