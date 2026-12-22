(async () => {
  const $ = id => document.getElementById(id);
  const urls = [];
  let settings = await SC.getSettings();

  const modeOf = kind => kind === 'video' ? settings.videoSaveMode : settings.saveMode;
  async function folderPermission(request, kind) {
    const h = await SCdb.idbGet(kind === 'video' ? 'videoDirHandle' : 'dirHandle').catch(() => null);
    if (!h) return { h: null, state: 'none' };
    let state = await h.queryPermission({ mode: 'readwrite' });
    if (state !== 'granted' && request) state = await h.requestPermission({ mode: 'readwrite' });
    return { h, state };
  }

  async function status() {
    const { h, state } = await folderPermission(false);
    if (settings.saveMode !== 'folder') $('status').innerHTML = `저장 위치: <b>다운로드${settings.subfolder ? '/' + SC.sanitize(settings.subfolder) : ''}</b>`;
    else if (!h) $('status').innerHTML = '<span class="bad">저장 폴더가 선택되지 않았어요</span> — 설정에서 폴더를 고르세요';
    else $('status').innerHTML = `저장 폴더: <b>📁 ${h.name}</b> · ` + (state === 'granted' ? '<span class="ok">쓰기 허용됨</span>' : '<span class="bad">권한 필요</span>');
    $('saveAll').textContent = settings.saveMode === 'folder' ? '권한 허용 후 모두 저장' : '모두 저장';
  }

  // Save one item to the configured destination (this page has a user gesture, so it can grant folder permission).
  async function save(item, toDownloads) {
    let r;
    if (modeOf(item.kind) === 'folder' && !toDownloads) r = await SCSave.writeToFolder(item.filename, item.blob, item.kind);
    else {
      const { rel, where } = SCSave.downloadsRel(settings, item.filename, item.kind);
      const u = URL.createObjectURL(item.blob);
      r = await SCSave.downloadUrl(u, rel);
      setTimeout(() => URL.revokeObjectURL(u), 10000);
      if (r.ok) r.where = where;
    }
    if (r.ok) await SCdb.pendingDel(item.id);
    return r;
  }

  async function render() {
    urls.splice(0).forEach(u => URL.revokeObjectURL(u));
    const items = await SCdb.pendingList();
    const list = $('list'); list.innerHTML = '';
    $('saveAll').disabled = $('dlAll').disabled = !items.length;
    if (!items.length) { list.innerHTML = '<div class="empty">보관 중인 캡처가 없어요</div>'; }
    for (const it of items) {
      const card = document.createElement('div'); card.className = 'card';
      const th = document.createElement('div'); th.className = 'thumb';
      const u = URL.createObjectURL(it.blob); urls.push(u);
      const media = it.mime === 'video/mp4' ? Object.assign(document.createElement('video'), { src: u, muted: true, loop: true, autoplay: true }) : Object.assign(document.createElement('img'), { src: u });
      th.appendChild(media);
      const meta = document.createElement('div'); meta.className = 'meta';
      const b = document.createElement('b'); b.textContent = it.filename;
      meta.append(b, `${it.width || '?'}×${it.height || '?'} · ${it.dur ? it.dur.toFixed(1) + 's · ' : ''}${(it.size / 1048576).toFixed(2)}MB · ${new Date(it.created).toLocaleString()}`);
      const acts = document.createElement('div'); acts.className = 'acts';
      const bs = Object.assign(document.createElement('button'), { className: 'btn-primary', textContent: '저장' });
      const bd = Object.assign(document.createElement('button'), { className: 'btn-ghost', textContent: '다운로드로' });
      const bx = Object.assign(document.createElement('button'), { className: 'btn-ghost', textContent: '삭제' });
      bs.onclick = async () => {
        if (modeOf(it.kind) === 'folder') { const p = await folderPermission(true, it.kind); if (p.state !== 'granted') { alert(p.h ? '폴더 쓰기 권한이 허용되지 않았어요.' : '설정에서 저장 폴더를 먼저 선택하세요.'); return; } }
        done(await save(it, false));
      };
      bd.onclick = async () => done(await save(it, true));
      bx.onclick = async () => { if (confirm('이 캡처를 삭제할까요? 되돌릴 수 없어요.')) { await SCdb.pendingDel(it.id); refresh(); } };
      acts.append(bs, bd, bx);
      card.append(th, meta, acts);
      list.appendChild(card);
    }
  }
  function done(r) { if (!r.ok) alert('저장 실패: ' + (r.error || r.reason)); refresh(); }
  async function refresh() { await status(); await render(); chrome.runtime.sendMessage({ type: 'soopcap:badge' }).catch(() => {}); }

  $('saveAll').onclick = async () => {
    const items = await SCdb.pendingList();
    for (const kind of new Set(items.map(i => i.kind === 'video' ? 'video' : 'image'))) {
      if (modeOf(kind) !== 'folder') continue;
      const p = await folderPermission(true, kind);
      if (p.state !== 'granted') { alert(p.h ? '폴더 쓰기 권한이 허용되지 않았어요.' : '설정에서 저장 폴더를 먼저 선택하세요.'); return refresh(); }
    }
    let fail = 0;
    for (const it of items) if (!(await save(it, false)).ok) fail++;
    if (fail) alert(`${fail}개를 저장하지 못했어요.`);
    refresh();
  };
  $('dlAll').onclick = async () => {
    const items = await SCdb.pendingList();
    for (const it of items) await save(it, true);
    refresh();
  };
  chrome.storage.onChanged.addListener(async ch => { if (ch.settings) { settings = await SC.getSettings(); status(); } });
  window.addEventListener('focus', refresh);
  refresh();
})();
