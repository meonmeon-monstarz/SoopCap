// 얼굴 따라가기 (test): face detection with Google's MediaPipe face detector, bundled in vendor/mediapipe
// (nothing is downloaded). Runs in extension pages only: the 영상 window and the offscreen page.
(function (root) {
  let ready = null;

  function load() {
    if (!ready) ready = (async () => {
      const base = chrome.runtime.getURL('vendor/mediapipe/');
      const { FaceDetector } = await import(base + 'vision_bundle.mjs');
      const fileset = { wasmLoaderPath: base + 'vision_wasm_internal.js', wasmBinaryPath: base + 'vision_wasm_internal.wasm' };
      return FaceDetector.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: base + 'blaze_face_short_range.tflite', delegate: 'CPU' },
        runningMode: 'IMAGE', minDetectionConfidence: 0.5,
      });
    })().catch(err => { ready = null; throw err; });
    return ready;
  }

  // The model works best on faces that fill a good part of the picture, so it looks at the area around the box,
  // scaled down to at most 256px. Returns faces in source pixels: [{ x, y, w, h, score }].
  const MAX = 256;
  const cv = new OffscreenCanvas(MAX, MAX);
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  function detectIn(det, source, region, kx = 1, ky = 1) {
    const s = Math.min(1, MAX / Math.max(region.w, region.h));
    const w = Math.max(16, Math.round(region.w * s)), h = Math.max(16, Math.round(region.h * s));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    ctx.drawImage(source, region.x * kx, region.y * ky, region.w * kx, region.h * ky, 0, 0, w, h);
    return faces(det.detect(cv), region.x, region.y, 1 / s);
  }
  // already-small picture (sent from a SOOP tab): faces in that picture's pixels
  function detectImage(det, image) { return faces(det.detect(image), 0, 0, 1); }

  function faces(result, ox, oy, k) {
    return (result.detections || []).map(d => {
      const b = d.boundingBox;
      return { x: ox + b.originX * k, y: oy + b.originY * k, w: b.width * k, h: b.height * k, score: (d.categories && d.categories[0] && d.categories[0].score) || 0 };
    });
  }

  root.SCFace = { load, detectIn, detectImage };
})(typeof self !== 'undefined' ? self : this);
