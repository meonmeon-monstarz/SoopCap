// SoopCap video capture core (runs in the extension's video page).
// SOOP's Clip replay, live archive and VODs are HLS playlists of fragmented-MP4 pieces (H.264 + AAC).
// We download the pieces, demux them, then either copy the samples or re-encode video to the target
// (default 720p30) with WebCodecs, keep the original AAC audio, split into parts under a size cap, and mux MP4.
(function (root) {
  const UA_HEADERS = {}; // fetch() from an extension page already sends a normal Chrome UA + cookies for host permissions

  // ------------------------------------------------------------ playlists
  function resolve(u, base) { return new URL(u, base).href; }
  /** -> { variants:[{url,bandwidth,resolution,name}] } for a master playlist, or { map, segs:[{url,range,dur,start}], total } */
  function parsePlaylist(text, base) {
    const lines = text.split(/\r?\n|\r/).map(l => l.trim()).filter(Boolean);
    if (lines.some(l => l.startsWith('#EXT-X-STREAM-INF'))) {
      const variants = [];
      for (let i = 0; i < lines.length; i++) {
        if (!lines[i].startsWith('#EXT-X-STREAM-INF')) continue;
        const a = lines[i];
        const url = lines.slice(i + 1).find(l => !l.startsWith('#'));
        variants.push({ url: resolve(url, base), bandwidth: +(a.match(/BANDWIDTH=(\d+)/) || [])[1] || 0,
          resolution: (a.match(/RESOLUTION=(\d+x\d+)/) || [])[1] || '', name: (a.match(/NAME="?([^",]+)/) || [])[1] || '' });
      }
      return { variants };
    }
    let map = null, dur = 0, range = null, start = 0, lastEnd = 0;
    const segs = [];
    const br = (s, prevEnd) => { const m = s.match(/(\d+)(?:@(\d+))?/); const n = +m[1], o = m[2] != null ? +m[2] : prevEnd; return { o, n }; };
    for (const l of lines) {
      if (l.startsWith('#EXT-X-MAP:')) {
        const uri = (l.match(/URI="([^"]+)"/) || [])[1];
        const r = (l.match(/BYTERANGE="([^"]+)"/) || [])[1];
        map = { url: resolve(uri, base), range: r ? br(r, 0) : null };
      } else if (l.startsWith('#EXTINF:')) dur = parseFloat(l.slice(8));
      else if (l.startsWith('#EXT-X-BYTERANGE:')) { range = br(l.slice(17), lastEnd); lastEnd = range.o + range.n; }
      else if (!l.startsWith('#')) {
        segs.push({ url: resolve(l, base), range, dur, start });
        start += dur; dur = 0; range = null;
      }
    }
    return { map, segs, total: start };
  }

  async function fetchBytes(url, range, signal) {
    // SOOP's Clip playlists put the range in ?o=&n= too, but the server still needs the Range header:
    // without it it starts sending the whole multi-GB archive file.
    const headers = {};
    if (range) headers.Range = `bytes=${range.o}-${range.o + range.n - 1}`;
    const t = AbortSignal.timeout(20000);
    try {
      const r = await fetch(url, { headers, signal: signal ? AbortSignal.any([signal, t]) : t, credentials: 'omit', cache: 'no-store' });
      if (!r.ok && r.status !== 206) throw new Error(`다운로드 실패 (${r.status})`);
      const buf = new Uint8Array(await r.arrayBuffer());
      if (range && r.status === 200 && buf.byteLength > range.n) return buf.slice(range.o, range.o + range.n); // server ignored Range
      return buf;
    } catch (err) {
      if (t.aborted && !(signal && signal.aborted)) throw new Error('영상 서버가 응답하지 않아요 (20초)');
      throw err;
    }
  }
  async function fetchText(url, signal) {
    const r = await fetch(url, { signal, cache: 'no-store' });
    if (!r.ok) throw new Error(`재생 목록을 불러오지 못했어요 (${r.status})`);
    return r.text();
  }

  /** Download pieces in parallel (keeps order). onProgress(doneBytes, doneCount) */
  async function downloadSegments(segs, { signal, onProgress, parallel = 6 } = {}) {
    const out = new Array(segs.length);
    let next = 0, done = 0, bytes = 0;
    async function worker() {
      while (next < segs.length) {
        const i = next++;
        for (let attempt = 0; ; attempt++) {
          try { out[i] = await fetchBytes(segs[i].url, segs[i].range, signal); break; }
          catch (err) { if (signal && signal.aborted) throw err; if (attempt >= 2) throw err; await new Promise(r => setTimeout(r, 500 * (attempt + 1))); }
        }
        done++; bytes += out[i].byteLength;
        onProgress && onProgress(bytes, done);
      }
    }
    await Promise.all(Array.from({ length: Math.min(parallel, segs.length) }, worker));
    return out;
  }

  // ------------------------------------------------------------ fMP4 demux
  const u32 = (b, p) => ((b[p] << 24) >>> 0) + (b[p + 1] << 16) + (b[p + 2] << 8) + b[p + 3];
  const i32 = (b, p) => (b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3];
  const u16 = (b, p) => (b[p] << 8) | b[p + 1];
  const type4 = (b, p) => String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);
  function* boxes(b, s, e) {
    while (s + 8 <= e) {
      let size = u32(b, s), h = 8;
      const t = type4(b, s + 4);
      if (size === 1) { size = u32(b, s + 8) * 4294967296 + u32(b, s + 12); h = 16; }
      else if (size === 0) size = e - s;
      if (size < h || s + size > e) return;
      yield { t, s, e: s + size, c: s + h };
      s += size;
    }
  }
  const child = (b, box, t) => { for (const x of boxes(b, box.c, box.e)) if (x.t === t) return x; return null; };
  const path = (b, box, ...ts) => { for (const t of ts) { box = box && child(b, box, t); } return box; };

  function parseInit(b) {
    const tracks = {}, trex = {};
    let moov = null;
    for (const x of boxes(b, 0, b.length)) if (x.t === 'moov') moov = x;
    if (!moov) throw new Error('영상 정보(moov)를 찾지 못했어요');
    for (const x of boxes(b, moov.c, moov.e)) {
      if (x.t === 'mvex') for (const y of boxes(b, x.c, x.e)) if (y.t === 'trex') {
        trex[u32(b, y.c + 4)] = { dur: u32(b, y.c + 12), size: u32(b, y.c + 16), flags: u32(b, y.c + 20) };
      }
      if (x.t !== 'trak') continue;
      const tkhd = child(b, x, 'tkhd');
      const id = u32(b, tkhd.c + (b[tkhd.c] === 1 ? 20 : 12));
      const mdia = child(b, x, 'mdia');
      const mdhd = child(b, mdia, 'mdhd');
      const timescale = u32(b, mdhd.c + (b[mdhd.c] === 1 ? 20 : 12));
      const handler = type4(b, child(b, mdia, 'hdlr').c + 8);
      const stsd = path(b, mdia, 'minf', 'stbl', 'stsd');
      const entry = boxes(b, stsd.c + 8, stsd.e).next().value;
      if (handler === 'vide' && (entry.t === 'avc1' || entry.t === 'avc3')) {
        const avcC = [...boxes(b, entry.c + 78, entry.e)].find(y => y.t === 'avcC');
        const desc = b.slice(avcC.c, avcC.e);
        const hex = n => n.toString(16).padStart(2, '0');
        tracks[id] = { id, kind: 'video', timescale, width: u16(b, entry.c + 24), height: u16(b, entry.c + 26),
          codec: 'avc1.' + hex(desc[1]) + hex(desc[2]) + hex(desc[3]), description: desc };
      } else if (handler === 'soun' && entry.t === 'mp4a') {
        const channels = u16(b, entry.c + 16), sampleRate = u32(b, entry.c + 24) >>> 16;
        const esds = [...boxes(b, entry.c + 28, entry.e)].find(y => y.t === 'esds');
        tracks[id] = { id, kind: 'audio', timescale, channels, sampleRate, codec: 'mp4a.40.2', description: esds ? ascFromEsds(b, esds) : null };
      }
    }
    return { tracks, trex };
  }
  function ascFromEsds(b, esds) {
    let p = esds.c + 4;
    const end = esds.e;
    const len = () => { let n = 0; for (let i = 0; i < 4; i++) { const c = b[p++]; n = (n << 7) | (c & 0x7f); if (!(c & 0x80)) break; } return n; };
    while (p < end) {
      const tag = b[p++], n = len();
      if (tag === 3) { const fl = b[p + 2]; p += 3; if (fl & 0x80) p += 2; if (fl & 0x40) p += 1 + b[p]; if (fl & 0x20) p += 2; continue; }
      if (tag === 4) { p += 13; continue; }
      if (tag === 5) return b.slice(p, p + n);
      p += n;
    }
    return null;
  }

  /** Samples of one downloaded piece: { [trackId]: [{dts, cts, dur, key, data}] } (track timescale units) */
  function parseFragment(b, init, out) {
    for (const moof of boxes(b, 0, b.length)) {
      if (moof.t !== 'moof') continue;
      for (const traf of boxes(b, moof.c, moof.e)) {
        if (traf.t !== 'traf') continue;
        const tfhd = child(b, traf, 'tfhd');
        const fl = u32(b, tfhd.c) & 0xffffff, id = u32(b, tfhd.c + 4);
        const tr = init.trex[id] || { dur: 0, size: 0, flags: 0 };
        let p = tfhd.c + 8, base = moof.s, defDur = tr.dur, defSize = tr.size, defFlags = tr.flags;
        if (fl & 1) { base = u32(b, p) * 4294967296 + u32(b, p + 4); p += 8; if (!(fl & 0x20000)) base = moof.s; } // absolute offsets are useless once pieces are cut out of the big file
        if (fl & 2) p += 4;
        if (fl & 8) { defDur = u32(b, p); p += 4; }
        if (fl & 0x10) { defSize = u32(b, p); p += 4; }
        if (fl & 0x20) { defFlags = u32(b, p); p += 4; }
        const tfdt = child(b, traf, 'tfdt');
        let dts = tfdt ? (b[tfdt.c] === 1 ? u32(b, tfdt.c + 4) * 4294967296 + u32(b, tfdt.c + 8) : u32(b, tfdt.c + 4)) : 0;
        const list = out[id] || (out[id] = []);
        const isVideo = init.tracks[id] && init.tracks[id].kind === 'video';
        for (const trun of boxes(b, traf.c, traf.e)) {
          if (trun.t !== 'trun') continue;
          const v = b[trun.c], tf = u32(b, trun.c) & 0xffffff, n = u32(b, trun.c + 4);
          let q = trun.c + 8, off = base;
          if (tf & 1) { off = base + i32(b, q); q += 4; }
          let first = null;
          if (tf & 4) { first = u32(b, q); q += 4; }
          for (let i = 0; i < n; i++) {
            let dur = defDur, size = defSize, flags = (i === 0 && first != null) ? first : defFlags, cto = 0;
            if (tf & 0x100) { dur = u32(b, q); q += 4; }
            if (tf & 0x200) { size = u32(b, q); q += 4; }
            if (tf & 0x400) { flags = u32(b, q); q += 4; }
            if (tf & 0x800) { cto = v ? i32(b, q) : u32(b, q); q += 4; }
            const key = isVideo ? !((flags >>> 16) & 1) : true;
            list.push({ dts, cts: dts + cto, dur, key, data: b.subarray(off, off + size) });
            off += size; dts += dur;
          }
        }
      }
    }
    return out;
  }

  /** Download result -> { video:{track, samples}, audio:{track, samples}, t0 } with times converted to seconds from t0. */
  function demux(initBytes, pieces) {
    const init = parseInit(initBytes);
    const per = {};
    for (const p of pieces) parseFragment(p, init, per);
    const vt = Object.values(init.tracks).find(t => t.kind === 'video');
    const at = Object.values(init.tracks).find(t => t.kind === 'audio');
    if (!vt) throw new Error('영상 트랙이 없어요');
    const conv = (t, list) => (list || []).map(s => ({ dts: s.dts / t.timescale, pts: s.cts / t.timescale, dur: s.dur / t.timescale, key: s.key, data: s.data }));
    const v = conv(vt, per[vt.id]);
    const a = at ? conv(at, per[at.id]) : [];
    if (!v.length) throw new Error('받은 영상이 비어 있어요');
    const t0 = Math.min(...v.slice(0, 8).map(s => s.pts));
    for (const s of v) { s.dts -= t0; s.pts -= t0; }
    for (const s of a) { s.dts -= t0; s.pts -= t0; }
    const fps = v.length > 1 ? Math.round(1 / median(v.slice(0, 120).map(s => s.dur).filter(Boolean))) : 30;
    const end = Math.max(...v.slice(-8).map(s => s.pts + s.dur));
    return { video: { track: vt, samples: v, fps }, audio: at && a.length ? { track: at, samples: a } : null, duration: end };
  }
  function median(a) { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1] || 1 / 30; }

  // ------------------------------------------------------------ build (copy or re-encode) + split + mux
  const AVC_CODECS = ['avc1.640028', 'avc1.4d0028', 'avc1.42e028', 'avc1.640033', 'avc1.42001f'];

  function outSize(w, h, maxH) {
    if (!maxH || h <= maxH) return { w: w & ~1, h: h & ~1 };
    const s = maxH / h;
    return { w: Math.round(w * s / 2) * 2, h: maxH };
  }

  /**
   * opts: { from, to (seconds), maxH (0 = source), fps (0 = source), bitrate, split (bool), maxBytes, onProgress(phase, frac), signal }
   * -> { parts: [Blob], width, height, duration, reencoded }
   */
  async function build(media, opts) {
    const { from, to } = opts;
    const V = media.video, A = media.audio;
    const srcFps = V.fps || 30;
    // crop: a region of the source in pixels ({x, y, w, h}); always re-encodes
    const crop = opts.crop ? clampCrop(opts.crop, V.track.width, V.track.height) : null;
    const target = crop ? outSize(Math.max(16, crop.w), Math.max(16, crop.h), opts.maxH) : outSize(V.track.width, V.track.height, opts.maxH);
    const wantFps = opts.fps && opts.fps < srcFps - 1 ? opts.fps : 0;
    const copy = !crop && !wantFps && target.h === (V.track.height & ~1) && target.w === (V.track.width & ~1);
    // 원본 quality has no bitrate of its own: keep the source's bits per pixel for the cropped area
    const bitrate = opts.bitrate || (crop ? cropBitrate(V, crop) : 0);

    // keyframe at or before `from`
    let k = 0;
    for (let i = 0; i < V.samples.length; i++) { if (V.samples[i].key && V.samples[i].pts <= from + 1e-3) k = i; if (V.samples[i].pts > from) break; }
    const vIn = V.samples.slice(k).filter(s => s.dts < to + 0.5);
    let vOut; // [{data, key, pts, dur, cto}]
    if (copy) {
      const start = vIn[0].pts;
      vOut = vIn.filter(s => s.pts < to).map(s => ({ data: s.data, key: s.key, pts: s.pts, dur: s.dur, cto: s.pts - s.dts }));
      opts.from = start;
    } else {
      vOut = await reencode(V, vIn, { from, to, w: target.w, h: target.h, crop, follow: crop && opts.follow, fps: wantFps || Math.min(srcFps, 60), bitrate, onProgress: opts.onProgress, signal: opts.signal });
    }
    if (!vOut.length) throw new Error('선택한 구간에 영상이 없어요');
    const vStart = Math.min(...vOut.slice(0, 8).map(s => s.pts));
    const vEnd = Math.max(...vOut.slice(-8).map(s => s.pts + s.dur));
    const aOut = A ? A.samples.filter(s => s.pts >= vStart - 0.01 && s.pts < vEnd) : [];

    // split at keyframes so each file stays under maxBytes (Arca.live: one video < 50MB)
    const cap = opts.split ? (opts.maxBytes || 49 * 1048576) : Infinity;
    const groups = [];
    for (const s of vOut) { if (s.key || !groups.length) groups.push({ v: [], bytes: 0, start: s.pts }); const g = groups[groups.length - 1]; g.v.push(s); g.bytes += s.data.byteLength; }
    const audioBytesBetween = (a, b) => aOut.reduce((n, s) => n + (s.pts >= a && s.pts < b ? s.data.byteLength : 0), 0);
    const parts = [];
    let cur = null;
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi];
      const gEnd = gi + 1 < groups.length ? groups[gi + 1].start : vEnd;
      const gBytes = g.bytes + audioBytesBetween(g.start, gEnd) + g.v.length * 24; // + index overhead
      if (cur && cur.bytes + gBytes > cap * 0.97) { parts.push(cur); cur = null; }
      if (!cur) cur = { groups: [], bytes: 64 * 1024, start: g.start, end: gEnd };
      cur.groups.push(g); cur.bytes += gBytes; cur.end = gEnd;
    }
    if (cur) parts.push(cur);

    const blobs = [];
    for (const p of parts) {
      const muxer = new Mp4Muxer.Muxer({
        target: new Mp4Muxer.ArrayBufferTarget(),
        video: { codec: 'avc', width: target.w, height: target.h },
        audio: A ? { codec: 'aac', numberOfChannels: A.track.channels, sampleRate: A.track.sampleRate } : undefined,
        fastStart: 'in-memory',
        firstTimestampBehavior: 'cross-track-offset',
      });
      const vmeta = { decoderConfig: { codec: copy ? V.track.codec : vOut.codec, codedWidth: target.w, codedHeight: target.h, description: copy ? V.track.description : vOut.description } };
      let first = true;
      for (const g of p.groups) for (const s of g.v) {
        muxer.addVideoChunkRaw(s.data, s.key ? 'key' : 'delta', Math.max(0, (s.pts - p.start)) * 1e6, s.dur * 1e6, first ? vmeta : undefined, s.cto ? s.cto * 1e6 : undefined);
        first = false;
      }
      if (A) {
        let af = true;
        const ameta = { decoderConfig: { codec: 'mp4a.40.2', numberOfChannels: A.track.channels, sampleRate: A.track.sampleRate, description: A.track.description } };
        for (const s of aOut) {
          if (s.pts < p.start - 0.01 || s.pts >= p.end) continue;
          muxer.addAudioChunkRaw(s.data, 'key', Math.max(0, s.pts - p.start) * 1e6, s.dur * 1e6, af ? ameta : undefined);
          af = false;
        }
      }
      muxer.finalize();
      blobs.push(new Blob([muxer.target.buffer], { type: 'video/mp4' }));
    }
    return { parts: blobs, width: target.w, height: target.h, duration: vEnd - vStart, reencoded: !copy, ranges: parts.map(p => [p.start, p.end]) };
  }

  function clampCrop(c, W, H) {
    const x = Math.max(0, Math.min(W - 16, Math.round(c.x))), y = Math.max(0, Math.min(H - 16, Math.round(c.y)));
    return { x, y, w: Math.max(16, Math.min(W - x, Math.round(c.w))), h: Math.max(16, Math.min(H - y, Math.round(c.h))) };
  }
  function cropBitrate(V, crop) {
    const span = V.samples.length ? V.samples[V.samples.length - 1].pts + V.samples[V.samples.length - 1].dur - V.samples[0].pts : 0;
    const bytes = V.samples.reduce((n, s) => n + s.data.byteLength, 0);
    const srcBps = span > 0 ? bytes * 8 / span : 8e6;
    const area = (crop.w * crop.h) / (V.track.width * V.track.height);
    return Math.round(Math.max(1.5e6, Math.min(16e6, srcBps * area * 1.25))); // a bit extra: re-encoding loses some quality
  }

  async function pickEncoder(w, h, fps, bitrate) {
    for (const codec of AVC_CODECS) {
      for (const hw of ['prefer-hardware', 'no-preference']) {
        const cfg = { codec, width: w, height: h, bitrate, framerate: fps, hardwareAcceleration: hw, avc: { format: 'avc' }, latencyMode: 'quality', bitrateMode: 'variable' };
        try { const s = await VideoEncoder.isConfigSupported(cfg); if (s.supported) return cfg; } catch (_) {}
      }
    }
    throw new Error('이 브라우저에서 H.264 인코딩을 지원하지 않아요');
  }

  async function reencode(V, vIn, { from, to, w, h, crop, follow, fps, bitrate, onProgress, signal }) {
    const out = [];
    out.codec = null; out.description = null;
    const cfg = await pickEncoder(w, h, fps, bitrate || 4_000_000);
    let encErr = null, decErr = null;
    const enc = new VideoEncoder({
      output: (chunk, meta) => {
        if (meta && meta.decoderConfig && !out.description) {
          out.codec = meta.decoderConfig.codec || cfg.codec;
          out.description = meta.decoderConfig.description ? new Uint8Array(meta.decoderConfig.description.slice ? meta.decoderConfig.description.slice(0) : meta.decoderConfig.description) : null;
        }
        const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data);
        out.push({ data, key: chunk.type === 'key', pts: chunk.timestamp / 1e6, dur: (chunk.duration || 1e6 / fps) / 1e6, cto: 0 });
      },
      error: e => { encErr = e; },
    });
    enc.configure(cfg);
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.imageSmoothingQuality = 'high';
    const step = 1 / fps, gop = Math.round(fps * 2);
    const tol = 0.45 / Math.max(fps, V.fps || fps); // under half a source frame: 60fps -> 30fps keeps exactly every other frame
    let nextT = from, n = 0;
    const total = Math.max(1, Math.round((to - from) * fps));
    const dec = new VideoDecoder({
      output: frame => {
        const t = frame.timestamp / 1e6;
        // keep one frame per output slot (e.g. every other frame of a 60fps source)
        if (t < from - 1e-3 || t >= to || t < nextT - tol) { frame.close(); return; }
        nextT = t > nextT + step ? t + step : nextT + step;
        if (crop) { // the decoded frame can differ in size from the track header: scale the crop to it
          const kx = frame.displayWidth / V.track.width, ky = frame.displayHeight / V.track.height;
          const c = follow ? follow(frame, t, kx, ky) : crop; // 얼굴 따라가기: a moving box of the same size
          ctx.drawImage(frame, c.x * kx, c.y * ky, c.w * kx, c.h * ky, 0, 0, w, h);
        } else ctx.drawImage(frame, 0, 0, w, h);
        frame.close();
        const vf = new VideoFrame(canvas, { timestamp: Math.round((from + n * step) * 1e6), duration: Math.round(step * 1e6) });
        enc.encode(vf, { keyFrame: n % gop === 0 });
        vf.close();
        n++;
        onProgress && onProgress('encode', Math.min(1, n / total));
      },
      error: e => { decErr = e; },
    });
    dec.configure({ codec: V.track.codec, description: V.track.description, codedWidth: V.track.width, codedHeight: V.track.height, hardwareAcceleration: 'no-preference', optimizeForLatency: false });
    for (const s of vIn) {
      if (signal && signal.aborted) throw new DOMException('취소됨', 'AbortError');
      if (encErr || decErr) break;
      while (dec.decodeQueueSize > 24 || enc.encodeQueueSize > 12) await new Promise(r => setTimeout(r, 2));
      dec.decode(new EncodedVideoChunk({ type: s.key ? 'key' : 'delta', timestamp: Math.round(s.pts * 1e6), duration: Math.round(s.dur * 1e6), data: s.data }));
    }
    await dec.flush().catch(e => { decErr = decErr || e; });
    await enc.flush().catch(e => { encErr = encErr || e; });
    dec.close(); enc.close();
    if (decErr) throw new Error('영상 디코딩 실패: ' + (decErr.message || decErr));
    if (encErr) throw new Error('영상 인코딩 실패: ' + (encErr.message || encErr));
    out.sort((a, b) => a.pts - b.pts);
    return out;
  }

  root.SCVid = { parsePlaylist, fetchText, fetchBytes, downloadSegments, parseInit, parseFragment, demux, build };
})(typeof self !== 'undefined' ? self : this);
