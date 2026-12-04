"use strict";
/* Jembatan ke app Android. Hanya aktif di dalam WebView (ada window.Android).
   Kirim judul, artis, dan status putar ke notifikasi. Tidak ubah kode Mixly lain. */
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
      window.Android.state(String(s.title || ""), String(s.artist || ""), playing);
    } catch { /* abaikan */ }
  }, 700);
})();
