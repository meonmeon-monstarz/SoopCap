// Animated WebP muxer (from per-frame WebP stills), animated GIF encoder, and MP4 encoder (WebCodecs + mp4-muxer).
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


  // ---------------------------------------------------------------- GIF
  // Animated GIF from per-frame stills. Each frame gets its own 255-colour palette (median cut);
  // pixels that look the same as what's already on screen become transparent, and only the
  // changed rectangle is stored, which keeps files small.
  const TRANSPARENT = 255; // index of the transparent colour

  function medianCut(hist, sumR, sumG, sumB, maxColors) {
    const bins = [];
    for (let i = 0; i < 32768; i++) if (hist[i]) bins.push(i);
    const cols = Int32Array.from(bins);
    const ch = [b => b >> 10, b => (b >> 5) & 31, b => b & 31];
    const boxInfo = (lo, hi) => {
      let n = 0; const mn = [31, 31, 31], mx = [0, 0, 0];
      for (let i = lo; i < hi; i++) {
        const b = cols[i]; n += hist[b];
        for (let c = 0; c < 3; c++) { const v = ch[c](b); if (v < mn[c]) mn[c] = v; if (v > mx[c]) mx[c] = v; }
      }
      const r = [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]];
      const axis = r[0] >= r[1] && r[0] >= r[2] ? 0 : r[1] >= r[2] ? 1 : 2;
      return { lo, hi, n, axis, score: hi - lo > 1 ? r[axis] * Math.sqrt(n) : -1 };
    };
    const boxes = cols.length ? [boxInfo(0, cols.length)] : [];
    while (boxes.length < maxColors) {
      let bi = -1, best = 0;
      for (let i = 0; i < boxes.length; i++) if (boxes[i].score > best) { best = boxes[i].score; bi = i; }
      if (bi < 0) break;
      const bx = boxes[bi], key = ch[bx.axis];
      cols.subarray(bx.lo, bx.hi).sort((a, b) => key(a) - key(b));
      let acc = 0, cut = bx.hi - 1; // first split point where the left half holds at least half the pixels
      for (let i = bx.lo; i < bx.hi - 1; i++) { acc += hist[cols[i]]; if (acc * 2 >= bx.n) { cut = i + 1; break; } }
      boxes.splice(bi, 1, boxInfo(bx.lo, cut), boxInfo(cut, bx.hi));
    }
    const pal = new Uint8Array(768);
    boxes.forEach((bx, k) => {
      let r = 0, g = 0, b = 0;
      for (let i = bx.lo; i < bx.hi; i++) { const c = cols[i]; r += sumR[c]; g += sumG[c]; b += sumB[c]; }
      pal[k * 3] = Math.round(r / bx.n); pal[k * 3 + 1] = Math.round(g / bx.n); pal[k * 3 + 2] = Math.round(b / bx.n);
    });
    // every used bin -> nearest palette colour
    const lut = new Uint8Array(32768), np = boxes.length;
    for (const b of bins) {
      const r = sumR[b] / hist[b], g = sumG[b] / hist[b], bl = sumB[b] / hist[b];
      let bestK = 0, bestD = Infinity;
      for (let k = 0; k < np; k++) {
        const dr = pal[k * 3] - r, dg = pal[k * 3 + 1] - g, db = pal[k * 3 + 2] - bl, d = dr * dr + dg * dg + db * db;
        if (d < bestD) { bestD = d; bestK = k; }
      }
      lut[b] = bestK;
    }
    return { pal, lut };
  }

  function lzw(idx, out) {
    const MIN = 8, CLEAR = 256, EOI = 257;
    const bytes = []; let cur = 0, nbits = 0;
    let size = MIN + 1, next = EOI + 1;
    const dict = new Map();
    const emit = code => { cur |= code << nbits; nbits += size; while (nbits >= 8) { bytes.push(cur & 255); cur >>>= 8; nbits -= 8; } };
    emit(CLEAR);
    let prefix = idx[0];
    for (let i = 1; i < idx.length; i++) {
      const k = idx[i], key = (prefix << 8) | k, code = dict.get(key);
      if (code !== undefined) { prefix = code; continue; }
      emit(prefix);
      if (next < 4096) { dict.set(key, next++); if (next > (1 << size) && size < 12) size++; }
      else { emit(CLEAR); dict.clear(); size = MIN + 1; next = EOI + 1; }
      prefix = k;
    }
    emit(prefix); emit(EOI);
    if (nbits > 0) bytes.push(cur & 255);
    out.push(MIN);
    for (let i = 0; i < bytes.length; i += 255) { const n = Math.min(255, bytes.length - i); out.push(n); for (let j = 0; j < n; j++) out.push(bytes[i + j]); }
    out.push(0);
  }

  // opts: colors (max 255), same (summed RGB difference still counted as unchanged), minCs (shortest frame, 1/100 s: 2 = up to 50fps)
  async function encodeGif(frames, width, height, onProgress, opts = {}) {
    const COLORS = Math.max(2, Math.min(255, opts.colors || 255)), SAME = opts.same || 18, MIN_CS = Math.max(2, opts.minCs || 2);
    // which frames to keep: GIF delays are in 1/100 s and browsers slow down delays under 2/100 s
    const starts = []; let t = 0;
    for (const f of frames) { starts.push(t); t += f.dur; }
    const keep = []; let lastCs = -Infinity;
    frames.forEach((f, i) => { const cs = Math.round(starts[i] / 10); if (cs >= lastCs + MIN_CS) { keep.push({ f, cs }); lastCs = cs; } });
    const endCs = Math.max(lastCs + MIN_CS, Math.round(t / 10));

    const parts = [];
    const head = [];
    for (const c of 'GIF89a') head.push(c.charCodeAt(0));
    head.push(width & 255, width >> 8, height & 255, height >> 8, 0, 0, 0);
    head.push(0x21, 0xff, 0x0b); for (const c of 'NETSCAPE2.0') head.push(c.charCodeAt(0)); head.push(3, 1, 0, 0, 0); // loop forever
    parts.push(new Uint8Array(head));

    const cv = new OffscreenCanvas(width, height);
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const N = width * height;
    const shown = new Uint8ClampedArray(N * 3); // what the viewer currently sees
    const changed = new Uint8Array(N);
    const hist = new Uint32Array(32768), sumR = new Float64Array(32768), sumG = new Float64Array(32768), sumB = new Float64Array(32768);

    for (let fi = 0; fi < keep.length; fi++) {
      const bmp = await createImageBitmap(keep[fi].f.blob);
      ctx.drawImage(bmp, 0, 0, width, height); bmp.close();
      const px = ctx.getImageData(0, 0, width, height).data;
      const first = fi === 0;
      // changed pixels and their bounding box
      let x0 = width, y0 = height, x1 = -1, y1 = -1;
      for (let y = 0, p = 0; y < height; y++) for (let x = 0; x < width; x++, p++) {
        const d = first ? 999 : Math.abs(px[p * 4] - shown[p * 3]) + Math.abs(px[p * 4 + 1] - shown[p * 3 + 1]) + Math.abs(px[p * 4 + 2] - shown[p * 3 + 2]);
        if (d > SAME) { changed[p] = 1; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } else changed[p] = 0;
      }
      if (x1 < 0) { x0 = y0 = 0; x1 = y1 = 0; } // nothing changed: a 1×1 transparent frame
      const rw = x1 - x0 + 1, rh = y1 - y0 + 1;
      hist.fill(0); sumR.fill(0); sumG.fill(0); sumB.fill(0);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const p = y * width + x; if (!changed[p]) continue;
        const r = px[p * 4], g = px[p * 4 + 1], b = px[p * 4 + 2], bin = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
        hist[bin]++; sumR[bin] += r; sumG[bin] += g; sumB[bin] += b;
      }
      const { pal, lut } = medianCut(hist, sumR, sumG, sumB, COLORS);
      const idx = new Uint8Array(rw * rh);
      for (let y = y0, i = 0; y <= y1; y++) for (let x = x0; x <= x1; x++, i++) {
        const p = y * width + x;
        if (!changed[p]) { idx[i] = TRANSPARENT; continue; }
        const r = px[p * 4], g = px[p * 4 + 1], b = px[p * 4 + 2], k = lut[((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)];
        idx[i] = k; shown[p * 3] = pal[k * 3]; shown[p * 3 + 1] = pal[k * 3 + 1]; shown[p * 3 + 2] = pal[k * 3 + 2];
      }
      const delay = (fi + 1 < keep.length ? keep[fi + 1].cs : endCs) - keep[fi].cs;
      const out = [0x21, 0xf9, 4, (1 << 2) | 1, delay & 255, delay >> 8, TRANSPARENT, 0, // keep previous frame, transparency on
        0x2c, x0 & 255, x0 >> 8, y0 & 255, y0 >> 8, rw & 255, rw >> 8, rh & 255, rh >> 8, 0x87];
      const o = new Uint8Array(out.length + 768); o.set(out); o.set(pal, out.length);
      parts.push(o);
      const data = []; lzw(idx, data); parts.push(new Uint8Array(data));
      if (onProgress) onProgress((fi + 1) / keep.length);
      if (fi % 4 === 3) await new Promise(r => setTimeout(r, 0)); // let the page breathe
    }
    parts.push(new Uint8Array([0x3b]));
    return new Blob(parts, { type: 'image/gif' });
  }

  root.SCEnc = { muxAnimatedWebP, encodeMp4, encodeGif, extractImageChunks };
})(typeof self !== 'undefined' ? self : this);
