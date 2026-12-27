(async () => {
  const $ = id => document.getElementById(id);
  const segOn = (id, v) => document.querySelectorAll(`#${id} button`).forEach(b => b.classList.toggle('on', b.dataset.v === v));
  let s = await SC.getSettings();
  const set = async patch => { s = await SC.setSettings(patch); render(); };

  const render = () => {
    // 움짤 캡처
    $('hk').textContent = SC.hotkeyLabel(s.hotkey);
    $('arc').checked = s.arcacon;
    $('ahk').textContent = s.arcHotkey ? SC.hotkeyLabel(s.arcHotkey) : '단축키 없음';
    $('ahk').classList.toggle('none', !s.arcHotkey);
    $('clip').checked = s.clipboard;
    $('face').checked = s.faceFollow; $('vface').checked = s.videoFaceFollow;
    $('arcdesc').textContent = `1:1 고정 · ${s.arcaconSize}×${s.arcaconSize}`;
    $('fmtdesc').textContent = s.arcacon ? '아카콘 모드용' : '';
    segOn('fmt', SC.outFormat(s));
    // 영상 캡처
    $('vhk').textContent = SC.hotkeyLabel(s.videoHotkey);
    $('chk').textContent = s.clipHotkey ? SC.hotkeyLabel(s.clipHotkey) : '사용 안 함';
    $('vgo').textContent = `직전 ${s.videoSeconds}초 가져오기`;
    $('vlen').textContent = `가져올 길이 ${s.videoSeconds}초`;
    segOn('vq', s.videoQuality);
    $('vsplit').checked = s.videoSplit;
  };
  render();

  $('arc').onchange = e => set({ arcacon: e.target.checked });
  $('clip').onchange = e => set({ clipboard: e.target.checked });
  document.querySelectorAll('#fmt button').forEach(b => b.onclick = () => set({ [s.arcacon ? 'arcFormat' : 'format']: b.dataset.v }));
  document.querySelectorAll('#vq button').forEach(b => b.onclick = () => set({ videoQuality: b.dataset.v }));
  $('vsplit').onchange = e => set({ videoSplit: e.target.checked });
  $('face').onchange = e => set({ faceFollow: e.target.checked });
  $('vface').onchange = e => set({ videoFaceFollow: e.target.checked });

  // seconds to fetch: click to cycle through the same choices as the settings page
  const SECS = [30, 60, 90, 120];
  $('vlen').onclick = () => set({ videoSeconds: SECS[(SECS.indexOf(s.videoSeconds) + 1) % SECS.length] || 60 });

  const openOptions = tab => { chrome.tabs.create({ url: chrome.runtime.getURL('options.html') + (tab ? '#' + tab : '') }); window.close(); };
  document.querySelectorAll('[data-opt]').forEach(a => a.onclick = () => openOptions(a.dataset.opt));
  $('opt').onclick = () => openOptions('');
  $('pend').onclick = () => { chrome.tabs.create({ url: chrome.runtime.getURL('pending.html') }); window.close(); };
  chrome.action.getBadgeText({}).then(t => { if (t) $('pend').textContent = `임시 보관함 (${t})`; });

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = (tab && tab.url) || '';
  const onSoop = /^https?:\/\/([^/]+\.)?(sooplive\.co\.kr|sooplive\.com|afreecatv\.com)\//.test(url);
  const onVideoPage = /^https?:\/\/(play|vod)\.(sooplive\.co\.kr|sooplive\.com|afreecatv\.com)\//.test(url);
  if (!onSoop) { $('warn').style.display = 'block'; $('last').classList.add('off'); }
  $('go').disabled = !onSoop;
  $('vgo').disabled = !onVideoPage;
  if (onSoop && !onVideoPage) $('vgo').title = 'SOOP 생방송이나 VOD 화면에서 쓸 수 있어요';

  const send = type => chrome.tabs.sendMessage(tab.id, { type }).catch(() => {});
  $('go').onclick = async () => { await send('soopcap:toggle'); window.close(); };
  $('vgo').onclick = async () => { await send('soopcap:video'); window.close(); };
  $('last').onclick = async () => { if (onSoop) await send('soopcap:edit-last'); window.close(); };
})();
