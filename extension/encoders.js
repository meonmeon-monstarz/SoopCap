// Animated WebP muxer (from per-frame WebP stills) and MP4 encoder (WebCodecs + mp4-muxer).
(function (root) {
  const enc = new TextEncoder();
  const fourcc = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

  // Returns the image chunks (ALPH / VP8 / VP8L) of a still WebP file, raw bytes incl. headers+padding.
  function extractImageChunks(bytes) {
    if (fourcc(bytes, 0) !== 'RIFF' || fourcc(bytes, 8) !== 'WEBP') throw new Error('not a WebP');
    const out = [];
    let off = 12;
    while (off + 8 <= bytes.length) {
      const id = fourcc(bytes, off);
      const size = u32(bytes, off + 4);
      const total = 8 + size + (size & 1);
      if (id === 'ALPH' || id === 'VP8 ' || id === 'VP8L') out.push(bytes.subarray(off, off + total));
      off += total;
    }
    if (!out.length) throw new Error('no image chunk');
    return out;
  }

  function chunkHeader(id, size) {
    const h = new Uint8Array(8);
    h.set(enc.encode(id), 0);
    new DataView(h.buffer).setUint32(4, size, true);
    return h;
  }
  function put24(arr, off, v) { arr[off] = v & 255; arr[off + 1] = (v >> 8) & 255; arr[off + 2] = (v >> 16) & 255; }

  /**
   * frames: [{ blob: Blob(image/webp), dur: ms }]
   * returns Blob(image/webp) animated, infinite loop.
   */
  async function muxAnimatedWebP(frames, width, height, loop = 0) {
    const parts = [];
    let hasAlpha = false;
    // Durations: carry rounding error so the average speed is exact.
    let acc = 0, emitted = 0;
    for (const f of frames) {
      const bytes = new Uint8Array(await f.blob.arrayBuffer());
      const chunks = extractImageChunks(bytes);
      if (chunks.some(c => fourcc(c, 0) === 'ALPH')) hasAlpha = true;
      acc += f.dur;
      const dur = Math.max(1, Math.min(0xffffff, Math.round(acc - emitted)));
      emitted += dur;
      const payloadLen = 16 + chunks.reduce((a, c) => a + c.length, 0);
      const hdr = new Uint8Array(16);
      put24(hdr, 0, 0); put24(hdr, 3, 0);
      put24(hdr, 6, width - 1); put24(hdr, 9, height - 1);
      put24(hdr, 12, dur);
      hdr[15] = 0b10; // do not blend, no dispose
      parts.push(chunkHeader('ANMF', payloadLen), hdr, ...chunks);
      if (payloadLen & 1) parts.push(new Uint8Array(1));
    }
    const vp8x = new Uint8Array(10);
    vp8x[0] = 0x02 | (hasAlpha ? 0x10 : 0);
    put24(vp8x, 4, width - 1); put24(vp8x, 7, height - 1);
    const anim = new Uint8Array(6); // bg color 0, loop count
    new DataView(anim.buffer).setUint16(4, loop, true);
    const body = [enc.encode('WEBP'), chunkHeader('VP8X', 10), vp8x, chunkHeader('ANIM', 6), anim, ...parts];
    const size = body.reduce((a, p) => a + p.length, 0);
    return new Blob([enc.encode('RIFF'), new Uint8Array(new Uint32Array([size]).buffer), ...body], { type: 'image/webp' });
  }

  async function pickAvcConfig(width, height, fps) {
    const bitrate = Math.round(Math.max(1.5e6, Math.min(20e6, width * height * fps * 0.17)));
    const codecs = ['avc1.640033', 'avc1.640028', 'avc1.4d0028', 'avc1.42e01f'];
    for (const codec of codecs) {
      const cfg = { codec, width, height, bitrate, framerate: fps, avc: { format: 'avc' }, latencyMode: 'quality' };
      try {
        const r = await VideoEncoder.isConfigSupported(cfg);
        if (r.supported) return r.config;
      } catch (_) { /* try next */ }
    }
    throw new Error('H.264 인코더를 사용할 수 없습니다');
  }

  /** frames: [{ blob, dur(ms) }] -> Blob(video/mp4). width/height must be even. */
  async function encodeMp4(frames, width, height, fps, onProgress) {
    if (typeof VideoEncoder === 'undefined') throw new Error('WebCodecs 미지원 브라우저');
    const config = await pickAvcConfig(width, height, fps);
    const muxer = new Mp4Muxer.Muxer({
      target: new Mp4Muxer.ArrayBufferTarget(),
      video: { codec: 'avc', width, height, frameRate: fps },
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });
    let failure = null;
    const encoder = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: e => { failure = e; } });
    encoder.configure(config);
    let ts = 0;
    const gop = Math.max(1, Math.round(fps * 2));
    for (let i = 0; i < frames.length; i++) {
      if (failure) throw failure;
      const bmp = await createImageBitmap(frames[i].blob, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' });
      const durUs = Math.round(frames[i].dur * 1000);
      const vf = new VideoFrame(bmp, { timestamp: ts, duration: durUs });
      encoder.encode(vf, { keyFrame: i % gop === 0 });
      vf.close(); bmp.close();
      ts += durUs;
      while (encoder.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 4));
      if (onProgress && i % 5 === 0) onProgress(i / frames.length);
    }
    await encoder.flush();
    encoder.close();
    if (failure) throw failure;
    muxer.finalize();
    return new Blob([muxer.target.buffer], { type: 'video/mp4' });
  }

  root.SCEnc = { muxAnimatedWebP, encodeMp4, extractImageChunks };
})(typeof self !== 'undefined' ? self : this);
