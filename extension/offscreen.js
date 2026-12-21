// Service workers can't create blob: URLs, so this hidden page turns a stored capture into one for chrome.downloads.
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
  if (msg.type === 'revoke') {
    const u = urls.get(msg.id);
    if (u) { URL.revokeObjectURL(u); urls.delete(msg.id); }
    reply({ ok: true });
  }
});
