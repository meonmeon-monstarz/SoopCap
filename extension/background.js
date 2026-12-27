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
    res.del = delInfo(item, res);
    updateBadge();
    return res;
  },
  'soopcap:meta': (m, sender) => resolveMeta(sender.tab && sender.tab.url, m.hint || {}),
  'soopcap:open-pending': () => { chrome.tabs.create({ url: chrome.runtime.getURL('pending.html') }); return { ok: true }; },
  'soopcap:badge': () => updateBadge().then(() => ({ ok: true })),

  // 영상 캡처: the content script asks for the capture window; the window does the work.
  'soopcap:video-start': async (m, sender) => {
    const job = { ...m.job, tabUrl: sender.tab && sender.tab.url, tabId: sender.tab && sender.tab.id, at: Date.now() };
    const win = sender.tab ? await chrome.windows.get(sender.tab.windowId).catch(() => null) : null;
    const W = job.mode === 'clip' ? 460 : 1000, H = job.mode === 'clip' ? 300 : 820;
    const pos = win ? { left: Math.max(0, Math.round(win.left + (win.width - W) / 2)), top: Math.max(0, Math.round(win.top + (win.height - H) / 2)) } : {};
    await chrome.windows.create({ url: chrome.runtime.getURL('video.html') + '#' + encodeURIComponent(JSON.stringify(job)), type: 'popup', width: W, height: H, focused: true, ...pos });
    return { ok: true };
  },
  'soopcap:video-meta': (m) => resolveMeta(m.url, m.hint || {}),
  // 얼굴 따라가기 (움짤): a small picture of the area around the box -> faces, found in the offscreen page
  'soopcap:face-detect': async (m) => { await ensureOffscreen(); return chrome.runtime.sendMessage({ target: 'offscreen', type: 'face', img: m.img }); },
  'soopcap:clip-info': (m) => clipInfo(m),
  // the video window stored the file(s) in the 임시 보관함 store; save them like any capture
  'soopcap:save-stored': async (m) => {
    const item = await SCdb.pendingGet(m.id);
    if (!item) throw new Error('보관된 파일을 찾지 못했어요');
    const res = await trySave(item);
    if (res.ok) await SCdb.pendingDel(item.id);
    else res.pending = true;
    res.del = delInfo(item, res);
    updateBadge();
    return res;
  },
  // 폴더 열기: show a downloaded file in Explorer / Finder (a folder picked in settings can't be opened by extensions)
  'soopcap:show-saved': async (m) => { chrome.downloads.show(m.dl); return { ok: true }; },
  // 삭제 on the "Saved as …" message: remove the file that was just saved (Downloads, chosen folder or 임시 보관함)
  'soopcap:delete-saved': async (m) => {
    const d = m.del || {};
    if (d.dl != null) {
      try { await chrome.downloads.removeFile(d.dl); } catch (_) { /* already moved or deleted */ }
      chrome.downloads.erase({ id: d.dl }).catch(() => {});
      return { ok: true };
    }
    if (d.path) {
      const h = await SCdb.idbGet(d.folder === 'video' ? 'videoDirHandle' : 'dirHandle').catch(() => null);
      if (!h) throw new Error('저장 폴더를 찾지 못했어요');
      let dir = h;
      for (const sub of d.path.slice(0, -1)) dir = await dir.getDirectoryHandle(sub);
      await dir.removeEntry(d.path[d.path.length - 1]);
      return { ok: true };
    }
    if (d.pending) { await SCdb.pendingDel(d.pending); updateBadge(); return { ok: true }; }
    throw new Error('삭제할 파일 정보가 없어요');
  },
};
// what 'soopcap:delete-saved' needs to find a saved file again
function delInfo(item, res) {
  if (res.ok && res.dl != null) return { dl: res.dl };
  if (res.ok && res.path) return { folder: item.kind === 'video' ? 'video' : 'image', path: res.path };
  if (res.pending) return { pending: item.id };
  return null;
}

