// Runs inside SOOP's Clip editor page itself (MAIN world), before SOOP's own scripts.
// SOOP's timeline won't let the blue range go below its minimum (20s 유저클립 / 10s 캐치): it reads that limit from
// `limitMinDuration` each time a drag starts. This makes that read 1 second, so SoopCap 저장 can save short videos.
// SOOP's own 클립생성 button keeps SOOP's minimum (20s / 10s): content.js disables it for shorter ranges.
(() => {
  const MIN = 1;
  try {
    Object.defineProperty(Object.prototype, 'limitMinDuration', {
      configurable: true,
      get() { return MIN; },
      set(_) { /* SOOP assigns its own minimum here; keep ours */ },
    });
  } catch (_) { /* leave SOOP's limit as it is */ }
})();
