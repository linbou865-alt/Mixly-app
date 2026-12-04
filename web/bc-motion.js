"use strict";
/* Animasi gaya BitChord untuk Mixly.
   1) Bar bawah ciut jadi lingkaran + mini player sebaris saat scroll turun 50px, melebar lagi saat scroll naik (FloatingTabBarScrollConnection).
   2) Layar pemutar: sheet tumbuh dari mini player dengan spring tanpa pantul (stiffness 195), bisa ditarik turun untuk menutup (PlayerSheetMotion). */
(function () {
  const app = document.getElementById("app");
  const view = document.getElementById("view");
  const side = document.getElementById("side");
  const full = document.getElementById("full");
  const bar = document.getElementById("bar");
  if (!app || !view || !full || !side) return;
  const reduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- 1) bar bawah inline saat scroll ---------- */
  const THRESH = 50;
  let acc = 0, lastY = 0, inline = false;
  function setInline(v) {
    if (inline === v) return;
    inline = v; acc = 0;
    app.classList.toggle("bc-inline", v);
  }
  view.addEventListener("scroll", () => {
    const y = view.scrollTop, d = y - lastY;
    lastY = y;
    if (y <= 8) { setInline(false); return; }
    if (!d) return;
    if ((acc > 0 && d < 0) || (acc < 0 && d > 0)) acc = 0;
    acc += d;
    if (acc >= THRESH && !inline) setInline(true);
    else if (acc <= -THRESH && inline) setInline(false);
  }, { passive: true });
  // ketuk lingkaran inline = lebarkan lagi (tanpa pindah halaman)
  side.addEventListener("click", (e) => {
    if (!inline) return;
    e.stopPropagation(); e.preventDefault();
    setInline(false);
  }, true);
  // pindah halaman = bar kembali lebar
  document.addEventListener("click", (e) => { if (e.target.closest && e.target.closest("[data-go]")) setInline(false); }, true);

  /* ---------- 2) player sheet ---------- */
  const OMEGA = Math.sqrt(195);                 // spring kritis: damping 1.0, stiffness 195
  const lerp = (a, b, t) => a + (b - a) * t;
  const origOpen = window.openFull;
  let p = 0, raf = 0, shown = false, closing = false, geo = null;

  function miniRect() {
    const r = bar && bar.getBoundingClientRect();
    if (r && r.height > 0 && r.width > 0) return r;
    const vw = innerWidth, vh = innerHeight;
    return { left: 10, right: vw - 10, top: vh - 140, bottom: vh - 80, width: vw - 20, height: 60 };
  }
  function measure() {
    // ukur posisi akhir sampul dengan transform bersih
    full.style.setProperty("--bc-dx", "0px"); full.style.setProperty("--bc-dy", "0px");
    full.style.setProperty("--bc-sx", "1"); full.style.setProperty("--bc-sy", "1");
    const fc = document.getElementById("f-cover");
    const F = fc.getBoundingClientRect();
    const cov = document.querySelector("#bar .cov");
    const C = cov ? cov.getBoundingClientRect() : null;
    const M = miniRect();
    geo = { F, C: C && C.width ? C : { left: M.left + 10, top: M.top + 9, width: 42, height: 42 }, M, W: fc.offsetWidth || F.width };
  }
  function paint(prog) {
    p = prog;
    const g = geo, vw = innerWidth, vh = innerHeight, M = g.M;
    const q = Math.max(0, Math.min(1, prog));
    full.style.setProperty("--bc-p", q.toFixed(4));
    full.style.setProperty("--bc-c", Math.max(0, (q - 0.45) / 0.55).toFixed(4));
    if (q >= 0.9999) {
      full.style.clipPath = "none";
    } else {
      const r = lerp(M.height / 2 > 30 ? 30 : M.height / 2, 34, q);
      full.style.clipPath = `inset(${(1 - q) * M.top}px ${(1 - q) * (vw - M.right)}px ${(1 - q) * (vh - M.bottom)}px ${(1 - q) * M.left}px round ${r}px)`;
    }
    // sampul terbang dari sampul mini ke posisi akhir
    const F = g.F, C = g.C;
    const R = { left: lerp(C.left, F.left, q), top: lerp(C.top, F.top, q), w: lerp(C.width, F.width, q), h: lerp(C.height, F.height, q) };
    const sx = R.w / F.width, sy = R.h / F.height;
    full.style.setProperty("--bc-sx", sx.toFixed(4));
    full.style.setProperty("--bc-sy", sy.toFixed(4));
    full.style.setProperty("--bc-dx", ((R.left - F.left) - (g.W / 2) * (1 - sx)).toFixed(2) + "px");
    full.style.setProperty("--bc-dy", (R.top - F.top).toFixed(2) + "px");
  }
  // spring kritis, bentuk tertutup: x(t) = (x0 + (v0 + w x0) t) e^(-w t)
  function springTo(target, v0, done) {
    cancelAnimationFrame(raf);
    const x0 = p - target, c2 = v0 + OMEGA * x0, t0 = performance.now();
    (function step(now) {
      const t = (now - t0) / 1000;
      const x = (x0 + c2 * t) * Math.exp(-OMEGA * t);
      const v = (c2 - OMEGA * (x0 + c2 * t)) * Math.exp(-OMEGA * t);
      paint(target + x);
      if (Math.abs(x) < 0.0015 && Math.abs(v) < 0.02) { paint(target); raf = 0; done && done(); return; }
      raf = requestAnimationFrame(step);
    })(t0);
  }
  function cleanup() {
    full.classList.remove("bc-anim");
    ["--bc-p", "--bc-c", "--bc-dx", "--bc-dy", "--bc-sx", "--bc-sy"].forEach((k) => full.style.removeProperty(k));
    full.style.clipPath = "";
  }

  window.openFull = function (on) {
    if (reduce() || typeof origOpen !== "function") return origOpen && origOpen(on);
    if (on) {
      if (shown && closing) {                         // dibuka lagi saat sedang menutup: balik arah
        closing = false; springTo(1, 0, () => cleanup()); return;
      }
      if (shown) return;
      shown = true; closing = false;
      origOpen(true);                                   // tampilkan + render isi
      full.classList.add("bc-anim");
      measure(); paint(0);
      springTo(1, 0, () => cleanup());
    } else {
      if (!shown) { origOpen(false); return; }
      if (closing) return;
      closing = true;
      if (!geo) measure();
      full.classList.add("bc-anim");
      springTo(0, 0, finishClose);
    }
  };
  function finishClose() { shown = false; closing = false; origOpen(false); cleanup(); }

  /* tarik turun untuk menutup */
  const TRAVEL = () => innerHeight * 0.6;
  let g0 = null;
  full.addEventListener("touchstart", (e) => {
    if (!shown || closing || e.touches.length !== 1) return;
    const t = e.target;
    if (t.closest && t.closest("input, button, .ftime, .fvol, .rng")) { g0 = null; return; }
    const q = t.closest && t.closest(".fq");
    g0 = { x: e.touches[0].clientX, y: e.touches[0].clientY, lock: 0, samples: [], inQ: q, q0: q ? q.scrollTop : 0 };
  }, { passive: true });
  full.addEventListener("touchmove", (e) => {
    if (!g0) return;
    const tt = e.touches[0], dx = tt.clientX - g0.x, dy = tt.clientY - g0.y;
    if (!g0.lock) {
      if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return;
      if (dy > 0 && Math.abs(dy) > Math.abs(dx) && !(g0.inQ && g0.inQ.scrollTop > 0)) { g0.lock = 1; measure(); cancelAnimationFrame(raf); full.classList.add("bc-anim"); }
      else { g0 = null; return; }
    }
    e.preventDefault();
    const pull = Math.max(0, dy);
    const now = performance.now();
    g0.samples.push([now, pull]); if (g0.samples.length > 6) g0.samples.shift();
    paint(1 - pull / TRAVEL());
  }, { passive: false });
  function endDrag() {
    if (!g0 || g0.lock !== 1) { g0 = null; return; }
    const s = g0.samples, n = s.length;
    let v = 0;                                           // px per ms, turun = positif
    if (n >= 2) { const a = s[Math.max(0, n - 4)], b = s[n - 1]; if (b[0] > a[0]) v = (b[1] - a[1]) / (b[0] - a[0]); if (performance.now() - b[0] > 80) v = 0; }
    g0 = null;
    const pullFrac = 1 - p;
    const close = pullFrac > 0.28 || v > 0.7;
    const pv = (-v * 1000) / TRAVEL();                   // kecepatan p per detik
    if (close) { closing = true; springTo(0, pv, finishClose); }
    else springTo(1, pv, () => cleanup());
  }
  full.addEventListener("touchend", endDrag, { passive: true });
  full.addEventListener("touchcancel", endDrag, { passive: true });
})();