// ------------------------------------------------------------------ 영상 캡처: SOOP's 10-minute Clip replay
// The Clip editor gets its playlist from get_clip_video_info.php, which only answers requests whose Referer is the
// editor page. Extensions can't set Referer on fetch(), so a session rule sets it - only on this one API, and only
// for SoopCap's own background requests (tabId -1); SOOP's pages are untouched.
const CLIP_RULE_ID = 7101;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function liveBroadNo(bj, root) {
  const u = `https://api-live.${root}/api/v1/live/player-view?streamerId=${encodeURIComponent(bj)}&broadNo=&type=live&pwd=&playerType=html5&streamType=common&quality=HD&mode=landing&fromApi=0&isRevive=false`;
  const j = await fetch(u, { credentials: 'include' }).then(r => r.json()).catch(() => null);
  const d = j && j.data;
  if (!d || !d.isBroadcasting || !d.broadNo) throw new Error('지금 방송 중이 아니에요');
  return String(d.broadNo);
}
async function clipInfo({ bj, broadNo, root }) {
  root = root || 'sooplive.com';
  if (!bj) throw new Error('스트리머를 알 수 없어요');
  if (!broadNo) broadNo = await liveBroadNo(bj, root);
  const page = `https://stbbs.${root}/vodclip/index.php/?bj_id=${encodeURIComponent(bj)}&broad_no=${broadNo}&type=catch&system=html5&second=0&midroll=0`;
  const api = `https://stbbs.${root}/api/video/get_clip_video_info.php`;
  const ref = (id, url, value) => ({
    id, priority: 1,
    action: { type: 'modifyHeaders', requestHeaders: [{ header: 'Referer', operation: 'set', value }] },
    condition: { urlFilter: '|' + url, tabIds: [chrome.tabs.TAB_ID_NONE], resourceTypes: ['xmlhttprequest', 'other'] },
  });
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [CLIP_RULE_ID, CLIP_RULE_ID + 1],
    addRules: [ref(CLIP_RULE_ID, api, page), ref(CLIP_RULE_ID + 1, `https://stbbs.${root}/vodclip/`, `https://play.${root}/${bj}/${broadNo}`)],
  });
  // The editor page says up front when the streamer turned clips off (the API would still hand out a dead playlist).
  const html = await fetch(page, { credentials: 'include' }).then(r => r.text()).catch(() => '');
  const blocked = (html.match(/u_clip_message">([\s\S]*?)<\/p>/) || [])[1];
  if (blocked) throw new Error(blocked.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
  let last = '';
  for (let attempt = 0; attempt < 4; attempt++) {
    const body = new URLSearchParams({ broad_no: broadNo, bj_id: bj, nCheck: 'CHK', szMediaFile: '', idx: '-1', nTotalDuration: '0', file_order: '-1' });
    const j = await fetch(api, { method: 'POST', credentials: 'include', body }).then(r => r.json()).catch(e => ({ result: 0, msg: String(e && e.message || e) }));
    if (j && String(j.result) === '1' && j.url) return { ok: true, url: j.url, bj, broadNo, total: +j.nTotalDuration || 0 };
    last = (j && j.msg) || '응답 없음';
    if (/로그인/.test(last)) throw new Error('SOOP에 로그인해야 영상 캡처를 쓸 수 있어요');
    if (!/잠시 후/.test(last)) break;
    await sleep(1500 * (attempt + 1)); // SOOP rate-limits repeated calls
  }
  throw new Error('Clip 영상을 불러오지 못했어요: ' + last);
}

// ------------------------------------------------------------------ saving
async function trySave(item, forceDownloads) {
  const s = await SC.getSettings();
  const mode = item.kind === 'video' ? s.videoSaveMode : s.saveMode;
  if (mode === 'folder' && !forceDownloads) {
    const r = await SCSave.writeToFolder(item.filename, item.blob, item.kind);
    return r;
  }
  const { rel, where } = SCSave.downloadsRel(s, item.filename, item.kind);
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
    offscreenReady = chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['BLOBS'], justification: 'Create blob URLs for downloading captures, and run face detection for the face-follow option' })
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
