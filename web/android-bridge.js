"use strict";
/* Jembatan ke app Android. Hanya aktif di dalam WebView (ada window.Android).
   Kirim judul, artis, sampul, posisi, dan status putar ke notifikasi, Dynamic Island, dan widget.
   Tidak ubah kode Mixly lain. */
(() => {
  if (!window.Android) return;
  let last = "";
  setInterval(() => {
    try {
      const s = typeof cur === "function" ? cur() : null;
      if (!s || typeof A === "undefined") return;
      const playing = !A.paused && !A.ended;
      const key = s.id + "|" + playing;
      if (key === last) return;
      last = key;
      const dur = isFinite(A.duration) && A.duration > 0 ? A.duration : (s.dur || 0);
      if (typeof window.Android.stateFull === "function") {
        window.Android.stateFull(String(s.title || ""), String(s.artist || ""), playing, String(s.cover || ""), Math.round((A.currentTime || 0) * 1000), Math.round(dur * 1000));
      } else {
        window.Android.state(String(s.title || ""), String(s.artist || ""), playing);
      }
    } catch { /* abaikan */ }
  }, 700);
})();
