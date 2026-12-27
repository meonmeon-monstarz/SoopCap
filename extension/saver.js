// Shared by the service worker and the 임시 보관함 page: writing a capture to the chosen folder.
(function (root) {
  async function uniqueName(dir, name) {
    const dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
    for (let i = 0; i < 1000; i++) {
      const n = i ? `${stem} (${i})${ext}` : name;
      try { await dir.getFileHandle(n); } catch (_) { return n; }
    }
    return `${stem}-${Date.now()}${ext}`;
  }
  /** returns { ok, name, where } or { ok:false, reason:'nofolder'|'permission'|'error', error } */
  async function writeToFolder(filename, blob, kind) {
    const h = await SCdb.idbGet(kind === 'video' ? 'videoDirHandle' : 'dirHandle').catch(() => null);
    if (!h) return { ok: false, reason: 'nofolder', error: '저장 폴더가 선택되지 않았어요' };
    if ((await h.queryPermission({ mode: 'readwrite' })) !== 'granted') return { ok: false, reason: 'permission', error: '폴더 쓰기 권한이 없어요' };
    try {
      const segs = filename.split('/');
      let dir = h;
      for (const sub of segs.slice(0, -1)) dir = await dir.getDirectoryHandle(sub, { create: true });
      const name = await uniqueName(dir, segs[segs.length - 1]);
      const fh = await dir.getFileHandle(name, { create: true });
      const w = await fh.createWritable();
      await w.write(blob); await w.close();
      return { ok: true, name, where: [h.name, ...segs.slice(0, -1)].join('/'), path: [...segs.slice(0, -1), name] };
    } catch (err) {
      return { ok: false, reason: 'error', error: String(err && err.message || err) };
    }
  }
  function downloadsRel(settings, filename, kind) {
    const raw = kind === 'video' ? settings.videoSubfolder : settings.subfolder;
    const sub = String(raw || '').split('/').map(x => SC.sanitize(x).replace(/^\.+/, '')).filter(Boolean).join('/');
    return { rel: (sub ? sub + '/' : '') + filename, where: '다운로드' + (sub ? '/' + sub : '') };
  }
  /** chrome.downloads + wait until finished. */
  function downloadUrl(url, rel) {
    return new Promise(async (res) => {
      let id;
      const on = d => {
        if (d.id !== id || !d.state) return;
        if (d.state.current === 'complete' || d.state.current === 'interrupted') {
          chrome.downloads.onChanged.removeListener(on);
          chrome.downloads.search({ id }).then(([it]) => res(d.state.current === 'complete'
            ? { ok: true, name: (it && it.filename || rel).split(/[\\/]/).pop(), dl: id }
            : { ok: false, reason: 'error', error: '다운로드 실패: ' + (it && it.error || 'interrupted') }));
        }
      };
      chrome.downloads.onChanged.addListener(on);
      try { id = await chrome.downloads.download({ url, filename: rel, conflictAction: 'uniquify', saveAs: false }); }
      catch (err) { chrome.downloads.onChanged.removeListener(on); res({ ok: false, reason: 'error', error: String(err && err.message || err) }); }
    });
  }
  root.SCSave = { writeToFolder, downloadsRel, downloadUrl };
})(typeof self !== 'undefined' ? self : this);
