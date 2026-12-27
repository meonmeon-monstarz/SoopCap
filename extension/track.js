// 얼굴 따라가기 (test): moves a fixed-size capture box after a face. Shared by the SOOP tab (움짤) and the 영상 window.
// Coordinates are source video pixels. Detection results come in through feed(); step() runs once per output frame.
(function (root) {
  class Follow {
    constructor(box, W, H) {
      this.w = box.w; this.h = box.h; this.W = W; this.H = H;
      this.cx = box.x + box.w / 2; this.cy = box.y + box.h / 2; // box centre now
      this.tx = this.cx; this.ty = this.cy;                       // where it's heading
      this.face = null; this.off = null; this.seen = -1;
    }
    // where to look for the face: the box plus a margin around it
    region() {
      const w = Math.min(this.W, this.w * 2.2), h = Math.min(this.H, this.h * 2.2);
      const x = Math.max(0, Math.min(this.W - w, this.cx - w / 2)), y = Math.max(0, Math.min(this.H - h, this.cy - h / 2));
      return { x, y, w, h };
    }
    feed(faces, t) {
      if (!faces || !faces.length) return;
      // follow the same face: nearest to the last one (at first, nearest to the box centre)
      const ref = this.face || { cx: this.cx, cy: this.cy, w: 0 };
      let best = null, bestD = Infinity;
      for (const f of faces) {
        const c = { cx: f.x + f.w / 2, cy: f.y + f.h / 2, w: f.w };
        const d = Math.hypot(c.cx - ref.cx, c.cy - ref.cy) + (this.face ? Math.abs(c.w - ref.w) : 0);
        if (d < bestD) { bestD = d; best = c; }
      }
      const limit = Math.max(this.w, this.h) * (this.face ? 0.9 : 0.75); // a jump this far is another face, not ours
      if (!best || bestD > limit) return;
      if (!this.off) this.off = { x: this.cx - best.cx, y: this.cy - best.cy }; // keep the framing the user drew
      this.face = best; this.seen = t;
      this.tx = best.cx + this.off.x; this.ty = best.cy + this.off.y;
    }
    // move toward the target: small movements are ignored (no wobble), bigger ones are eased in
    step(dt) {
      const dz = 0.05 * Math.max(this.w, this.h), k = 1 - Math.exp(-Math.max(0, dt) * 9);
      const ease = (c, t) => { const d = t - c; return Math.abs(d) <= dz ? c : c + (d - Math.sign(d) * dz) * k; };
      this.cx = ease(this.cx, this.tx); this.cy = ease(this.cy, this.ty);
      this.cx = Math.max(this.w / 2, Math.min(this.W - this.w / 2, this.cx));
      this.cy = Math.max(this.h / 2, Math.min(this.H - this.h / 2, this.cy));
      return { x: Math.round(this.cx - this.w / 2), y: Math.round(this.cy - this.h / 2), w: this.w, h: this.h };
    }
  }
  root.SCFollow = Follow;
})(typeof self !== 'undefined' ? self : this);
