// Service workers can't create blob: URLs, so this hidden page turns a stored capture into one for chrome.downloads.
// It also runs face detection for 얼굴 따라가기 (test) while a SOOP tab records a 움짤: SOOP pages can't run it themselves.
const urls = new Map();
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.target !== 'offscreen') return;
  if (msg.type === 'url') {
    SCdb.pendingGet(msg.id).then(item => {
      if (!item) return reply({ ok: false, error: 'not found' });
      const u = URL.createObjectURL(item.blob);
      urls.set(msg.id, u);
      reply({ ok: true, url: u });
    }, err => reply({ ok: false, error: String(err) }));
    return true;
  }
  if (msg.type === 'face') {
    (async () => {
      const det = await SCFace.load();
      const bmp = await createImageBitmap(await (await fetch(msg.img)).blob());
      const faces = SCFace.detectImage(det, bmp);
      bmp.close();
      return { ok: true, faces };
    })().then(reply, err => reply({ ok: false, error: String(err && err.message || err) }));
    return true;
  }
  if (msg.type === 'revoke') {
    const u = urls.get(msg.id);
    if (u) { URL.revokeObjectURL(u); urls.delete(msg.id); }
    reply({ ok: true });
  }
});
