(async () => {
  const $ = id => document.getElementById(id);
  let s = await SC.getSettings();
  const flash = () => { $('saved').classList.add('show'); clearTimeout(flash.t); flash.t = setTimeout(() => $('saved').classList.remove('show'), 900); };
  let recording = false;
  const set = async patch => { s = await SC.setSettings(patch); render(); flash(); };
  const seg = (id, key, conv = v => v) => document.querySelectorAll(`#${id} button`).forEach(b => b.onclick = () => set({ [key]: conv(b.dataset.v) }));

  const TOKENS = [
    ['{streamer}', '스트리머 ID'], ['{nick}', '스트리머 닉네임'], ['{title}', '페이지 제목'], ['{type}', 'live/vod/clip'], ['{mode}', 'normal/arcacon/video'],
    ['{YYYY}', '연'], ['{MM}', '월'], ['{DD}', '일'], ['{hh}', '시'], ['{mm}', '분'], ['{ss}', '초'], ['{ms}', '밀리초'],
    ['{date}', 'YYYYMMDD'], ['{time}', 'hhmmss'], ['{width}', '가로'], ['{height}', '세로'], ['{dur}', '길이(초)'],
  ];
  document.querySelectorAll('.chips[data-for]').forEach(box => TOKENS.forEach(([t, d]) => {
    const c = document.createElement('button'); c.className = 'chip'; c.textContent = t; c.title = d;
    c.onclick = () => { const i = $(box.dataset.for); const p = i.selectionStart ?? i.value.length; i.value = i.value.slice(0, p) + t + i.value.slice(i.selectionEnd ?? p); i.focus(); i.selectionStart = i.selectionEnd = p + t.length; i.dispatchEvent(new Event('input')); };
    box.appendChild(c);
  }));

  // 움짤 캡처 | 영상 캡처 tabs
  const showTab = t => {
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    document.querySelectorAll('.group').forEach(g => g.classList.toggle('on', g.id === 'g-' + t));
    history.replaceState(null, '', '#' + t);
  };
  document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => showTab(b.dataset.tab));
  showTab(location.hash === '#video' ? 'video' : 'gif');

  async function videoFolderStatus() {
    const h = await SCdb.idbGet('videoDirHandle').catch(() => null);
    $('vfname').textContent = h ? '📁 ' + h.name : '선택된 폴더 없음';
    if (!h) { $('vfstat').textContent = ''; $('vregrant').style.display = 'none'; return; }
    const p = await h.queryPermission({ mode: 'readwrite' });
    $('vfstat').textContent = p === 'granted' ? '· 쓰기 허용됨' : '· 권한 필요';
    $('vfstat').className = 'status ' + (p === 'granted' ? 'ok' : 'bad');
    $('vregrant').style.display = p === 'granted' ? 'none' : '';
  }
  async function folderStatus() {
    videoFolderStatus();
    const h = await SCdb.idbGet('dirHandle').catch(() => null);
    $('fname').textContent = h ? '📁 ' + h.name : '선택된 폴더 없음';
    if (!h) { $('fstat').textContent = ''; $('regrant').style.display = 'none'; return; }
    const p = await h.queryPermission({ mode: 'readwrite' });
    $('fstat').textContent = p === 'granted' ? '· 쓰기 허용됨' : '· 권한 필요';
    $('fstat').className = 'status ' + (p === 'granted' ? 'ok' : 'bad');
    $('regrant').style.display = p === 'granted' ? 'none' : '';
  }

  function render() {
    if (recording !== 'hotkey') $('hkbtn').textContent = SC.hotkeyLabel(s.hotkey);
    if (recording !== 'videoHotkey') $('vhkbtn').textContent = SC.hotkeyLabel(s.videoHotkey);
    if (recording !== 'arcHotkey') $('ahkbtn').textContent = s.arcHotkey ? SC.hotkeyLabel(s.arcHotkey) : '단축키 없음';
    if (recording !== 'clipHotkey') $('chkbtn').textContent = s.clipHotkey ? SC.hotkeyLabel(s.clipHotkey) : '사용 안 함';
    document.querySelectorAll('#vsec button').forEach(b => b.classList.toggle('on', +b.dataset.v === s.videoSeconds));
    document.querySelectorAll('#vq button').forEach(b => b.classList.toggle('on', b.dataset.v === s.videoQuality));
    $('vsplit').checked = s.videoSplit; $('vtab').checked = s.clipAutoTab; $('vface').checked = s.videoFaceFollow; $('face').checked = s.faceFollow;
    document.querySelectorAll('input[name=vsm]').forEach(r => r.checked = r.value === s.videoSaveMode);
    $('vr-dl').classList.toggle('on', s.videoSaveMode === 'downloads'); $('vr-fd').classList.toggle('on', s.videoSaveMode === 'folder');
    if (document.activeElement !== $('vsub')) $('vsub').value = s.videoSubfolder;
    document.querySelectorAll('#fmt button').forEach(b => b.classList.toggle('on', b.dataset.v === SC.outFormat(s)));
    $('fmtarc').style.display = s.arcacon ? '' : 'none';
    $('fmtnote').textContent = s.arcacon ? `아카콘 모드에서 쓸 형식이에요. 아카콘 모드를 끄면 ${s.format.toUpperCase()}로 돌아가요.` : '';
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
    if (document.activeElement !== $('vtpl')) $('vtpl').value = s.videoTemplate;
    preview();
  }
  function preview() {
    const name = SC.renderTemplate($('tpl').value, { streamer: 'soopstreamer', nick: '숲스트리머', title: '방송 제목', type: 'live', width: 1280, height: 720, dur: '4.2', mode: s.arcacon ? 'arcacon' : 'normal' });
    $('pv').textContent = (s.saveMode === 'downloads' ? '다운로드/' + (s.subfolder ? SC.sanitize(s.subfolder) + '/' : '') : ($('fname').textContent.replace('📁 ', '') + '/')) + name + '.' + SC.outFormat(s);
    const vname = SC.renderTemplate($('vtpl').value, { streamer: 'soopstreamer', nick: '숲스트리머', title: '방송 제목', type: 'live', width: 1920, height: 1080, dur: '58.0', mode: 'video' });
    $('vpv').textContent = (s.videoSaveMode === 'downloads' ? '다운로드/' + (s.videoSubfolder ? s.videoSubfolder + '/' : '') : ($('vfname').textContent.replace('📁 ', '') + '/')) + vname + '.mp4';
  }

  // hotkey recorders (image capture + video capture)
  const BTN = { hotkey: 'hkbtn', arcHotkey: 'ahkbtn', videoHotkey: 'vhkbtn', clipHotkey: 'chkbtn' };
  const NAMES = { hotkey: '움짤 캡처', arcHotkey: '아카콘 모드', videoHotkey: '영상 캡처', clipHotkey: 'Clip 창 열기' };
  const sameKey = (a, b) => a && b && a.code === b.code && !!a.ctrl === !!b.ctrl && !!a.alt === !!b.alt && !!a.shift === !!b.shift && !!a.meta === !!b.meta;
  Object.entries(BTN).forEach(([key, id]) => {
    $(id).onclick = () => { recording = key; $(id).classList.add('rec'); $(id).textContent = '키를 누르세요…'; };
  });
  window.addEventListener('keydown', e => {
    if (!recording) return;
    e.preventDefault();
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
    const key = recording; recording = false; $(BTN[key]).classList.remove('rec');
    if (e.key === 'Escape') { render(); return; }
    const hk = { code: e.code, key: e.key, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey };
    const clash = Object.keys(BTN).find(k => k !== key && sameKey(hk, s[k]));
    if (clash) { alert(`${NAMES[clash]} 단축키와 같은 키예요. 다른 키를 골라 주세요.`); render(); return; }
    set({ [key]: hk });
  }, true);
  $('hkreset').onclick = () => set({ hotkey: SC.DEFAULTS.hotkey });
  $('vhkreset').onclick = () => set({ videoHotkey: SC.DEFAULTS.videoHotkey });
  $('chkreset').onclick = () => set({ clipHotkey: SC.DEFAULTS.clipHotkey });
  $('chkoff').onclick = () => set({ clipHotkey: null });
  $('ahkoff').onclick = () => set({ arcHotkey: null });
  seg('vsec', 'videoSeconds', Number); seg('vq', 'videoQuality');
  $('vsplit').onchange = e => set({ videoSplit: e.target.checked });
  $('vface').onchange = e => set({ videoFaceFollow: e.target.checked });
  $('face').onchange = e => set({ faceFollow: e.target.checked });
  $('vtab').onchange = e => set({ clipAutoTab: e.target.checked });
  document.querySelectorAll('input[name=vsm]').forEach(r => r.onchange = () => set({ videoSaveMode: r.value }));
  $('vsub').onchange = e => set({ videoSubfolder: e.target.value.split('/').map(x => SC.sanitize(x)).filter(Boolean).join('/') });
  $('vpick').onclick = async (e) => {
    e.preventDefault();
    try {
      const h = await showDirectoryPicker({ id: 'soopcap-video', mode: 'readwrite', startIn: 'videos' });
      await SCdb.idbSet('videoDirHandle', h);
      await set({ videoSaveMode: 'folder' });
      await videoFolderStatus();
    } catch (err) { if (err.name !== 'AbortError') alert(err.message); }
  };
  $('vregrant').onclick = async (e) => {
    e.preventDefault();
    const h = await SCdb.idbGet('videoDirHandle');
    if (h) await h.requestPermission({ mode: 'readwrite' });
    videoFolderStatus();
  };

  document.querySelectorAll('#fmt button').forEach(b => b.onclick = () => set({ [s.arcacon ? 'arcFormat' : 'format']: b.dataset.v }));
  seg('maxres', 'maxRes'); seg('arcsize', 'arcaconSize', Number);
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
  $('vtpl').oninput = preview;
  $('vtpl').onchange = e => set({ videoTemplate: e.target.value.trim() || SC.DEFAULTS.videoTemplate });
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
