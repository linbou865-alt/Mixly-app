"use strict";
/* Jembatan ke app Android. Hanya aktif di dalam WebView (ada window.Android).
   Kirim judul, artis, sampul, posisi, status putar, acak, dan suka ke notifikasi,
   MediaSession (lock screen), Dynamic Island, dan widget.
   Juga menerima perintah dari lock screen: geser progress, acak, suka. */
(() => {
  if (!window.Android) return;

  // Dipanggil dari Kotlin (PlaybackService).
  window.mixlySeek = (ms) => {
    try { if (isFinite(A.duration) && A.duration > 0) A.currentTime = Math.min(ms / 1000, A.duration); } catch { /* abaikan */ }
  };
  window.mixlyShuffle = () => {
    try { q.shuffle = !q.shuffle; q.nx = null; refreshUi(); } catch { /* abaikan */ }
  };
  window.mixlyLike = () => {
    try { toggleLike(cur()); } catch { /* abaikan */ }
  };

  let last = "";
  let sentPos = 0;   // posisi (ms) saat terakhir kirim
  let sentAt = 0;    // jam (ms) saat terakhir kirim
  let sentPlaying = false;

  setInterval(() => {
    try {
      const s = typeof cur === "function" ? cur() : null;
      if (!s || typeof A === "undefined") return;
      const playing = !A.paused && !A.ended;
      const dur = isFinite(A.duration) && A.duration > 0 ? A.duration : (s.dur || 0);
      const pos = Math.round((A.currentTime || 0) * 1000);
      const shuffle = !!(typeof q !== "undefined" && q.shuffle);
      const liked = typeof isLiked === "function" && !s.local && isLiked(s.id);

      // Posisi yang diperkirakan sistem. Kalau jauh dari posisi asli, berarti ada geser (seek).
      const now = Date.now();
      const expected = sentPlaying ? sentPos + (now - sentAt) : sentPos;
      const jumped = Math.abs(pos - expected) > 1500;

      const key = [s.id, playing, shuffle, liked, Math.round(dur)].join("|");
      if (key === last && !jumped) return;
      last = key;
      sentPos = pos; sentAt = now; sentPlaying = playing;

      const a = window.Android;
      if (typeof a.stateMedia === "function") {
        a.stateMedia(String(s.title || ""), String(s.artist || ""), playing, String(s.cover || ""), pos, Math.round(dur * 1000), shuffle, liked);
      } else if (typeof a.stateFull === "function") {
        a.stateFull(String(s.title || ""), String(s.artist || ""), playing, String(s.cover || ""), pos, Math.round(dur * 1000));
      } else {
        a.state(String(s.title || ""), String(s.artist || ""), playing);
      }
    } catch { /* abaikan */ }
  }, 700);

  // ---- lirik untuk Dynamic Island ----
  // Island butuh baris lirik walau layar penuh tertutup. Ambil sendiri dari LRCLIB
  // (pakai cache lyrCache yang sama dengan layar penuh) dan kirim baris yang sedang jalan.
  let lyId = "", lyLines = null, lyBusy = "", lyIdx = -2, lyNeed = false, lyNeedAt = 0;
  setInterval(() => {
    try {
      const a = window.Android;
      if (typeof a.islandNeedsLyric !== "function") return;
      const now = Date.now();
      if (now - lyNeedAt > 3000) { lyNeed = a.islandNeedsLyric(); lyNeedAt = now; }
      if (!lyNeed) { if (lyIdx !== -2) { lyIdx = -2; a.islandLyric(""); } return; }
      const s = typeof cur === "function" ? cur() : null;
      if (!s || s.local || typeof A === "undefined") return;
      if (lyId !== s.id) { lyId = s.id; lyLines = null; lyIdx = -2; a.islandLyric(""); }
      if (!lyLines) {
        const hit = typeof lyrCache !== "undefined" ? lyrCache.get(s.id) : null;
        if (hit) { lyLines = hit.state === "ok" && hit.synced ? hit.lines : []; }
        else if (lyBusy !== s.id && isFinite(A.duration) && A.duration > 0) {
          lyBusy = s.id;
          const id = s.id;
          api.lyrics(s, s.src ? s.dur : A.duration).then((r) => {
            let res = { state: "none", lines: [], synced: false };
            if (r && r.synced) { const lines = parseLrc(r.synced); if (lines.length) res = { state: "ok", lines, synced: true }; }
            else if (r && r.plain) res = { state: "ok", synced: false, lines: r.plain.split(/\r?\n/).map((text) => ({ t: 0, text: text.trim() })) };
            if (typeof lyrCache !== "undefined") lyrCache.set(id, res);
            if (lyId === id) lyLines = res.state === "ok" && res.synced ? res.lines : [];
          }).catch(() => { if (lyId === id) lyLines = []; });
        }
        return;
      }
      if (!lyLines.length) return;
      const t = A.currentTime + 0.25;
      let lo = 0, hi = lyLines.length - 1, i = -1;
      while (lo <= hi) { const mid = (lo + hi) >> 1; if (lyLines[mid].t <= t) { i = mid; lo = mid + 1; } else hi = mid - 1; }
      if (i === lyIdx) return;
      lyIdx = i;
      a.islandLyric(i >= 0 ? String(lyLines[i].text || "") : "");
    } catch { /* abaikan */ }
  }, 500);
})();
