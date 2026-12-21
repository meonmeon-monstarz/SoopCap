importScripts('common.js', 'idb.js', 'saver.js');

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === 'install') chrome.runtime.openOptionsPage();
  reinjectOpenTabs();
  updateBadge();
});
chrome.runtime.onStartup.addListener(updateBadge);

// Chrome doesn't re-run content scripts in tabs that were already open when the extension is installed,
// updated or reloaded; the old copies lose chrome.runtime. Inject fresh copies so the hotkey keeps working.
async function reinjectOpenTabs() {
  const cs = chrome.runtime.getManifest().content_scripts[0];
  const tabs = await chrome.tabs.query({ url: cs.matches });
  for (const tab of tabs) {
    chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: cs.js }).catch(() => {});
  }
}

async function updateBadge() {
  const n = await SCdb.pendingCount().catch(() => 0);
  chrome.action.setBadgeBackgroundColor({ color: '#ef565f' });
  chrome.action.setBadgeText({ text: n ? String(n) : '' });
  chrome.action.setTitle({ title: n ? `SoopCap · 임시 보관함 ${n}개` : 'SoopCap' });
}

// ------------------------------------------------------------------ messages
const uploads = new Map(); // id -> { parts, mime, filename, info }

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.target === 'offscreen') return;
  const h = handlers[msg.type];
  if (!h) return;
  Promise.resolve().then(() => h(msg, sender)).then(reply, err => reply({ ok: false, reason: 'error', error: String(err && err.message || err) }));
  return true;
});

const handlers = {
  // Captures arrive in base64 chunks: runtime messages are JSON and capped at 64MB, so big WebP files used to fail.
  'soopcap:save-begin': (m) => {
    const id = crypto.randomUUID();
    uploads.set(id, { parts: new Array(m.total), mime: m.mime, filename: m.filename, info: m.info || {} });
    return { ok: true, id };
  },
  'soopcap:save-chunk': (m) => {
    const u = uploads.get(m.id);
    if (!u) throw new Error('upload not found');
    const bin = atob(m.b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    u.parts[m.i] = arr;
    return { ok: true };
  },
  'soopcap:save-end': async (m) => {
    const u = uploads.get(m.id);
    uploads.delete(m.id);
    if (!u || u.parts.some(p => !p)) throw new Error('전송이 중간에 끊겼어요');
    const blob = new Blob(u.parts, { type: u.mime });
    // Keep it in the 임시 보관함 first; removed only after it is safely written.
    const item = { id: m.id, filename: u.filename, mime: u.mime, size: blob.size, created: Date.now(), blob, ...u.info };
    await SCdb.pendingPut(item);
    const res = await trySave(item);
    if (res.ok) await SCdb.pendingDel(item.id);
    else res.pending = true;
    updateBadge();
    return res;
  },
  'soopcap:meta': (m, sender) => resolveMeta(sender.tab && sender.tab.url, m.hint || {}),
  'soopcap:open-pending': () => { chrome.tabs.create({ url: chrome.runtime.getURL('pending.html') }); return { ok: true }; },
  'soopcap:badge': () => updateBadge().then(() => ({ ok: true })),
};

// ------------------------------------------------------------------ saving
async function trySave(item, forceDownloads) {
  const s = await SC.getSettings();
  if (s.saveMode === 'folder' && !forceDownloads) {
    const r = await SCSave.writeToFolder(item.filename, item.blob);
    return r;
  }
  const { rel, where } = SCSave.downloadsRel(s, item.filename);
  await ensureOffscreen();
  const u = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'url', id: item.id });
  if (!u || !u.ok) return { ok: false, reason: 'error', error: '임시 URL 생성 실패' };
  const r = await SCSave.downloadUrl(u.url, rel);
  chrome.runtime.sendMessage({ target: 'offscreen', type: 'revoke', id: item.id }).catch(() => {});
  return r.ok ? { ...r, where } : r;
}

let offscreenReady = null;
async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return;
  if (!offscreenReady) {
    offscreenReady = chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['BLOBS'], justification: 'Create blob URLs for downloading captures' })
      .catch(err => { if (!/single offscreen/i.test(String(err))) throw err; })
      .finally(() => { offscreenReady = null; });
  }
  await offscreenReady;
}

// ------------------------------------------------------------------ streamer lookup
// Live: URL is play.<domain>/<id>/<broadNo>. VOD/clip: the view API tells the original streamer (copyright_*)
// apart from the uploader (bj_id / writer) - clips are uploaded by the person who made them.
const nickCache = new Map();
async function resolveMeta(tabUrl, hint) {
  const out = { streamer: '', nick: '', type: hint.type || 'live', title: hint.title || '' };
  let u;
  try { u = new URL(tabUrl); } catch (_) { return out; }
  const root = u.hostname.split('.').slice(1).join('.'); // sooplive.co.kr | sooplive.com
  const p = u.pathname.split('/').filter(Boolean);
  try {
    if (/^play\./.test(u.hostname) && p[0]) {
      out.streamer = p[0];
    } else if (/^vod\./.test(u.hostname) && p[0] === 'player' && /^\d+$/.test(p[1] || '')) {
      if (out.type === 'live') out.type = 'vod';
      const r = await fetch(`https://api.m.${root}/station/video/a/view`, {
        method: 'POST', credentials: 'include',
        body: new URLSearchParams({ nTitleNo: p[1], nApiLevel: '11', nPlaylistIdx: '0' }),
      }).then(r => r.json());
      const d = (r && r.data) || {};
      const cr = d.copyright || {};
      out.streamer = d.copyright_id || cr.user_id || d.original_user_id || d.bj_id || '';
      out.nick = d.copyright_nickname || cr.user_nick || d.original_user_nick || '';
      if (d.bj_id && out.streamer && d.bj_id !== out.streamer) out.type = 'clip';
      if (d.full_title || d.title) out.title = d.full_title || d.title;
    } else if (/^(ch|bj)\./.test(u.hostname) && p[0]) {
      out.streamer = p[0];
    }
    // Clip editor opens in its own tab: stbbs.<domain>/vodclip/index.php/?bj_id=<id>&broad_no=...
    const q = u.searchParams;
    const qid = q.get('bj_id') || q.get('szBjId') || q.get('bjid') || q.get('bid');
    if (!out.streamer && qid) out.streamer = qid;
    if (/vodclip|clip/i.test(u.pathname)) out.type = 'clip';
    if (out.streamer && !out.nick) out.nick = await nickOf(out.streamer, root);
  } catch (err) {
    console.warn('[SoopCap] meta lookup failed', err);
  }
  return out;
}
async function nickOf(id, root) {
  if (nickCache.has(id)) return nickCache.get(id);
  try {
    const r = await fetch(`https://chapi.${root}/api/${encodeURIComponent(id)}/station`).then(r => r.json());
    const n = (r && r.station && (r.station.user_nick || r.station.station_name)) || '';
    nickCache.set(id, n);
    return n;
  } catch (_) { return ''; }
}
