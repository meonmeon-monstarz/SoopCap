importScripts('common.js', 'idb.js');

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === 'install') chrome.runtime.openOptionsPage();
  reinjectOpenTabs();
});

// Chrome doesn't re-run content scripts in tabs that were already open when the extension is installed,
// updated or reloaded; the old copies lose chrome.runtime. Inject fresh copies so the hotkey keeps working.
async function reinjectOpenTabs() {
  const cs = chrome.runtime.getManifest().content_scripts[0];
  const tabs = await chrome.tabs.query({ url: cs.matches });
  for (const tab of tabs) {
    chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: cs.js }).catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg && msg.type === 'soopcap:save') {
    save(msg).then(reply, err => reply({ ok: false, error: String(err && err.message || err) }));
    return true;
  }
});

async function uniqueName(dir, name) {
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 0; i < 1000; i++) {
    const n = i ? `${stem} (${i})${ext}` : name;
    try { await dir.getFileHandle(n); } catch (_) { return n; }
  }
  return `${stem}-${Date.now()}${ext}`;
}

async function save({ filename, dataUrl }) {
  const s = await SC.getSettings();
  let fallback = false;
  if (s.saveMode === 'folder') {
    try {
      const root = await SCdb.idbGet('dirHandle');
      if (root && (await root.queryPermission({ mode: 'readwrite' })) === 'granted') {
        const segs = filename.split('/');
        let dir = root;
        for (const sub of segs.slice(0, -1)) dir = await dir.getDirectoryHandle(sub, { create: true });
        const name = await uniqueName(dir, segs[segs.length - 1]);
        const blob = await (await fetch(dataUrl)).blob();
        const fh = await dir.getFileHandle(name, { create: true });
        const w = await fh.createWritable();
        await w.write(blob); await w.close();
        return { ok: true, name, where: [root.name, ...segs.slice(0, -1)].join('/') };
      }
      fallback = true;
    } catch (err) {
      console.warn('[SoopCap] folder save failed, falling back', err);
      fallback = true;
    }
  }
  const sub = SC.sanitize(s.subfolder || '').replace(/^\.+/, '');
  const rel = (sub ? sub + '/' : '') + filename;
  const id = await chrome.downloads.download({ url: dataUrl, filename: rel, conflictAction: 'uniquify', saveAs: false });
  const final = await waitForName(id);
  const name = final ? final.split(/[\\/]/).pop() : filename.split('/').pop();
  return { ok: true, name, where: '다운로드' + (sub ? '/' + sub : ''), fallback };
}

function waitForName(id) {
  return new Promise(res => {
    const done = (v) => { chrome.downloads.onChanged.removeListener(on); clearTimeout(t); res(v); };
    const on = d => { if (d.id === id && d.filename && d.filename.current) done(d.filename.current); };
    chrome.downloads.onChanged.addListener(on);
    const t = setTimeout(async () => { const [it] = await chrome.downloads.search({ id }); done(it && it.filename); }, 1500);
  });
}
