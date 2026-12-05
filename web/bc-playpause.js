"use strict";
/* Play/pause morph gaya BitChord (PlayerPlayPauseMotion.kt).
   Segitiga play dibelah di tengah; tiap belahan berubah jadi satu batang pause.
   Spring morph: damping .75, stiffness 200. Denyut skala: menyusut ke .12 (stiffness 2500) lalu kembali (stiffness 322, damping .68). */
(function () {
  const NS = "http://www.w3.org/2000/svg";
  const N = 128;                                   // titik per rantai luar
  const reduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- geometri: poligon cembung digembungkan lingkaran (= stroke bulat) ---------- */
  function outline(verts, r) {
    const ang = [];
    for (let i = 0; i < 360; i++) ang.push((i * Math.PI) / 180);
    const n = verts.length;
    for (let i = 0; i < n; i++) {
      const a = verts[i], b = verts[(i + 1) % n];
      const nx = b[1] - a[1], ny = -(b[0] - a[0]);
      let t = Math.atan2(ny, nx); ang.push(t);
      if (n === 2) ang.push(t + Math.PI);
    }
    const tau = Math.PI * 2;
    const list = ang.map((t) => ((t % tau) + tau) % tau).sort((x, y) => x - y);
    const pts = [];
    for (const t of list) {
      const c = Math.cos(t), s = Math.sin(t);
      let best = verts[0], bd = -1e9;
      for (const v of verts) { const d = v[0] * c + v[1] * s; if (d > bd + 1e-9) { bd = d; best = v; } }
      pts.push([best[0] + r * c, best[1] + r * s]);
    }
    return pts;
  }
  function clipAtCut(points, cut, left) {
    const out = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      const ai = left ? a[0] <= cut : a[0] >= cut, bi = left ? b[0] <= cut : b[0] >= cut;
      if (ai) out.push(a);
      if (ai !== bi) { const t = (cut - a[0]) / (b[0] - a[0]); out.push([cut, a[1] + (b[1] - a[1]) * t]); }
    }
    return out;
  }
  function nearest(points, p) {
    let bi = 0, bd = 1e18;
    for (let i = 0; i < points.length; i++) { const dx = points[i][0] - p[0], dy = points[i][1] - p[1], d = dx * dx + dy * dy; if (d < bd) { bd = d; bi = i; } }
    return bi;
  }
  function outerChain(points, start, end) {
    const chain = [start];
    let i = nearest(points, start); const last = nearest(points, end);
    let guard = 0;
    while (i !== last && guard++ < points.length) { chain.push(points[i]); i = (i + 1) % points.length; }
    chain.push(end);
    const dist = [0];
    for (let j = 1; j < chain.length; j++) dist[j] = dist[j - 1] + Math.hypot(chain[j][0] - chain[j - 1][0], chain[j][1] - chain[j - 1][1]);
    const total = dist[dist.length - 1] || 1, res = new Float32Array(N * 2);
    let seg = 1;
    for (let j = 0; j < N; j++) {
      const d = (total * j) / (N - 1);
      while (seg < dist.length - 1 && dist[seg] < d) seg++;
      const span = dist[seg] - dist[seg - 1], t = span > 0 ? (d - dist[seg - 1]) / span : 0;
      res[2 * j] = chain[seg - 1][0] + (chain[seg][0] - chain[seg - 1][0]) * t;
      res[2 * j + 1] = chain[seg - 1][1] + (chain[seg][1] - chain[seg - 1][1]) * t;
    }
    return res;
  }
  // bentuk sama dengan symbol i-play / i-pause di index.html (viewBox 24)
  const GEO = (() => {
    const tri = outline([[6.8, 4.8], [19.2, 12], [6.8, 19.2]], 1.1);
    let l = 1e9, r = -1e9; for (const p of tri) { l = Math.min(l, p[0]); r = Math.max(r, p[0]); }
    const cut = l + (r - l) * 0.5;
    const bars = [outline([[8.2, 6.8], [8.2, 17.2]], 1.8), outline([[15.8, 6.8], [15.8, 17.2]], 1.8)];
    const res = [];
    for (let side = 0; side < 2; side++) {
      const half = clipAtCut(tri, cut, side === 0);
      let top = null, bot = null;
      for (const p of half) if (Math.abs(p[0] - cut) < 1e-6) { if (!top || p[1] < top[1]) top = p; if (!bot || p[1] > bot[1]) bot = p; }
      const bar = bars[side];
      let fx = bar[0][0]; for (const p of bar) fx = side === 0 ? Math.max(fx, p[0]) : Math.min(fx, p[0]);
      const fT = [fx, 6.8], fB = [fx, 17.2];
      const from = side === 0 ? outerChain(half, bot, top) : outerChain(half, top, bot);
      const to = side === 0 ? outerChain(bar, fB, fT) : outerChain(bar, fT, fB);
      res.push([from, to]);
    }
    return res;
  })();
  function pathAt(m) {
    let d = "";
    for (const [a, b] of GEO) {
      for (let i = 0; i < a.length; i += 2) {
        const x = a[i] + (b[i] - a[i]) * m, y = a[i + 1] + (b[i + 1] - a[i + 1]) * m;
        d += (i ? "L" : "M") + x.toFixed(2) + " " + y.toFixed(2);
      }
      d += "Z";
    }
    return d;
  }

  /* ---------- spring ---------- */
  function stepSpring(o, target, k, zeta, dt) {   // o = {x, v}
    const c = 2 * zeta * Math.sqrt(k), sub = 8, h = dt / sub;
    for (let i = 0; i < sub; i++) { const a = -k * (o.x - target) - c * o.v; o.v += a * h; o.x += o.v * h; }
  }

  /* ---------- pengendali per tombol ---------- */
  function Ctl(btn) {
    this.btn = btn; this.state = null; this.m = { x: 0, v: 0 }; this.s = { x: 1, v: 0 };
    this.phase = "idle"; this.raf = 0; this.path = null; this.last = 0;
  }
  Ctl.prototype.visible = function () { return this.btn.getClientRects().length > 0 && !document.hidden; };
  Ctl.prototype.overlay = function () {
    const svg = this.btn.querySelector("svg"); if (!svg) return;
    if (this.path && this.path.isConnected) return;
    obs.disconnect();
    svg.innerHTML = ""; svg.setAttribute("viewBox", "0 0 24 24");
    const p = document.createElementNS(NS, "path");
    p.setAttribute("fill", "currentColor"); p.setAttribute("stroke", "none");
    svg.appendChild(p); this.path = p;
    watch();
  };
  Ctl.prototype.restore = function () {
    const svg = this.btn.querySelector("svg");
    obs.disconnect();
    if (svg) { svg.removeAttribute("viewBox"); svg.innerHTML = `<use href="#i-${this.state ? "pause" : "play"}"/>`; }
    this.path = null; watch();
  };
  Ctl.prototype.draw = function () {
    this.overlay(); if (!this.path) return;
    const m = Math.min(1, Math.max(0, this.m.x)), s = this.s.x;
    this.path.setAttribute("d", pathAt(m));
    this.path.setAttribute("transform", `translate(12 12) scale(${Math.max(0.001, s).toFixed(4)}) translate(-12 -12)`);
  };
  Ctl.prototype.go = function (state) {
    this.state = state;
    this.phase = "dip";
    if (this.raf) return;
    this.last = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.033, (now - this.last) / 1000); this.last = now;
      stepSpring(this.m, this.state ? 1 : 0, 200, 0.75, dt);
      if (this.phase === "dip") {
        stepSpring(this.s, 0.12, 2500, 1, dt);
        if (Math.abs(this.s.x - 0.12) <= 0.03) this.phase = "return";
      } else stepSpring(this.s, 1, 322, 0.68, dt);
      this.draw();
      const target = this.state ? 1 : 0;
      if (this.phase === "return" && Math.abs(this.m.x - target) < 1e-3 && Math.abs(this.m.v) < 0.02 && Math.abs(this.s.x - 1) < 1e-3 && Math.abs(this.s.v) < 0.02) {
        this.raf = 0; this.phase = "idle"; this.m.x = target; this.m.v = 0; this.s.x = 1; this.s.v = 0; this.restore(); return;
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  };
  Ctl.prototype.sync = function () {
    const use = this.btn.querySelector("svg use");
    if (!use) { if (this.raf) this.overlay(); return; }      // kita yang menulis overlay
    const state = use.getAttribute("href") === "#i-pause";
    if (this.state === null) { this.state = state; this.m.x = state ? 1 : 0; return; }
    if (this.raf) { this.overlay(); }                        // refreshUi menimpa isi saat animasi jalan
    if (state === this.state) return;
    if (reduce() || !this.visible()) { this.state = state; this.m.x = state ? 1 : 0; this.m.v = 0; return; }
    this.go(state);
    this.overlay();
  };

  const ctls = [];
  const obs = new MutationObserver(() => ctls.forEach((c) => c.sync()));
  function watch() { ctls.forEach((c) => obs.observe(c.btn, { childList: true })); }
  ["toggle", "f-toggle"].forEach((id) => { const b = document.getElementById(id); if (b) ctls.push(new Ctl(b)); });
  ctls.forEach((c) => c.sync());
  watch();
})();
