(async () => {
  const $ = id => document.getElementById(id);
  let s = await SC.getSettings();
  const render = () => {
    $('hk').textContent = SC.hotkeyLabel(s.hotkey);
    $('vhk').textContent = SC.hotkeyLabel(s.videoHotkey);
    $('vdesc').textContent = s.clipHotkey ? `Clip 창 열기: ${SC.hotkeyLabel(s.clipHotkey)}` : '생방송 · VOD · Clip 창에서';
    $('arc').checked = s.arcacon;
    $('clip').checked = s.clipboard;
    $('arcdesc').textContent = `1:1 고정 · ${s.arcaconSize}×${s.arcaconSize} WebP`;
    $('fmtrow').style.opacity = s.arcacon ? .4 : 1;
    document.querySelectorAll('.seg button').forEach(b => b.classList.toggle('on', b.dataset.v === (s.arcacon ? 'webp' : s.format)));
  };
  render();
  $('clip').onchange = async e => { s = await SC.setSettings({ clipboard: e.target.checked }); render(); };
  $('arc').onchange = async e => { s = await SC.setSettings({ arcacon: e.target.checked }); render(); };
  document.querySelectorAll('.seg button').forEach(b => b.onclick = async () => { if (s.arcacon) return; s = await SC.setSettings({ format: b.dataset.v }); render(); });
  $('opt').onclick = () => chrome.runtime.openOptionsPage();
  $('pend').onclick = () => { chrome.tabs.create({ url: chrome.runtime.getURL('pending.html') }); window.close(); };
  chrome.action.getBadgeText({}).then(t => { if (t) $('pend').textContent = `임시 보관함 (${t})`; });
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const ok = tab && /^https?:\/\/([^/]+\.)?(sooplive\.co\.kr|sooplive\.com|afreecatv\.com)\//.test(tab.url || '');
  if (!ok) { $('go').disabled = true; $('go').style.opacity = .4; $('warn').style.display = 'block'; }
  $('go').onclick = async () => { await chrome.tabs.sendMessage(tab.id, { type: 'soopcap:toggle' }).catch(() => {}); window.close(); };
  $('last').onclick = async () => { if (ok) await chrome.tabs.sendMessage(tab.id, { type: 'soopcap:edit-last' }).catch(() => {}); window.close(); };
})();
