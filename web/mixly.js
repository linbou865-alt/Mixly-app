"use strict";
/* Mixly - UI RustMusic, mesin web.
   Sumber musik: YouTube Music (di app Android), Audius (lagu penuh), iTunes Search (preview 30 detik). Lirik: LRCLIB.
   Fokus: waktu dari klik sampai suara pertama keluar (TTFA), lewat pool audio + preload. */
const APP = "mixly";
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const errMsg = (e) => (e && e.message ? e.message : String(e));

/* ---------- helpers ---------- */
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const icon = (n, fill = false) => `<svg class="i${fill ? " on" : ""}"><use href="#i-${n}"/></svg>`;
const pad = (n) => String(n).padStart(2, "0");
const fmt = (sec) => (isFinite(sec) && sec > 0 ? `${Math.floor(sec / 60)}:${pad(Math.floor(sec % 60))}` : "0:00");
const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const phStyle = (t) => { const h = hash(t) % 360; return `--h1:hsl(${h} 55% 52%);--h2:hsl(${(h + 40) % 360} 50% 26%)`; };
const art = (s) => s.cover
  ? `<img src="${esc(s.cover)}" alt="" loading="lazy" data-t="${esc(s.title)}">`
  : `<span class="ph" style="${phStyle(s.title)}"></span>`;
// A cover that fails to load becomes a gradient placeholder.
document.addEventListener("error", (e) => {
  const im = e.target;
  if (im.tagName !== "IMG" || !im.dataset.t) return;
  const ph = document.createElement("span");
  ph.className = "ph";
  ph.style.cssText = phStyle(im.dataset.t);
  im.replaceWith(ph);
}, true);

let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 3200);
}

/* ---------- store ---------- */
const KEY = "mixly:v1";
const defaults = () => ({ liked: [], history: [], plays: {}, days: [], theme: "auto", eq: { on: false, gains: Array(10).fill(0) }, volume: 0.8, playlists: [], source: window.Android ? "ytm" : "audius", prefs: { hover: true, next: true, top: true }, stats: [] });
let S = (() => { try { return Object.assign(defaults(), JSON.parse(localStorage.getItem(KEY)) || {}); } catch { return defaults(); } })();
// Sekali saja: di app Android, pindahkan pengguna lama ke YouTube Music. Setelah itu pilihan mereka dihormati.
if (window.Android && !S.ytmMigrated) { S.ytmMigrated = true; S.source = "ytm"; }
if (!window.Android && S.source === "ytm") S.source = "audius";
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* storage off */ } };
const mini = (s) => ({ id: s.id, title: s.title, artist: s.artist, cover: s.cover, artistId: s.artistId, albumId: s.albumId, album: s.album, src: s.src, dur: s.dur });
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function noteHistory(s) {
  if (s.local || S.pauseHist) return;
  const m = mini(s);
  if (!S.history.length || S.history[0].s.id !== m.id) S.history.unshift({ s: m, at: Date.now() });
  S.history = S.history.slice(0, 300);
  const p = S.plays[m.id] || (S.plays[m.id] = { s: m, n: 0 });
  p.n++;
  const k = dayKey(new Date());
  if (!S.days.includes(k)) S.days.push(k);
  S.days = S.days.slice(-400);
  save();
}
function streak() {
  const set = new Set(S.days);
  const d = new Date();
  const today = set.has(dayKey(d));
  if (!today) d.setDate(d.getDate() - 1);
  let n = 0;
  while (set.has(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
  return { n, today };
}
const recent = (n) => { const seen = new Set(); const out = []; for (const h of S.history) if (!seen.has(h.s.id)) { seen.add(h.s.id); out.push(h.s); if (out.length >= n) break; } return out; };
const topPlayed = (n) => Object.values(S.plays).sort((a, b) => b.n - a.n).slice(0, n).map((p) => p.s);
function topArtists(n) {
  const by = new Map();
  for (const p of Object.values(S.plays)) {
    const a = by.get(p.s.artist) || { name: p.s.artist, n: 0, best: p.s, bestN: 0 };
    a.n += p.n;
    if (p.n > a.bestN) { a.best = p.s; a.bestN = p.n; }
    by.set(p.s.artist, a);
  }
  return [...by.values()].sort((a, b) => b.n - a.n).slice(0, n);
}
const isLiked = (id) => S.liked.some((s) => s.id === id);
function toggleLike(s) {
  if (!s) return;
  if (s.local) return toast("File dari Perangkat tidak bisa disukai.");
  if (isLiked(s.id)) S.liked = S.liked.filter((x) => x.id !== s.id);
  else S.liked.unshift(mini(s));
  save();
  refreshUi();
  if (["koleksi", "pustaka", "kamu"].includes(route.name)) rerender();
}

/* ---------- dialog nama (playlist) ---------- */
function askName(title, value, okLabel) {
  return new Promise((resolve) => {
    const box = $("#dlg"), input = $("#dlg-input"), ok = $("#dlg-ok"), cancel = $("#dlg-cancel");
    $("#dlg-title").textContent = title;
    ok.textContent = okLabel;
    input.value = value;
    box.hidden = false;
    input.focus();
    input.select();
    const done = (v) => { box.hidden = true; ok.onclick = cancel.onclick = input.onkeydown = box.onclick = null; resolve(v); };
    ok.onclick = () => { const v = input.value.trim(); if (v) done(v); else input.focus(); };
    cancel.onclick = () => done(null);
    box.onclick = (e) => { if (e.target === box) done(null); };
    input.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") ok.onclick(); else if (e.key === "Escape") done(null); };
  });
}

/* ---------- playlist buatan sendiri ---------- */
const plById = (id) => S.playlists.find((p) => p.id === id);
const plOfRoute = () => (route.name === "koleksi" && String(route.arg).startsWith("pl:") ? plById(String(route.arg).slice(3)) : null);
const newPlId = () => "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
function refreshAfterLibChange() {
  renderSideLib();
  if (["koleksi", "pustaka", "kamu"].includes(route.name)) rerender();
}
function createPlaylist(name, list = []) {
  const p = { id: newPlId(), name: name.trim().slice(0, 60) || "Playlist baru", songs: [], at: Date.now() };
  list.forEach((s) => { if (s && !s.local && !p.songs.some((x) => x.id === s.id)) p.songs.push(mini(s)); });
  S.playlists.unshift(p);
  save();
  return p;
}
function addToPlaylist(p, s) {
  if (s.local) return toast("File dari Perangkat tidak bisa masuk playlist.");
  if (p.songs.some((x) => x.id === s.id)) return toast("Sudah ada di “" + p.name + "”.");
  p.songs.push(mini(s));
  save();
  toast("Ditambahkan ke “" + p.name + "”.");
  refreshAfterLibChange();
}
function removeFromPlaylist(p, id) {
  p.songs = p.songs.filter((x) => x.id !== id);
  save();
  toast("Dihapus dari “" + p.name + "”.");
  refreshAfterLibChange();
}

/* ---------- sumber musik: Audius, iTunes, LRCLIB ---------- */
/* YouTube Music. Kode Kotlin di app yang mencegat fetch("/yt/...") dan bicara ke YouTube (tanpa CORS). */
async function ytGet(path, params) {
  const r = await fetch("/yt/" + path + "?" + new URLSearchParams(params));
  let j = null;
  try { j = await r.json(); } catch { /* bukan JSON */ }
  if (!r.ok) throw new Error((j && j.error) || "YouTube HTTP " + r.status);
  return j;
}
const YT = {
  tracks: (q) => ytGet("tracks", { q }),
  entries: (q, kind) => ytGet("entries", { q, kind }),
  browse: (kind, id) => ytGet("browse", { kind, id }),
  stream: (videoId) => "/yt/stream/" + videoId,
};
const AUDIUS_FALLBACK = "https://discoveryprovider.audius.co";
let hostP = null;
function audiusHost() {
  if (!hostP) {
    hostP = fetch("https://api.audius.co", { signal: AbortSignal.timeout(2500) })
      .then((r) => r.json())
      .then((j) => (Array.isArray(j.data) && j.data.length ? j.data[Math.floor(Math.random() * j.data.length)] : AUDIUS_FALLBACK))
      .catch(() => AUDIUS_FALLBACK);
  }
  return hostP;
}
async function jget(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}
async function aget(path, params = {}) {
  const host = await audiusHost();
  const qs = new URLSearchParams({ ...params, app_name: APP });
  return (await jget(`${host}/v1${path}?${qs}`)).data;
}
const itunes = async (params) => (await jget("https://itunes.apple.com/" + params)).results || [];
const bigArt = (u) => (u || "").replace("100x100", "400x400");
const aCover = (a) => (a && (a["480x480"] || a["150x150"] || a["1000x1000"])) || "";

const mapA = (t) => ({ id: "a" + t.id, title: t.title, artist: (t.user && t.user.name) || "", cover: aCover(t.artwork), artistId: t.user ? "a:" + t.user.id : undefined, dur: t.duration });
const mapI = (t) => ({
  id: "i" + t.trackId, title: t.trackName, artist: t.artistName, cover: bigArt(t.artworkUrl100),
  artistId: t.artistId ? "i:" + t.artistId : undefined, albumId: t.collectionId ? "i:" + t.collectionId : undefined,
  album: t.collectionName, src: t.previewUrl, dur: Math.round((t.trackTimeMillis || 30000) / 1000),
});
const okA = (t) => t.is_streamable !== false;
const okI = (t) => t.previewUrl && (t.kind === "song" || t.wrapperType === "track");

const api = {
  async tracks(q) {
    if (S.source === "ytm") return YT.tracks(q);
    if (S.source === "itunes") return (await itunes("search?media=music&entity=song&limit=30&term=" + encodeURIComponent(q || "top hits"))).filter(okI).map(mapI);
    const d = q ? await aget("/tracks/search", { query: q, limit: 30 }) : await aget("/tracks/trending", { limit: 30 });
    return (d || []).filter(okA).map(mapA);
  },
  async entries(q, kind) {
    if (S.source === "ytm") return YT.entries(q, kind);
    if (S.source === "itunes") {
      if (kind === "art") return (await itunes("search?media=music&entity=musicArtist&limit=20&term=" + encodeURIComponent(q))).map((e) => ({ id: "i:" + e.artistId, title: e.artistName, subtitle: e.primaryGenreName || "Artis", cover: "" }));
      return (await itunes("search?media=music&entity=album&limit=20&term=" + encodeURIComponent(q))).map((e) => ({ id: "i:" + e.collectionId, title: e.collectionName, subtitle: e.artistName, cover: bigArt(e.artworkUrl100) }));
    }
    if (kind === "art") return ((await aget("/users/search", { query: q, limit: 20 })) || []).map((u) => ({ id: "a:" + u.id, title: u.name, subtitle: `${u.follower_count || 0} pengikut`, cover: aCover(u.profile_picture) }));
    return ((await aget("/playlists/search", { query: q, limit: 20 })) || []).map((p) => ({ id: "a:" + p.id, title: p.playlist_name, subtitle: (p.user && p.user.name) || "Album", cover: aCover(p.artwork) }));
  },
  async browse(kind, id) {
    const [src, raw] = [id.slice(0, 1), id.slice(2)];
    if (src === "y") return YT.browse(kind, raw);
    if (src === "i") {
      if (kind === "artis") {
        const [songs, albums] = await Promise.all([itunes(`lookup?id=${raw}&entity=song&limit=30`), itunes(`lookup?id=${raw}&entity=album&limit=20`)]);
        const a = songs.find((x) => x.wrapperType === "artist") || {};
        const list = songs.filter(okI).map(mapI);
        const items = albums.filter((x) => x.wrapperType === "collection").map((x) => ({ id: "i:" + x.collectionId, title: x.collectionName, subtitle: x.releaseDate ? x.releaseDate.slice(0, 4) : "Album", cover: bigArt(x.artworkUrl100) }));
        return { title: a.artistName, subtitle: a.primaryGenreName || "Artis", cover: (list[0] && list[0].cover) || "", songs: list, sections: items.length ? [{ kind: "album", title: "Album", items }] : [] };
      }
      const r = await itunes(`lookup?id=${raw}&entity=song`);
      const c = r.find((x) => x.wrapperType === "collection") || {};
      const list = r.filter(okI).map(mapI);
      return { title: c.collectionName, artist: c.artistName, subtitle: c.releaseDate ? c.releaseDate.slice(0, 4) : "", cover: bigArt(c.artworkUrl100), songs: list, sections: [] };
    }
    if (kind === "artis") {
      const [u, t] = await Promise.all([aget("/users/" + raw), aget(`/users/${raw}/tracks`, { limit: 50, sort: "plays" })]);
      return { title: u.name, subtitle: `${u.follower_count || 0} pengikut`, cover: aCover(u.profile_picture), songs: (t || []).filter(okA).map(mapA), sections: [] };
    }
    const [p, t] = await Promise.all([aget("/playlists/" + raw), aget(`/playlists/${raw}/tracks`)]);
    const pl = (Array.isArray(p) ? p[0] : p) || {};
    return { title: pl.playlist_name, artist: pl.user && pl.user.name, subtitle: pl.is_album ? "Album" : "Playlist", cover: aCover(pl.artwork), songs: (t || []).filter(okA).map(mapA), sections: [] };
  },
  async lyrics(s, dur) {
    // Di app Android: pakai endpoint native multi-sumber (YT Music/LRCLIB/KuGou/Genius).
    if (window.Android) {
      const q = new URLSearchParams({ title: s.title || "", artist: s.artist || "" });
      if (dur > 0) q.set("duration", String(Math.round(dur)));
      if (s && s.id && !s.local) q.set("videoId", s.id);
      try {
        const r = await fetch("/yt/lyrics?" + q);
        const j = await r.json().catch(() => null);
        if (j && j.found && Array.isArray(j.lines) && j.lines.length) {
          return { lines: j.lines.map((l) => ({ t: (+l.t || 0) / 1000, text: String(l.text || "") })), synced: !!j.synced, source: j.source || "" };
        }
      } catch { /* fallback ke LRCLIB web */ }
    }
    const q = new URLSearchParams({ track_name: s.title, artist_name: s.artist });
    if (dur > 0) q.set("duration", Math.round(dur));
    try {
      const r = await fetch("https://lrclib.net/api/get?" + q);
      if (r.ok) { const j = await r.json(); if (j.syncedLyrics || j.plainLyrics) return { synced: j.syncedLyrics, plain: j.plainLyrics, source: "LRCLIB" }; }
    } catch { /* coba pencarian */ }
    const r = await fetch("https://lrclib.net/api/search?q=" + encodeURIComponent(`${s.artist} ${s.title}`));
    if (!r.ok) return null;
    const arr = await r.json();
    const hit = arr.find((x) => x.syncedLyrics) || arr.find((x) => x.plainLyrics);
    return hit ? { synced: hit.syncedLyrics, plain: hit.plainLyrics, source: "LRCLIB" } : null;
  },
};
async function resolveUrl(s) {
  if (s.local) return s.url;
  if (s.src) return s.src;
  if (String(s.id)[0] === "y") return YT.stream(String(s.id).slice(1));
  if (String(s.id)[0] === "a") return `${await audiusHost()}/v1/tracks/${String(s.id).slice(1)}/stream?app_name=${APP}`;
  throw new Error("Sumber lagu tidak dikenal");
}
async function downloadSong(s) {
  if (!s || s.local) return;
  toast("Mengunduh: " + s.title);
  let url = "";
  try {
    url = await resolveUrl(s);
    const r = await fetch(url);
    if (!r.ok) throw new Error("HTTP " + r.status);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(await r.blob());
    a.download = `${s.artist} - ${s.title}`.replace(/[\\/:*?"<>|]/g, "") + (s.src || String(s.id)[0] === "y" ? ".m4a" : ".mp3");
    document.body.append(a); a.click(); a.remove();
    S.downloaded = [mini(s), ...(S.downloaded || []).filter((x) => x.id !== s.id)].slice(0, 300); save();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (e) {
    if (url) window.open(url, "_blank", "noopener");
    else toast("Unduh gagal: " + errMsg(e));
  }
}

/* ---------- song registry ---------- */
const songs = new Map();
const lists = new Map();
let listSeq = 0;
function listKey(arr) {
  arr.forEach((s) => songs.set(s.id, s));
  const k = "l" + ++listSeq;
  lists.set(k, arr);
  if (lists.size > 80) lists.delete(lists.keys().next().value);
  return k;
}
const deviceSongs = [];

/* ---------- player: pool audio + preload ---------- */
const pool = new Map();   // id lagu -> <audio> yang sudah dimuat
const MAX_POOL = 8;
const localEl = new Audio();
let A = localEl;
const q = { list: [], i: -1, nx: null, shuffle: false, repeat: "off" };
let loadTok = 0;
let dragging = false;
let muted = false;
const cur = () => q.list[q.i];

function bindAudio(el) {
  el.addEventListener("timeupdate", () => { if (el === A) updateTime(); });
  el.addEventListener("durationchange", () => { if (el === A) updateTime(); });
  el.addEventListener("play", () => { if (el === A) { refreshUi(); startLyricAnim(); } });
  el.addEventListener("pause", () => { if (el === A) { refreshUi(); stopLyricAnim(); paintLyricProgress(); } });
  el.addEventListener("playing", () => {
    if (el._t0 != null) {
      const ms = Math.round(performance.now() - el._t0);
      el._t0 = null;
      recordStat({ title: el._s ? el._s.title : "", ms, warm: !!el._warm, at: Date.now() });
    }
    if (el === A) { refreshUi(); startLyricAnim(); }
  });
  el.addEventListener("ended", () => { if (el !== A) return; if (q.repeat === "one") { A.currentTime = 0; A.play(); } else step(1); });
  el.addEventListener("error", () => {
    if (el._s) pool.delete(el._s.id);
    if (el !== A || !el.src) return;
    el._t0 = null;
    toast("Gagal putar: " + (el._s ? el._s.title : "audio"));
    if (el._s) setTimeout(() => { if (el === A) step(1); }, 600);
  });
}
bindAudio(localEl);

function makeAudio(s) {
  const a = new Audio();
  a.preload = "auto";
  a._s = s;
  a.volume = S.volume;
  a.muted = muted;
  a.playbackRate = S.rate || 1; a.preservesPitch = true;
  bindAudio(a);
  a._ready = resolveUrl(s).then((u) => { if (!a._dead) { a.src = u; a.load(); } });
  a._ready.catch(() => {});
  return a;
}
function getAudio(s) {
  let a = pool.get(s.id);
  if (a) { pool.delete(s.id); pool.set(s.id, a); return a; }
  a = makeAudio(s);
  pool.set(s.id, a);
  while (pool.size > MAX_POOL) {
    let dropped = false;
    for (const [k, v] of pool) {
      if (v !== A) { pool.delete(k); v._dead = true; v.removeAttribute("src"); v.load(); dropped = true; break; }
    }
    if (!dropped) break;
  }
  return a;
}
// Siapkan lagu diam-diam supaya klik berikutnya langsung bunyi.
function warm(s) { if (s && !s.local && !pool.has(s.id)) getAudio(s); }

async function loadCurrent() {
  const s = cur();
  if (!s) return;
  const tok = ++loadTok;
  const t0 = performance.now();            // mulai ukur tepat saat klik
  let el;
  if (s.local) { el = localEl; if (el.src !== s.url) el.src = s.url; }
  else { const was = pool.has(s.id); el = getAudio(s); el._warm = was; el._t0 = t0; }
  if (A !== el) { A.pause(); A._t0 = null; }
  A = el;
  playingId = "";
  refreshUi();
  try {
    if (!s.local) await el._ready;
    if (tok !== loadTok) return;
    el.volume = S.volume;
    el.muted = muted;
    if (s.local) ensureEq();
    try { if (el.currentTime > 0) el.currentTime = 0; } catch { /* belum siap */ }
    playingId = s.id;
    await el.play();
    if (tok !== loadTok) return;
    noteHistory(s);
    refreshUi();
    prefetchNext();
  } catch (e) {
    if (tok !== loadTok || (e && e.name === "AbortError")) return;
    el._t0 = null;
    toast("Gagal putar: " + errMsg(e));
    refreshUi();
  }
}
function prefetchNext() {
  if (!S.prefs.next) return;
  let j;
  if (q.shuffle) {
    if (q.list.length < 2) return;
    j = pickShuffle();
  } else {
    j = q.i + 1;
    if (j >= q.list.length) { if (q.repeat === "all") j = 0; else return; }
  }
  warm(q.list[j]);
}
// Lagu acak berikutnya dipilih lebih awal, supaya bisa disiapkan dulu.
function pickShuffle() {
  if (q.nx == null || q.nx === q.i || q.nx >= q.list.length) {
    do { q.nx = Math.floor(Math.random() * q.list.length); } while (q.nx === q.i);
  }
  return q.nx;
}
// Kursor di atas lagu, atau jari/mouse turun: preload. Tunggu sebentar supaya lewat sekilas tidak ikut.
let hoverT = 0, hoverId = "";
const playEl = (e) => e.target.closest && e.target.closest('[data-act="play"][data-id]');
document.addEventListener("mouseover", (e) => {
  const el = playEl(e);
  const id = el ? el.dataset.id : "";
  if (id === hoverId) return;
  hoverId = id;
  clearTimeout(hoverT);
  if (!id || !S.prefs.hover) return;
  hoverT = setTimeout(() => { const s = songs.get(id); if (s) warm(s); }, 60);
});
document.addEventListener("pointerdown", (e) => { const el = playEl(e); if (el) { const s = songs.get(el.dataset.id); if (s) warm(s); } });
document.addEventListener("focusin", (e) => { if (!S.prefs.hover) return; const el = playEl(e); if (el) { const s = songs.get(el.dataset.id); if (s) warm(s); } });
function warmTop(list) { if (S.prefs.top) list.slice(0, 2).forEach(warm); }

function playQueue(list, i) {
  q.list = list.slice();
  q.i = i;
  q.nx = null;
  q.list.forEach((s) => songs.set(s.id, s));
  loadCurrent();
}
function step(dir) {
  if (!q.list.length) return;
  if (q.shuffle && q.list.length > 1) {
    q.i = pickShuffle();
    q.nx = null;
  } else {
    let j = q.i + dir;
    if (j >= q.list.length) { if (q.repeat === "all") j = 0; else return stopAtEnd(); }
    if (j < 0) j = dir < 0 && A.currentTime > 3 ? q.i : Math.max(0, j);
    q.i = j;
  }
  loadCurrent();
}
function stopAtEnd() { A.pause(); A.currentTime = 0; refreshUi(); }
function toggle() {
  if (!cur()) return toast("Pilih lagu dulu.");
  if (A.paused || A.ended) { if (!A.src) loadCurrent(); else A.play().catch((e) => toast("Gagal putar: " + errMsg(e))); } else A.pause();
}
const fillRange = (el) => el.style.setProperty("--p", ((el.value - el.min) / (el.max - el.min)) * 100 + "%");
const seeks = () => $$("#seek, #fseek");
function updateTime() {
  const ok = isFinite(A.duration) && A.duration > 0;
  $("#f-now").textContent = fmt(A.currentTime);
  $("#f-all").textContent = ok ? "-" + fmt(A.duration - A.currentTime) : "-0:00";
  if (!dragging && ok) seeks().forEach((el) => (el.value = Math.round((A.currentTime / A.duration) * 1000)));
  seeks().forEach(fillRange);
  ensureLyrics();
  if (fullTab === "lirik") { syncLyrics(); paintLyricProgress(); } else syncLyrics();
}
seeks().forEach((el) => {
  el.addEventListener("input", (e) => {
    dragging = true;
    seeks().forEach((o) => { o.value = e.target.value; fillRange(o); });
    if (isFinite(A.duration)) { const t = (e.target.value / 1000) * A.duration; $("#f-now").textContent = fmt(t); $("#f-all").textContent = "-" + fmt(A.duration - t); }
  });
  el.addEventListener("change", (e) => {
    if (isFinite(A.duration)) A.currentTime = (e.target.value / 1000) * A.duration;
    dragging = false;
  });
});
function applyRate() { const r = S.rate || 1; [localEl, ...pool.values()].forEach((a) => { a.playbackRate = r; a.preservesPitch = true; }); }
function applyVolume() {
  localEl.volume = S.volume; localEl.muted = muted;
  pool.forEach((a) => { a.volume = S.volume; a.muted = muted; });
  const v = muted ? 0 : Math.round(S.volume * 100);
  $$("#vol, #fvol").forEach((el) => { el.value = v; fillRange(el); });
  $$("#mute, #f-mute").forEach((b) => { b.innerHTML = icon(v === 0 ? "mute" : "volume"); });
}
$$("#vol, #fvol").forEach((el) => el.addEventListener("input", (e) => { S.volume = e.target.value / 100; muted = S.volume === 0; applyVolume(); save(); }));
$$("#mute, #f-mute").forEach((b) => (b.onclick = () => { muted = !muted; applyVolume(); }));
$$("#toggle, #f-toggle").forEach((b) => (b.onclick = toggle));
$$("#next, #f-next").forEach((b) => (b.onclick = () => step(1)));
$$("#prev, #f-prev").forEach((b) => (b.onclick = () => step(-1)));
$$("#shuffle, #f-shuffle").forEach((b) => (b.onclick = () => { q.shuffle = !q.shuffle; q.nx = null; refreshUi(); }));
$$("#repeat, #f-repeat").forEach((b) => (b.onclick = () => { q.repeat = { off: "all", all: "one", one: "off" }[q.repeat]; refreshUi(); }));
$$("#bar-like, #f-like").forEach((b) => (b.onclick = () => toggleLike(cur())));

function refreshUi() {
  const s = cur();
  const hasSong = !!s;
  const playing = hasSong && !A.paused && !A.ended;
  document.body.classList.toggle("has-player", hasSong);
  const bar = $("#bar");
  bar.hidden = !hasSong;
  bar.setAttribute("aria-hidden", String(!hasSong));
  const pi = `<svg class="i fill"><use href="#i-${playing ? "pause" : "play"}"/></svg>`;
  $("#toggle").innerHTML = pi;
  $("#f-toggle").innerHTML = pi;
  $("#bar-title").textContent = s ? s.title : "Belum ada lagu";
  $("#bar-artist").textContent = s ? s.artist : "Pilih lagu untuk mulai";
  const c = $("#bar-cover"), ph = $("#bar-ph");
  if (s && s.cover) { c.src = s.cover; c.hidden = false; ph.hidden = true; }
  else { c.hidden = true; ph.hidden = false; ph.style.cssText = phStyle(s ? s.title : "x"); }
  const lk = hasSong && isLiked(s.id);
  $$("#bar-like, #f-like").forEach((b) => { b.innerHTML = icon("heart", lk); b.classList.toggle("on", lk); });
  $$("#shuffle, #f-shuffle").forEach((b) => b.classList.toggle("on", q.shuffle));
  $$("#repeat, #f-repeat").forEach((r) => {
    r.classList.toggle("on", q.repeat !== "off");
    r.title = { off: "Ulang: mati", all: "Ulang semua", one: "Ulang satu lagu" }[q.repeat];
    r.innerHTML = icon("repeat") + (q.repeat === "one" ? '<b class="one">1</b>' : "");
  });
  $$(".row[data-id]").forEach((row) => row.classList.toggle("cur", !!s && row.dataset.id === s.id));
  $$(".bcr[data-sid], .bc-card[data-sid], .bc-pick[data-sid]").forEach((el) => { const on = !!s && el.dataset.sid === s.id; el.classList.toggle("cur", on); el.classList.toggle("pl", on && playing); });
  $("#f-artist").classList.toggle("link", !!(s && s.artistId));
  document.title = s ? `${s.title} · Mixly` : "Mixly";
  if (!$("#panel").hidden) renderPanel();
  if (!$("#full").hidden && hasSong) renderFull();
  if (!hasSong && !$("#full").hidden) openFull(false);
  updateBackdrop();
  if ("mediaSession" in navigator && s) {
    try { navigator.mediaSession.metadata = new MediaMetadata({ title: s.title, artist: s.artist, artwork: s.cover ? [{ src: s.cover }] : [] }); } catch { /* ignore */ }
  }
}
if ("mediaSession" in navigator) {
  const ms = navigator.mediaSession;
  try {
    ms.setActionHandler("play", toggle);
    ms.setActionHandler("pause", toggle);
    ms.setActionHandler("nexttrack", () => step(1));
    ms.setActionHandler("previoustrack", () => step(-1));
  } catch { /* ignore */ }
}
$("#f-artist").onclick = () => { const s = cur(); if (s && s.artistId) { openFull(false); openArtist(s); } };

/* ---------- statistik kecepatan ---------- */
function recordStat(s) {
  S.stats.unshift(s);
  S.stats = S.stats.slice(0, 50);
  save();
  if (route.name === "kecepatan") rerender();
}
const avgMs = (arr) => (arr.length ? Math.round(arr.reduce((x, y) => x + y.ms, 0) / arr.length) : null);

/* ---------- equalizer (Web Audio, file perangkat saja) ---------- */
const BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const BAND_LABEL = ["31", "62", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"];
const PRESETS = {
  Datar: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  Bass: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  Vokal: [-2, -2, -1, 1, 3, 3, 2, 0, -1, -2],
  Treble: [0, 0, 0, 0, 0, 1, 3, 4, 5, 6],
  Rock: [5, 4, 2, 0, -1, 0, 2, 3, 4, 4],
};
let eqCtx, eqNodes = [];
function ensureEq() {
  if (!S.eq.on && !eqCtx) return;
  if (!eqCtx) {
    eqCtx = new (window.AudioContext || window.webkitAudioContext)();
    const src = eqCtx.createMediaElementSource(localEl);
    eqNodes = BANDS.map((f, i) => {
      const b = eqCtx.createBiquadFilter();
      b.type = i === 0 ? "lowshelf" : i === 9 ? "highshelf" : "peaking";
      b.frequency.value = f; b.Q.value = 1.1;
      return b;
    });
    [src, ...eqNodes, eqCtx.destination].reduce((a, b) => (a.connect(b), b));
  }
  applyEq();
  if (eqCtx.state === "suspended") eqCtx.resume();
}
function applyEq() { eqNodes.forEach((n, i) => (n.gain.value = S.eq.on ? S.eq.gains[i] : 0)); }
function eqPath() {
  const pts = S.eq.gains.map((g, i) => [30 + i * (640 / 9), 70 - g * 5.2]);
  return pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
}

/* ---------- views ---------- */
const MOODS = ["Feel good", "Relax", "Sleep", "Sad", "Romance", "Party", "Fokus", "Olahraga", "Perjalanan"];
const search = { query: "", draft: undefined, results: [], tab: "yt", loading: false, error: "", ent: { art: null, alb: null }, entBusy: {}, entErr: {} };
let libTab = (["Semua", "Playlist", "Lagu"].includes(S.libStart) ? S.libStart : "Semua"), libMode = "grid", libQ = "";
let libSort = "added", libRev = false, libFind = false;
const LIB_SORTS = { added: "Tanggal ditambahkan", az: "Abjad A-Z", count: "Jumlah lagu" };
const GENRES = ["Pop", "Dangdut", "Hip Hop", "Rock", "Indie", "Santai", "Semangat", "Galau", "Akustik", "K-Pop", "Jazz", "Koplo", "Fokus", "Tidur"];
const K = { q: "", sort: "default", which: "", key: "" };
const SORTS = ["default", "rev", "title", "artist"];
const SORT_LABEL = { default: "Urutan asli", rev: "Urutan terbalik", title: "Judul A-Z", artist: "Artis A-Z" };

// Trending untuk beranda dan Cari (Audius trending atau iTunes top hits).
const trend = { src: "", state: "idle", list: [] };
function ensureTrending() {
  if (trend.src === S.source && trend.state !== "idle") return;
  trend.src = S.source; trend.state = "load"; trend.list = [];
  const mine = S.source;
  api.tracks("").then((l) => { if (mine !== S.source) return; trend.list = l; trend.state = "ok"; warmTop(l); })
    .catch(() => { if (mine === S.source) trend.state = "err"; })
    .finally(() => { if (mine === S.source && (route.name === "beranda" || route.name === "tangga" || (route.name === "cari" && !search.query))) rerender(); });
}
const trendBlock = (asRows) => {
  ensureTrending();
  if (trend.state === "load") return sec("trend", "Trending") + `<p class="note">Memuat...</p>`;
  if (trend.state === "err") return sec("trend", "Trending") + `<p class="note">Gagal mengambil data. Coba sumber lain di Pengaturan atau cek koneksi.</p>`;
  return trend.list.length ? sec("trend", "Trending") + (asRows ? rows(trend.list, true) : rail(trend.list)) : "";
};

// Koleksi bawaan. Sampul dibuat dari gradasi dan satu ikon, seperti Liked Songs di Liner.
const COLLS = {
  liked: { t: "Disukai", sub: "Lagu yang kamu sukai", ic: "heart", g: ["#7a4dff", "#1a1040"], list: () => S.liked, empty: "Tekan ikon hati pada lagu untuk menyimpannya di sini." },
  top: { t: "Top 50 kamu", sub: "Paling sering kamu putar", ic: "trend", g: ["#ff7a3d", "#3a1608"], list: () => topPlayed(50), empty: "Putar beberapa lagu dulu." },
  cache: { t: "Tersimpan di cache", sub: "Lagu yang pernah diputar", ic: "cloud-check", g: ["#3b82c4", "#0a1c30"], list: () => Object.values(S.plays).map((x) => x.s).filter(Boolean), empty: "Lagu yang sudah kamu putar tersimpan di sini." },
  uploaded: { t: "Diunggah", sub: "Lagu yang kamu unggah", ic: "upload", g: ["#c4893b", "#301c0a"], list: () => S.uploaded || [], empty: "Lagu yang kamu unggah muncul di sini." },
  downloaded: { t: "Diunduh", sub: "Lagu yang kamu unduh", ic: "download", g: ["#2f8f6b", "#0a2a20"], list: () => S.downloaded || [], empty: "Lagu yang kamu unduh muncul di sini." },
  device: { t: "Di ponsel", sub: "File dari ponsel", ic: "db", g: ["#2ec4b6", "#062b2a"], list: () => deviceSongs, empty: "Belum ada file. Pilih file musik dari komputer." },
};
// Koleksi bawaan, atau playlist buatan sendiri (kunci "pl:<id>").
function coll(which) {
  const k = String(which);
  if (k.startsWith("pl:")) {
    const p = plById(k.slice(3));
    if (p) {
      const h = hash(p.name) % 360;
      return { t: p.name, sub: "Playlist kamu", ic: "list", g: [`hsl(${h} 60% 48%)`, `hsl(${(h + 40) % 360} 55% 14%)`], list: () => p.songs, empty: "Playlist masih kosong. Buka menu ⋯ pada lagu, lalu pilih Tambah ke playlist.", pl: p };
    }
  }
  if (k.startsWith("mix:")) {
    const m = HOME.mixes.list[+k.slice(4)];
    if (m) return { t: m.name, sub: m.sub, ic: "shuffle", g: m.g, list: () => m.songs, empty: "Mix ini kosong." };
  }
  return COLLS[k] || COLLS.liked;
}
const plCover = (p) => {
  const cs = [], seen = new Set();
  for (const x of p.songs) { if (x.cover && !seen.has(x.cover)) { seen.add(x.cover); cs.push(x); if (cs.length === 4) break; } }
  if (!cs.length) { const h = hash(p.name) % 360; return genCover([`hsl(${h} 60% 48%)`, `hsl(${(h + 40) % 360} 55% 14%)`], "list"); }
  return `<span class="collage">${Array.from({ length: 4 }, (_, i) => art(cs[i % cs.length])).join("")}</span>`;
};
const genCover = (g, ic) => `<span class="gen" style="--g1:${g[0]};--g2:${g[1]}">${icon(ic, ic === "heart")}</span>`;
const sec = (ic, t) => `<div class="sec">${icon(ic)}<span>${esc(t)}</span></div>`;

function renderSideLib() {
  const ks = ["liked", "top", ...S.playlists.map((p) => "pl:" + p.id)];
  $("#side-lib").innerHTML = ks.map((k) => { const m = coll(k); return `<button class="stile" data-act="go" data-to="koleksi" data-arg="${esc(k)}" data-root="1" title="${esc(m.t)}" aria-label="${esc(m.t)}">${genCover(m.g, m.ic)}</button>`; }).join("");
  $("#side-sep").hidden = !ks.length;
}

function row(s, o) {
  const liked = isLiked(s.id);
  return `<div class="row${cur() && cur().id === s.id ? " cur" : ""}" data-act="play" data-list="${o.key}" data-i="${o.i}" data-id="${esc(s.id)}" data-name="${esc((s.title + " " + s.artist).toLowerCase())}" tabindex="0">
    ${o.n ? `<span class="n">${o.n}</span>` : ""}${art(s)}
    <div class="t"><b>${esc(s.title)}</b><small>${esc(s.artist)}</small></div>
    <span class="dlmark" title="Terunduh">${icon("download")}</span>
    <button class="ibtn x${liked ? " on" : ""}" data-act="like" data-id="${esc(s.id)}" title="Suka">${icon("heart", liked)}</button>
    <button class="ibtn x" data-act="menu" data-id="${esc(s.id)}" title="Lainnya">${icon("more")}</button></div>`;
}
const rowsInner = (arr, key, numbered = false) => arr.map((s, i) => row(s, { key, i, n: numbered ? i + 1 : 0 })).join("");
const rows = (arr, numbered = false) => { const key = listKey(arr); return `<div class="list">${rowsInner(arr, key, numbered)}</div>`; };
function rail(arr) {
  const key = listKey(arr);
  return `<div class="rail">${arr.map((s, i) => `<button class="tile" data-act="play" data-list="${key}" data-i="${i}" data-id="${esc(s.id)}">${art(s)}<b>${esc(s.title)}</b><small>${esc(s.artist)}</small></button>`).join("")}</div>`;
}
const artistAttrs = (name, best) => (best && best.artistId ? `data-act="open-artist" data-id="${esc(best.artistId)}" data-name="${esc(name)}"` : `data-act="search" data-q="${esc(name)}"`);
const collItem = (k) => { const m = coll(k); return { name: m.t, n: m.list().length, sub: `${m.list().length} lagu`, cover: m.pl ? plCover(m.pl) : genCover(m.g, m.ic), attrs: `data-act="go" data-to="koleksi" data-arg="${esc(k)}"` }; };
const impPlItem = () => ({ name: "Impor playlist", sub: "Spotify, Apple Music, CSV, M3U", cover: genCover(["#2f4a3a", "#14161a"], "upload"), attrs: `data-act="pl-import"` });
const newPlItem = () => ({ name: "Playlist baru", sub: "Buat playlist", cover: genCover(["#3a3f4a", "#14161a"], "plus"), attrs: `data-act="pl-new"` });
function openArtist(s) { if (s.artistId) go("artis", { id: s.artistId, name: s.artist }); else doSearch(s.artist); }
async function loadEntries(kind) {
  const query = search.query;
  if (!query || search.ent[kind] || search.entBusy[kind] || search.entErr[kind]) return;
  search.entBusy[kind] = true;
  try {
    const r = await api.entries(query, kind);
    if (query === search.query) search.ent[kind] = r;
  } catch (e) {
    if (query === search.query) search.entErr[kind] = errMsg(e);
  }
  search.entBusy[kind] = false;
  if (route.name === "cari" && query === search.query) rerender();
}
function entriesView(kind) {
  const what = kind === "art" ? "artis" : "album";
  if (!search.query) return `<p class="note">Cari dulu di kolom atas, lalu buka tab ini untuk melihat ${what}.</p>`;
  loadEntries(kind);
  if (search.entErr[kind]) return `<p class="note">Gagal mencari: ${esc(search.entErr[kind])}</p>`;
  const r = search.ent[kind];
  if (!r) return `<p class="note">Mencari...</p>`;
  if (!r.length) return `<p class="note">Tidak ada hasil.</p>`;
  const act = kind === "art" ? "open-artist" : "open-album";
  return `<h2>Hasil untuk “${esc(search.query)}”</h2>` + libItems(r.map((e) => ({ name: e.title, sub: e.subtitle, cover: art(e), attrs: `data-act="${act}" data-id="${esc(e.id)}" data-name="${esc(e.title)}"` })), kind === "art");
}

/* halaman artis dan album */
const pages = new Map();
function loadPage(kind, id) {
  const key = kind + ":" + id;
  let p = pages.get(key);
  if (p) return p;
  p = { state: "load" };
  pages.set(key, p);
  if (pages.size > 30) pages.delete(pages.keys().next().value);
  api.browse(kind, id)
    .then((d) => { p.state = "ok"; p.data = d; warmTop(d.songs); })
    .catch((e) => { p.state = "err"; p.err = errMsg(e); })
    .finally(() => { if (route.name === kind && route.arg && route.arg.id === id) rerender(); });
  return p;
}
const sectionHtml = (sc) => sec(sc.kind === "album" ? "disc" : "users", sc.title) +
  `<div class="rail">${sc.items.map((e) => `<button class="tile${sc.kind === "artist" ? " artist" : ""}" data-act="open-${sc.kind}" data-id="${esc(e.id)}" data-name="${esc(e.title)}">${art(e)}<b>${esc(e.title)}</b><small>${esc(e.subtitle)}</small></button>`).join("")}</div>`;
const pageHead = (kind, arg, what) => `<h1>${esc(arg.name || what)}</h1>` + (loadPage(kind, arg.id).state === "load"
  ? `<p class="note">Memuat...</p>`
  : `<p class="note">Gagal memuat: ${esc(loadPage(kind, arg.id).err)}</p><div class="acts"><button class="btn soft" data-act="page-retry" data-kind="${kind}" data-id="${esc(arg.id)}">Coba lagi</button>${arg.name ? `<button class="btn soft" data-act="search" data-q="${esc(arg.name)}">${icon("search")}Cari “${esc(arg.name)}”</button>` : ""}</div>`);
const heroArt = (d, name, round) => `<div class="art${round ? " round" : ""}">${art({ cover: d.cover, title: name })}</div>`;

const streakCard = () => {
  const { n, today } = streak();
  return `<div class="card streak${today ? " on" : ""}">${icon("flame")}<div><b>${n}</b>hari berturut-turut<br><small>${today ? "Apimu menyala! Putar lagu lagi besok agar tetap menyala." : "Apimu sedang istirahat. Putar satu lagu hari ini agar menyala lagi."}</small></div></div>`;
};
const moodChips = () => `<div class="chips">${MOODS.map((m) => `<button class="chip" data-act="search" data-q="${esc(m)} music">${esc(m)}</button>`).join("")}</div>`;
const item = (ic, title, sub, attrs, off) => `<button class="item${off ? " off" : ""}" ${attrs}>${icon(ic)}<span class="grow">${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ""}</span>${off ? '<small class="muted">Belum tersedia</small>' : icon("chevron")}</button>`;

// Kartu pustaka: kotak (grid) atau daftar, satu bentuk data untuk keduanya.
function libItems(items, round) {
  if (libMode === "list") {
    return `<div class="lrows">${items.map((it) => `<button class="lrow" data-name="${esc(it.name.toLowerCase())}" ${it.attrs}><span class="cv">${it.cover}</span><span class="t"><b>${esc(it.name)}</b><small>${esc(it.sub)}</small></span></button>`).join("")}</div>`;
  }
  return `<div class="grid">${items.map((it) => `<button class="lcard${round ? " round" : ""}" data-name="${esc(it.name.toLowerCase())}" ${it.attrs}><span class="cv">${it.cover}</span><span class="nm">${esc(it.name)}</span><span class="sb">${esc(it.sub)}</span></button>`).join("")}</div>`;
}

function viewList(all) {
  let a = all.slice();
  const f = K.q.trim().toLowerCase();
  if (f) a = a.filter((x) => (x.title + " " + x.artist).toLowerCase().includes(f));
  if (K.sort === "rev") a.reverse();
  else if (K.sort === "title") a.sort((x, y) => x.title.localeCompare(y.title));
  else if (K.sort === "artist") a.sort((x, y) => x.artist.localeCompare(y.artist) || x.title.localeCompare(y.title));
  return a;
}

/* ---------- Beranda: Pilihan untuk kamu, Mix untuk kamu, Rilis baru ---------- */
const HOME = { picks: { state: "idle", key: "", list: [] }, rel: { state: "idle", src: "", list: [] }, mixes: { state: "idle", key: "", list: [] } };
const dayNum = () => Math.floor(Date.now() / 86400000);
// Acak yang sama sepanjang hari, berubah besok.
function shuffleSeed(arr, seed) {
  const a = arr.slice();
  let x = (seed % 233280) + 1;
  for (let i = a.length - 1; i > 0; i--) {
    x = (x * 9301 + 49297) % 233280;
    const j = Math.floor((x / 233280) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const MIX_G = [["#2ec4b6", "#062b2a"], ["#ff7a3d", "#3a1608"], ["#7a4dff", "#1a1040"]];
const MIX_MOODS = ["Feel good", "Relax", "Fokus", "Party", "Romance", "Olahraga"];
// Bahan pencarian: artis yang paling sering diputar, dilengkapi suasana kalau riwayat masih sedikit.
function seedList() {
  const out = topArtists(8).map((a) => a.name).filter(Boolean);
  for (const m of MIX_MOODS) { if (out.length >= 6) break; out.push(m + " music"); }
  return out;
}
// Gabung beberapa daftar lagu bergantian, buang duplikat.
function interleave(lists, max, skip) {
  const out = [], seen = new Set(skip || []);
  for (let i = 0; out.length < max && lists.some((l) => i < l.length); i++) {
    for (const l of lists) {
      const s = l[i];
      if (s && !seen.has(s.id)) { seen.add(s.id); out.push(s); if (out.length >= max) break; }
    }
  }
  return out;
}
const homeRefresh = () => { if (route.name === "beranda" || route.name === "rilis") rerender(); };

function ensurePicks() {
  const P = HOME.picks, key = S.source + ":" + dayNum() + ":" + topArtists(3).map((a) => a.name).join("|");
  if (P.key === key && P.state !== "idle") return;
  P.key = key; P.state = "load"; P.list = [];
  const known = new Set([...recent(40), ...S.liked].map((s) => s.id));
  Promise.allSettled(seedList().slice(0, 3).map((q) => api.tracks(q))).then((rs) => {
    if (P.key !== key) return;
    const lists = rs.filter((r) => r.status === "fulfilled").map((r) => r.value);
    P.list = interleave(lists, 20, known);
    P.state = P.list.length ? "ok" : "err";
    warmTop(P.list);
  }).finally(() => { if (P.key === key) homeRefresh(); });
}

function ensureRel() {
  const R = HOME.rel;
  if (R.src === S.source && R.state !== "idle") return;
  R.src = S.source; R.state = "load"; R.list = [];
  const mine = S.source;
  const get = S.source === "ytm"
    ? ytGet("new", {}).catch(() => api.entries("album baru 2026", "alb"))
    : api.entries("new album 2026", "alb");
  get.then((l) => { if (mine === S.source) { R.list = (l || []).slice(0, 24); R.state = R.list.length ? "ok" : "err"; } })
    .catch(() => { if (mine === S.source) R.state = "err"; })
    .finally(() => { if (mine === S.source) homeRefresh(); });
}

function ensureMixes() {
  const M = HOME.mixes, key = S.source + ":" + dayNum() + ":" + (topArtists(1).length ? "a" : "m");
  if (M.key === key && M.state !== "idle") return;
  M.key = key;
  if (S.mixCache && S.mixCache.key === key && S.mixCache.list && S.mixCache.list.length) { M.state = "ok"; M.list = S.mixCache.list; return; }
  M.state = "load"; M.list = [];
  const pool = shuffleSeed(seedList(), dayNum());
  const groups = [pool.slice(0, 2), pool.slice(2, 4), pool.slice(4, 6)].filter((g) => g.length);
  Promise.all(groups.map(async (g, i) => {
    const rs = await Promise.allSettled(g.map((q) => api.tracks(q)));
    const songs = interleave(rs.filter((r) => r.status === "fulfilled").map((r) => r.value), 25);
    return songs.length ? { name: "Mix " + (i + 1), sub: g.map((q) => q.replace(/ music$/, "")).join(", "), g: MIX_G[i % MIX_G.length], songs } : null;
  })).then((l) => {
    if (M.key !== key) return;
    M.list = l.filter(Boolean);
    M.state = M.list.length ? "ok" : "err";
    if (M.list.length) { S.mixCache = { key, list: M.list }; save(); }
  }).catch(() => { if (M.key === key) M.state = "err"; })
    .finally(() => { if (M.key === key) homeRefresh(); });
}

const picksBlock = () => {
  ensurePicks();
  const P = HOME.picks;
  if (P.state === "load") return sec("play", "Pilihan untuk kamu") + `<p class="note">Memuat...</p>`;
  return P.list.length ? sec("play", "Pilihan untuk kamu") + rail(P.list) : "";
};
const mixBlock = () => {
  ensureMixes();
  const M = HOME.mixes;
  if (M.state === "load") return sec("shuffle", "Mix untuk kamu") + `<p class="note">Memuat...</p>`;
  if (!M.list.length) return "";
  return sec("shuffle", "Mix untuk kamu") + `<div class="rail">${M.list.map((m, i) => `<button class="tile mix" data-act="go" data-to="koleksi" data-arg="mix:${i}">${genCover(m.g, "shuffle")}<b>${esc(m.name)}</b><small>${esc(m.sub)}</small></button>`).join("")}</div>`;
};
const relBlock = () => {
  ensureRel();
  const R = HOME.rel;
  if (R.state === "load") return sec("disc", "Rilis baru") + `<p class="note">Memuat...</p>`;
  return R.list.length ? sectionHtml({ kind: "album", title: "Rilis baru", items: R.list }) : "";
};

/* ---------- Beranda gaya BitChord (HomeScreen.kt) ---------- */
// Judul rak ikut BitChord: locale id memakai "Terbaru", sisanya jatuh ke bahasa Inggris. Ganti di sini kalau mau diterjemah.
const BC_TXT = { picks: "Top Picks for You", made: "Made for You", recents: "Terbaru", again: "Listen again", mood: "Find Your Mood", all: "Show all", mixed: "Mixed for you", fresh: "New releases", trending: "Trending" };
// Find Your Mood: tujuh mood inti BitChord (warna dasar + sorot), dan kata cari yang dipakai Mixly.
const BC_MOODS = [["Energy", "#1ebd38", "#e2f6a2", "Energy"], ["Relax", "#31aff3", "#b4e9ff", "Relax"], ["Feeling Blue", "#253ab2", "#6cc4ff", "Sad"], ["Feel Good", "#f2a900", "#ffe8a0", "Feel good"], ["Focus", "#f28400", "#ffd6a4", "Fokus"], ["Heartbreak", "#ea3520", "#ffa690", "Heartbreak"], ["Love", "#f34ca0", "#ffb8dc", "Romance"]];
const bcBars = '<span class="bc-bars"><i></i><i></i><i></i></span>';
const bcState = (s) => { const c = cur(); const on = !!(c && s && c.id === s.id); return on ? (!A.paused && !A.ended ? " cur pl" : " cur") : ""; };
const bcHead = (t, sub, extra) => `<div class="bc-sh"><div class="tx"><b>${esc(t)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</div>${extra || ""}</div>`;
const bcShelf = (t, sub, cards, extra) => `<section class="bc-shelf">${bcHead(t, sub, extra)}<div class="bc-row">${cards}</div></section>`;
const bcSk = (kind) => `<section class="bc-shelf"><div class="bc-sk line skeleton-shimmer"></div><div class="bc-row">${[0, 1, 2].map(() => `<div class="bc-sk ${kind} skeleton-shimmer"></div>`).join("")}</div></section>`;
const bcPlay = (key, i, s) => `data-act="play" data-list="${key}" data-i="${i}" data-id="${esc(s.id)}" data-sid="${esc(s.id)}"`;
const bcCard = (attrs, cover, t, sub, s) => `<button class="bc-card${bcState(s)}" ${attrs}><span class="bc-art">${cover}${bcBars}</span><b>${esc(t)}</b><small>${esc(sub)}</small></button>`;
const bcSongs = (arr) => { const key = listKey(arr); return arr.map((s, i) => bcCard(bcPlay(key, i, s), art(s), s.title, s.artist, s)).join(""); };
// Recents / Listen again: empat baris per kolom, geser samping (RecentShelf + CompactTrackRow)
function bcRecent(title, sub, arr) {
  const key = listKey(arr), cols = [];
  for (let i = 0; i < arr.length; i += 4) {
    cols.push(arr.slice(i, i + 4).map((s, j) => `<div class="bcr${bcState(s)}" ${bcPlay(key, i + j, s)} tabindex="0"><span class="bc-art">${art(s)}${bcBars}</span><span class="tx"><b>${esc(s.title)}</b><small>${esc(s.artist)}</small></span><button class="bc-more" data-act="menu" data-id="${esc(s.id)}" title="Lainnya" aria-label="Lainnya"><svg class="i"><use href="#i-bc-more"/></svg></button></div>`).join(""));
  }
  return `<section class="bc-shelf">${bcHead(title, sub)}<div class="bc-row rec">${cols.map((c) => `<div class="bc-col">${c}</div>`).join("")}</div></section>`;
}
// Top Picks: kartu 3:4, sampul persegi larut ke blur di bawahnya, teks di kaki kartu (TopPickCard, ReleaseArt)
const bcPick = (s, i, key) => `<button class="bc-pick${bcState(s)}" ${bcPlay(key, i, s)}><span class="blur">${s.cover ? `<img src="${esc(s.cover)}" alt="">` : `<span class="ph" style="${phStyle(s.title)}"></span>`}</span><span class="shade"></span><span class="cv">${art(s)}</span>${bcBars}<span class="cap"><small class="ey">${esc(BC_TXT.made)}</small><b>${esc(s.title)}</b><small class="sb">${esc(s.artist)}</small></span></button>`;
const bcPicks = () => {
  ensurePicks();
  const P = HOME.picks;
  if (P.state === "load") return bcSk("pick");
  if (!P.list.length) return "";
  const l = P.list.slice(0, 10), key = listKey(l);
  return `<section class="bc-shelf">${bcHead(BC_TXT.picks)}<div class="bc-row">${l.map((s, i) => bcPick(s, i, key)).join("")}</div></section>`;
};
const bcMood = () => bcShelf(BC_TXT.mood, "", BC_MOODS.map(([n, base, hi, q]) => `<button class="bc-card bc-mood" data-act="search" data-q="${esc(q)} music" style="--base:${base};--hi:${hi}"><span class="bc-art"><svg class="mk" viewBox="0 0 730 484" aria-hidden="true"><use href="#i-bc-logo"/></svg></span><b>${esc(n)}</b></button>`).join(""), `<button class="bc-all" data-act="go" data-to="cari">${esc(BC_TXT.all)}</button>`);
const bcMixes = () => {
  ensureMixes();
  const M = HOME.mixes;
  if (M.state === "load") return bcSk("card");
  if (!M.list.length) return "";
  return bcShelf(BC_TXT.mixed, "", M.list.map((m, i) => `<button class="bc-card" data-act="go" data-to="koleksi" data-arg="mix:${i}"><span class="bc-art">${genCover(m.g, "shuffle")}</span><b>${esc(m.name)}</b><small>${esc(m.sub)}</small></button>`).join(""));
};
const bcRel = () => {
  ensureRel();
  const R = HOME.rel;
  if (R.state === "load") return bcSk("card");
  if (!R.list.length) return "";
  return bcShelf(BC_TXT.fresh, "", R.list.map((e) => `<button class="bc-card" data-act="open-album" data-id="${esc(e.id)}" data-name="${esc(e.title)}"><span class="bc-art">${art(e)}</span><b>${esc(e.title)}</b><small>${esc(e.subtitle)}</small></button>`).join(""));
};
const bcTrend = () => {
  ensureTrending();
  if (trend.state === "load") return bcSk("card");
  if (trend.state === "err") return `<div class="bc-empty">Gagal mengambil data. Coba sumber lain di Pengaturan atau cek koneksi.</div>`;
  return trend.list.length ? bcShelf(BC_TXT.trending, "", bcSongs(trend.list)) : "";
};

const views = {
  beranda() {
    const rec = recent(20), top = topPlayed(20);
    // Urutan HomeScreen.kt: logo, Top Picks, Recents, Find Your Mood, rak lain.
    let html = `<div class="bc-home"><div class="bc-title"><div class="lg"><svg class="bc-logo" viewBox="0 0 730 484" aria-hidden="true"><use href="#i-bc-logo"/></svg></div></div>`;
    html += bcPicks();
    html += rec.length ? bcRecent(BC_TXT.recents, "", rec) : `<div class="bc-empty">Belum ada riwayat. Pilih lagu dari Trending di bawah atau buka Cari, dan lagu yang kamu putar muncul di sini.</div>`;
    html += bcMood();
    if (top.length) html += bcRecent(BC_TXT.again, "", top);
    html += bcMixes() + bcRel() + bcTrend();
    return html + `</div>`;
  },

  cari() {
    const draft = search.draft !== undefined ? search.draft : search.query;
    let html = `<div class="sbar"><button class="glassbtn" data-act="search-back" title="Kembali">${icon("back")}</button><label class="field big">${icon("search")}<input id="q" type="search" placeholder="Cari lagu, album, artis..." autocomplete="off" spellcheck="false" value="${esc(draft)}"></label></div>`;
    const dev = search.tab === "dev";
    html += `<div class="seg wide"><button class="${dev ? "" : "on"}" data-act="tab" data-tab="yt">YouTube</button><button class="${dev ? "on" : ""}" data-act="tab" data-tab="dev">Ponsel</button></div>`;
    if (dev) {
      return html + `<div class="acts"><button class="btn" data-act="pick-files">${icon("plus")}Pilih file musik</button></div>` +
        (deviceSongs.length ? rows(deviceSongs) : `<p class="note">Pilih file audio dari ponsel. Daftar ini hilang saat app ditutup. File dari Ponsel bisa diputar dengan ekualiser.</p>`);
    }
    if (search.query) {
      const tab = (v, l) => `<button class="${search.tab === v ? "on" : ""}" data-act="tab" data-tab="${v}">${l}</button>`;
      html += `<div class="tabs" style="margin:6px 0 6px">${tab("yt", "Lagu")}${tab("art", "Artis")}${tab("alb", "Album")}</div>`;
      if (search.tab === "art" || search.tab === "alb") return html + entriesView(search.tab);
      html += `<h2>Hasil untuk “${esc(search.query)}”</h2>`;
      if (search.loading) return html + `<p class="note">Mencari...</p>`;
      if (search.error) return html + `<p class="note">Gagal mencari: ${esc(search.error)}</p>`;
      return html + (search.results.length ? rows(search.results) : `<p class="note">Tidak ada hasil.</p>`);
    }
    const hist = S.searchHist || [];
    if (hist.length) {
      html += `<div class="shist">${hist.slice(0, 9).map((q) => `<div class="hrow"><button class="hq" data-act="search" data-hist="1" data-q="${esc(q)}">${icon("history")}<span>${esc(q)}</span></button><button class="ibtn" data-act="hist-del" data-q="${esc(q)}" title="Hapus">${icon("close")}</button><button class="ibtn" data-act="hist-fill" data-q="${esc(q)}" title="Isi ke kolom cari">${icon("arrow-ul")}</button></div>`).join("")}</div>`;
    }
    const rec = recent(10), top = topPlayed(6), arts = topArtists(10);
    if (!rec.length) html += `<p class="note">Ketik nama lagu di kolom cari lalu tekan Enter.</p>` + trendBlock(true);
    if (rec.length) html += sec("history", "Terakhir diputar") + rail(rec);
    if (top.length) html += sec("chart", "Paling sering diputar") + rows(top, true);
    if (arts.length) html += sec("users", "Artis favorit") + `<div class="rail">${arts.map((a) => `<button class="tile artist" ${artistAttrs(a.name, a.best)}>${art(a.best)}<b>${esc(a.name)}</b></button>`).join("")}</div>`;
    html += `<h2>Jelajahi</h2><div class="exgrid"><button data-act="scroll-to" data-target="genres">Mood dan genre</button><button data-act="go" data-to="tangga">Tangga lagu</button><button data-act="go" data-to="rilis">Rilis baru</button></div>`;
    html += `<h2 id="genres">Jelajahi semua</h2><div class="exgrid">${GENRES.map((g) => `<button data-act="search" data-q="${esc(g)} music">${esc(g)}</button>`).join("")}</div>`;
    return html;
  },

  tangga() {
    ensureTrending();
    const head = `<h1>Tangga lagu</h1>`;
    if (trend.state === "load" || trend.state === "idle") return head + `<p class="note">Memuat...</p>`;
    if (trend.state === "err") return head + `<p class="note">Gagal mengambil data. Coba sumber lain di Pengaturan atau cek koneksi.</p>`;
    return head + (trend.list.length ? rows(trend.list, true) : `<p class="note">Belum ada data.</p>`);
  },

  rilis() {
    ensureRel();
    const R = HOME.rel, head = `<h1>Rilis baru</h1>`;
    if (R.state === "load" || R.state === "idle") return head + `<p class="note">Memuat...</p>`;
    if (!R.list.length) return head + `<p class="note">Belum ada data. Coba sumber lain di Pengaturan atau cek koneksi.</p>`;
    return head + libItems(R.list.map((e) => ({ name: e.title, sub: e.subtitle, cover: art(e), attrs: `data-act="open-album" data-id="${esc(e.id)}" data-name="${esc(e.title)}"` })), false);
  },

  pustaka() {
    const tabs = ["Semua", "Playlist", "Lagu", "Album", "Artis", "Podcast"];
    const find = libFind || !!libQ;
    const head = `<h1>Pustaka</h1><div class="libtabs">${tabs.map((t) => `<button class="${libTab === t ? "on" : ""}" data-act="libtab" data-tab="${t}">${t}</button>`).join("")}</div>
      <div class="libbar"><div class="sortchip"><button data-act="lib-sort">${esc(LIB_SORTS[libSort])}${icon("chev-down")}</button><button class="dir${libRev ? " rev" : ""}" data-act="lib-dir" title="Balik urutan">${icon("arrow-down")}</button></div>
      <div class="right"><button class="plainbtn${find ? " on" : ""}" data-act="lib-find" title="Cari di pustaka">${icon("search")}</button><button class="plainbtn" data-act="libmode-toggle" title="Ganti tampilan">${icon(libMode === "grid" ? "grid" : "list")}</button></div></div>
      ${find ? `<label class="field big" style="margin-bottom:16px">${icon("search")}<input id="lq" placeholder="Cari di pustaka" autocomplete="off" spellcheck="false" value="${esc(libQ)}"></label>` : ""}`;
    // urutan: "Tanggal ditambahkan" = terbaru dulu, tombol panah membaliknya
    const sorted = (a) => {
      const x = a.slice();
      if (libSort === "az") x.sort((p, q) => p.name.localeCompare(q.name));
      else if (libSort === "count") x.sort((p, q) => (q.n || 0) - (p.n || 0));
      else x.reverse();
      return libRev ? x.reverse() : x;
    };
    const plItems = () => sorted(S.playlists.map((p) => collItem("pl:" + p.id)));
    if (libTab === "Playlist") return head + libItems(plItems(), false).replace('class="grid"', 'class="grid pgrid"');
    if (libTab === "Podcast") return head + `<p class="note">Belum ada podcast di Pustaka.</p>`;
    if (libTab === "Lagu") {
      if (!S.liked.length) return head + `<p class="note">Belum ada lagu yang disukai.</p>`;
      const l = S.liked.slice();
      if (libSort === "az") l.sort((x, y) => x.title.localeCompare(y.title));
      else if (libSort === "count") l.sort((x, y) => ((S.plays[y.id] || {}).n || 0) - ((S.plays[x.id] || {}).n || 0));
      return head + rows(libRev ? l.reverse() : l);
    }
    if (libTab === "Album") {
      const by = new Map();
      for (const p of Object.values(S.plays)) {
        const s = p.s;
        if (!s.albumId || !s.album) continue;
        const a = by.get(s.albumId) || { name: s.album, n: 0, best: s, id: s.albumId };
        a.n += p.n;
        by.set(s.albumId, a);
      }
      if (!by.size) return head + `<p class="note">Album muncul setelah kamu memutar lagu.</p>`;
      const al = sorted([...by.values()].sort((x, y) => x.n - y.n)).map((a) => ({ name: a.name, n: a.n, sub: a.best.artist || "Album", cover: art(a.best), attrs: `data-act="open-album" data-id="${esc(a.id)}" data-name="${esc(a.name)}"` }));
      return head + libItems(al, false);
    }
    if (libTab === "Artis") {
      const a = topArtists(60);
      if (!a.length) return head + `<p class="note">Artis muncul setelah kamu memutar lagu.</p>`;
      return head + libItems(a.map((x) => ({ name: x.name, sub: `${x.n}x diputar`, cover: art(x.best), attrs: artistAttrs(x.name, x.best) })), true);
    }
    const kol = [["heart", "Disukai", "liked"], ["cloud-off", "Diunduh", "downloaded"], ["cloud-check", "Tersimpan di cache", "cache"], ["db", "Di ponsel", "device"], ["trend", "Top 50 kamu", "top"], ["upload", "Diunggah", "uploaded"]];
    const kolHtml = kol.map(([ic, t, k]) => `<button class="kolrow" data-act="go" data-to="koleksi" data-arg="${k}">${icon(ic)}<span>${t}</span>${icon("chevron")}</button>`).join("");
    const pls = plItems();
    return head + (pls.length ? libItems(pls, false).replace('class="grid"', 'class="grid pgrid"') : "") + `<h2 class="koltitle">Koleksi</h2><div class="kollist">${kolHtml}</div>`;
  },

  koleksi(which) {
    const meta = coll(which);
    const all = meta.list();
    const arr = viewList(all);
    const key = listKey(arr);
    K.which = which; K.key = key;
    heroCover = all[0] && all[0].cover ? all[0].cover : "";
    const sortTip = `Urut: ${SORT_LABEL[K.sort]} (klik untuk ganti)`;
    return `<div class="hero"><div class="art gen" style="--g1:${meta.g[0]};--g2:${meta.g[1]}">${icon(meta.ic, meta.ic === "heart")}</div>
      <div class="body"><h1>${esc(meta.t)}</h1><div class="sub">${esc(meta.sub)}</div>
      <div class="metas"><span class="chip meta">${icon("queue")}${all.length} lagu</span></div>
      <div class="bar"><button class="btn" data-act="playall" data-list="${key}">${icon("play", true)}Putar semua</button>
        <button class="btn sq" data-act="shuffleall" data-list="${key}" title="Acak">${icon("shuffle")}</button>
        ${meta.pl ? `<button class="btn sq" data-act="pl-rename" title="Ganti nama">${icon("edit")}</button><button class="btn sq" data-act="pl-share" title="Bagikan playlist">${icon("share")}</button><button class="btn sq" data-act="pl-export" title="Ekspor CSV">${icon("download")}</button><button class="btn sq" data-act="pl-delete" title="Hapus playlist">${icon("trash")}</button>` : ""}
        <div class="right"><label class="field">${icon("search")}<input id="kq" placeholder="Cari di daftar" autocomplete="off" spellcheck="false" value="${esc(K.q)}"></label>
          <button class="btn soft" data-act="queueall" data-list="${key}">${icon("plus")}Tambah ke antrean</button>
          ${which === "device" ? `<button class="btn soft" data-act="pick-files">${icon("plus")}Tambah file</button>` : ""}
          <button class="btn sq" data-act="ksort" title="${sortTip}">${icon("sort")}</button></div></div></div></div>
      <div class="list" id="klist">${rowsInner(arr, key)}</div>
      <p class="note" id="knote">${all.length ? (arr.length ? "" : "Tidak ada yang cocok.") : meta.empty}</p>`;
  },

  kamu() {
    return `<h1>Kamu</h1>` + streakCard() +
      `<div class="card group">${item("history", "Riwayat", "", `data-act="go" data-to="riwayat"`)}${item("chart", "Statistik dan recap", "", `data-act="go" data-to="statistik"`)}${item("trend", "Tes kecepatan", "Dari klik sampai suara pertama keluar", `data-act="go" data-to="kecepatan"`)}</div>
      <div class="card group">${item("eq", "Ekualiser", "", `data-act="go" data-to="ekualiser"`)}</div>
      <div class="card group">${item("sliders", "Pengaturan", "", `data-act="go" data-to="pengaturan"`)}${item("info", "Tentang", "", `data-act="go" data-to="tentang"`)}</div>`;
  },

  riwayat() {
    const arr = S.history.map((h) => h.s);
    return `<h1>Riwayat</h1>` + (arr.length ? `<div class="acts"><button class="btn soft" data-act="clear-history">${icon("trash")}Hapus riwayat</button></div>` + rows(arr) : `<p class="note">Belum ada riwayat.</p>`);
  },

  statistik() {
    const total = S.history.length, uniq = Object.keys(S.plays).length, { n } = streak();
    const arts = topArtists(5), top = topPlayed(5);
    const now = Date.now(), wk = S.history.filter((h) => now - h.at < 7 * 864e5).length;
    const d0 = new Date(); const mo = S.history.filter((h) => { const d = new Date(h.at); return d.getMonth() === d0.getMonth() && d.getFullYear() === d0.getFullYear(); }).length;
    const hrs = Array(24).fill(0); S.history.forEach((h) => hrs[new Date(h.at).getHours()]++);
    const hmax = Math.max(...hrs), fav = hrs.indexOf(hmax);
    const by = new Map();
    for (const x of Object.values(S.plays)) { const t = x.s; if (!t.albumId || !t.album) continue; const a = by.get(t.albumId) || { name: t.album, n: 0 }; a.n += x.n; by.set(t.albumId, a); }
    const albs = [...by.values()].sort((x, y) => y.n - x.n).slice(0, 5);
    const stat = (v, l) => `<div class="card" style="padding:18px 22px;flex:1;min-width:150px"><div style="font-size:30px;font-weight:700">${v}</div><span class="muted">${l}</span></div>`;
    const list = (a) => `<div class="card group">${a.map((x) => `<div class="item"><span class="grow">${esc(x.name)}</span><span class="muted">${x.n}x</span></div>`).join("")}</div>`;
    return `<h1>Statistik dan recap</h1><div style="display:flex;gap:12px;flex-wrap:wrap">${stat(total, "lagu diputar")}${stat(uniq, "lagu berbeda")}${stat(n, "hari berturut-turut")}${stat(wk, "minggu ini")}${stat(mo, "bulan ini")}</div>` +
      (hmax ? `<h2>Jam favorit: ${pad(fav)}.00</h2><div class="hbars">${hrs.map((v, i) => `<span title="${pad(i)}.00: ${v}x" style="height:${Math.max(4, Math.round((v / hmax) * 100))}%"${i === fav ? ' class="top"' : ""}></span>`).join("")}</div>` : "") +
      (arts.length ? `<h2>Artis teratas</h2>${list(arts)}` + (albs.length ? `<h2>Album teratas</h2>${list(albs)}` : "") + `<h2>Lagu teratas</h2>${rows(top, true)}<div class="acts" style="margin-top:14px"><button class="btn soft" data-act="share-recap">${icon("share")}Bagikan recap</button></div>` : `<p class="note">Statistik muncul setelah kamu memutar lagu.</p>`);
  },

  kecepatan() {
    const st = S.stats, last = st[0];
    const w = avgMs(st.filter((s) => s.warm)), c = avgMs(st.filter((s) => !s.warm));
    const stat = (v, l) => `<div class="card" style="padding:18px 22px;flex:1;min-width:150px"><div style="font-size:30px;font-weight:700">${v}</div><span class="muted">${l}</span></div>`;
    const opt = (id, k, t, sub) => `<div class="item"><span class="grow">${t}<small>${sub}</small></span><input type="checkbox" id="${id}" ${S.prefs[k] ? "checked" : ""}></div>`;
    return `<h1>Tes kecepatan</h1><p class="note" style="padding:0 0 14px">Waktu dari klik sampai suara pertama keluar. Makin kecil makin bagus.</p>
      <div style="display:flex;gap:12px;flex-wrap:wrap">${stat(last ? last.ms + " ms" : "–", "terakhir")}${stat(w == null ? "–" : w + " ms", "rata-rata warm")}${stat(c == null ? "–" : c + " ms", "rata-rata cold")}${stat(st.length, "tes")}</div>
      <h2>Opsi preload</h2>
      <div class="card group">${opt("opt-hover", "hover", "Preload saat kursor di lagu", "Juga saat jari menyentuh lagu.")}${opt("opt-next", "next", "Preload lagu berikutnya", "Disiapkan begitu lagu sekarang mulai bunyi.")}${opt("opt-top", "top", "Preload 2 hasil teratas", "Untuk daftar baru, hasil cari, halaman artis dan album.")}</div>
      <p class="note">Matikan semua opsi untuk lihat waktu tanpa preload (cold). Nyalakan untuk membandingkan (warm).</p>
      <div class="acts"><button class="btn soft" data-act="clear-stats">${icon("trash")}Hapus riwayat tes</button></div>
      <h2>Riwayat</h2>` +
      (st.length ? `<div class="card group">${st.slice(0, 15).map((s) => `<div class="item"><span class="grow">${esc(s.title)}<small>${s.warm ? "warm" : "cold"}</small></span><span class="muted">${s.ms} ms</span></div>`).join("")}</div>` : `<p class="note">Putar lagu untuk mulai mengukur.</p>`);
  },

  ekualiser() {
    const g = S.eq.gains;
    return `<h1>Ekualiser</h1><div class="card eq">
      <svg viewBox="0 0 700 140" width="100%" style="display:block;background:var(--chip);border-radius:14px">
        <g stroke="var(--line)" stroke-width="1"><path d="M0 70H700M0 18H700M0 122H700"/><path d="M${30 + 2 * (640 / 9)} 0V140M${30 + 5 * (640 / 9)} 0V140M${30 + 8 * (640 / 9)} 0V140"/></g>
        <path id="eq-line" d="${eqPath()}" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>
      <label class="radio"><input type="checkbox" id="eq-on" ${S.eq.on ? "checked" : ""}> Aktifkan ekualiser</label>
      <div class="bands">${g.map((v, i) => `<div class="band"><b id="eqv${i}">${v > 0 ? "+" : ""}${v}</b><span class="sl"><input type="range" min="-12" max="12" step="1" value="${v}" data-band="${i}" aria-label="${BAND_LABEL[i]} Hz"></span><span>${BAND_LABEL[i]}</span></div>`).join("")}</div>
      <div class="presets">${Object.keys(PRESETS).map((p) => `<button class="chip" data-act="preset" data-p="${p}">${p}</button>`).join("")}</div>
      <p class="note" style="padding:14px 0 0">Ekualiser bekerja untuk file dari Perangkat. Lagu streaming tidak bisa difilter di browser karena aturan CORS.</p></div>`;
  },

  artis(arg) {
    const p = loadPage("artis", arg.id);
    if (p.state !== "ok") return pageHead("artis", arg, "Artis");
    const d = p.data, name = d.title || arg.name || "Artis";
    const key = listKey(d.songs);
    heroCover = d.cover || "";
    let html = `<div class="hero">${heroArt(d, name, true)}<div class="body"><h1>${esc(name)}</h1><div class="sub">${esc(d.subtitle || "Artis")}</div>
      <div class="bar">${d.songs.length ? `<button class="btn" data-act="playall" data-list="${key}">${icon("play", true)}Putar semua</button>
        <button class="btn sq" data-act="shuffleall" data-list="${key}" title="Acak">${icon("shuffle")}</button>
        <button class="btn soft" data-act="queueall" data-list="${key}">${icon("plus")}Tambah ke antrean</button>` : ""}
        <button class="btn soft" data-act="search" data-q="${esc(name)}">${icon("search")}Cari lagu</button></div></div></div>`;
    if (d.songs.length) html += sec("chart", "Lagu populer") + `<div class="list">${rowsInner(d.songs, key)}</div>`;
    html += d.sections.map(sectionHtml).join("");
    if (!d.songs.length && !d.sections.length) html += `<p class="note">Tidak ada isi yang bisa ditampilkan.</p>`;
    return html;
  },

  album(arg) {
    const p = loadPage("album", arg.id);
    if (p.state !== "ok") return pageHead("album", arg, "Album");
    const d = p.data, name = d.title || arg.name || "Album";
    const key = listKey(d.songs);
    heroCover = d.cover || "";
    const sub = [d.artist, d.subtitle].filter(Boolean).join(" • ");
    const artistId = (d.songs.find((x) => x.artistId) || {}).artistId;
    let html = `<div class="hero">${heroArt(d, name, false)}<div class="body"><h1>${esc(name)}</h1><div class="sub">${esc(sub || "Album")}</div>
      <div class="metas"><span class="chip meta">${icon("queue")}${d.songs.length} lagu</span></div>
      <div class="bar">${d.songs.length ? `<button class="btn" data-act="playall" data-list="${key}">${icon("play", true)}Putar semua</button>
        <button class="btn sq" data-act="shuffleall" data-list="${key}" title="Acak">${icon("shuffle")}</button>
        <button class="btn soft" data-act="queueall" data-list="${key}">${icon("plus")}Tambah ke antrean</button>
        <button class="btn soft" data-act="pl-from-list" data-list="${key}" data-name="${esc(name)}">${icon("list")}Simpan sebagai playlist</button>` : ""}
        ${artistId ? `<button class="btn soft" data-act="open-artist" data-id="${esc(artistId)}" data-name="${esc(d.artist)}">${icon("users")}Buka artis</button>` : ""}</div></div></div>`;
    if (d.songs.length) html += `<div class="list">${rowsInner(d.songs, key, true)}</div>`;
    html += d.sections.map(sectionHtml).join("");
    if (!d.songs.length) html += `<p class="note">Daftar lagu album tidak bisa dibaca.</p>`;
    return html;
  },

  pengaturan() {
    const hasIsl = !!(window.Android && typeof window.Android.islandCfg === "function");
    const updCard = (window.Android && typeof window.Android.checkUpdate === "function") ? (() => {
      let v = {}; try { v = JSON.parse(window.Android.appVersion()); } catch { /* abaikan */ }
      const u = UPD, ver = v.name ? "Versi " + v.name : "";
      if (u.state === "available") return `<div class="card group">${item("cloud", "Update tersedia: " + (u.name || ""), u.notes || "Ketuk untuk unduh di web", `data-act="upd-go"`)}</div>`;
      const sub = u.state === "checking" ? "Mengecek…" : u.state === "error" ? "Gagal cek: " + (u.msg || "") : u.state === "none" ? "Sudah versi terbaru" : ver;
      return `<div class="card group">${item("cloud", "Cek update", sub, `data-act="upd-check"`)}</div>`;
    })() : "";
    return `<h1>Pengaturan</h1>
      ${updCard}<div class="card group">
        ${item("sliders", "Umum", "Sumber musik, riwayat, tab awal", `data-act="go" data-to="pg-umum"`)}
        ${item("play", "Pemutaran", "Kecepatan, ekualiser", `data-act="go" data-to="pg-putar"`)}
        ${item("palette", "Tampilan", "Tema, warna", `data-act="go" data-to="pg-tampil"`)}
        ${item("trend", "Performa", "Tes kecepatan, preload", `data-act="go" data-to="kecepatan"`)}
        ${hasIsl ? item("phone", "Dynamic Island dan widget", "Gaya, isi, posisi, widget", `data-act="go" data-to="pg-island"`) : ""}
      </div>
      <div class="card group">${item("info", "Tentang", "Versi dan sumber lagu", `data-act="go" data-to="tentang"`)}</div>`;
  },

  "pg-umum"() {
    const sr = (v, l) => `<button class="${S.source === v ? "on" : ""}" data-act="source" data-v="${v}">${l}</button>`;
    return `<h1>Umum</h1><div class="card group">
      <div class="item col"><span class="grow">Sumber musik<small>YouTube Music memutar lagu penuh (hanya di app). Audius lagu penuh. iTunes hanya preview 30 detik.</small></span><div class="ctl"><div class="seg wide">${window.Android ? sr("ytm", "YouTube Music") : ""}${sr("audius", "Audius")}${sr("itunes", "iTunes")}</div></div></div>
      <div class="item col"><span class="grow">Riwayat putar<small>Mati = lagu tidak dicatat ke riwayat dan statistik</small></span><div class="ctl"><div class="seg wide"><button class="${S.pauseHist ? "" : "on"}" data-act="pause-hist" data-v="0">Nyala</button><button class="${S.pauseHist ? "on" : ""}" data-act="pause-hist" data-v="1">Mati</button></div></div></div>
      <div class="item col"><span class="grow">Tab awal Pustaka</span><div class="ctl"><div class="seg wide">${["Semua", "Playlist", "Lagu"].map((t) => `<button class="${(S.libStart || "Semua") === t ? "on" : ""}" data-act="lib-start" data-v="${t}">${t}</button>`).join("")}</div></div></div>
    </div>
    <h2>Data</h2>
    <div class="card group">${item("trash", "Hapus riwayat", "Riwayat, statistik, dan apimu", `data-act="clear-history"`)}${item("trash", "Hapus semua data lokal", "Riwayat, lagu disukai, playlist, pengaturan.", `data-act="clear-all"`)}</div>`;
  },

  "pg-putar"() {
    return `<h1>Pemutaran</h1><div class="card group">
      <div class="item col"><span class="grow">Kecepatan putar<small>Nada tetap sama</small></span><div class="ctl"><div class="seg wide">${[0.75, 1, 1.25, 1.5].map((v) => `<button class="${(S.rate || 1) === v ? "on" : ""}" data-act="rate" data-v="${v}">${v}×</button>`).join("")}</div></div></div>
      ${item("eq", "Ekualiser", "10 band dan preset", `data-act="go" data-to="ekualiser"`)}
    </div>`;
  },

  "pg-tampil"() {
    const th = (v, l) => `<button class="${S.theme === v ? "on" : ""}" data-act="theme" data-v="${v}">${l}</button>`;
    return `<h1>Tampilan</h1><div class="card group">
      <div class="item col"><span class="grow">Tema<small>Terang, gelap, hitam pekat, atau ikut sistem</small></span><div class="ctl"><div class="seg wide">${th("auto", "Sistem")}${th("light", "Terang")}${th("dark", "Gelap")}${th("black", "Hitam")}</div></div></div>
    </div>`;
  },

  "pg-island"() {
    const N = window.Android, C = islCfg();
    const on = !!C.enabled, perm = !!C.perm;
    const cv = (k) => (k === "__mode" ? String(C.mode) : typeof C[k] === "boolean" ? (C[k] ? "1" : "0") : String(C[k]));
    const row = (title, sub, ctl, extra = "") => `<div class="item col"><span class="grow">${title}${sub ? `<small>${sub}</small>` : ""}</span>${extra}<div class="ctl">${ctl}</div></div>`;
    const seg = (k, opts) => `<div class="seg wide">${opts.map(([v, l]) => `<button class="${cv(k) === v ? "on" : ""}" data-act="isl-opt" data-k="${k}" data-v="${v}">${l}</button>`).join("")}</div>`;
    const yn = (k, title, sub) => row(title, sub, seg(k, [["1", "Nyala"], ["0", "Mati"]]));
    const rng = (k, title, min, max, unit, sub) => row(title, sub, `<input type="range" min="${min}" max="${max}" step="1" value="${C[k]}" data-isl="${k}" data-u="${unit}" aria-label="${title}">`, `<b class="rv" id="islv-${k}">${C[k]}${unit}</b>`);
    const sw = (k, title, auto, sub) => row(title, sub, `<div class="sws">${auto ? `<button class="sw auto${C[k] === "" ? " on" : ""}" data-act="isl-opt" data-k="${k}" data-v="">Ikut aksen</button>` : ""}${ISL_SW.map((c) => `<button class="sw${String(C[k]).toUpperCase() === c ? " on" : ""}" style="background:${c}" data-act="isl-opt" data-k="${k}" data-v="${c}" aria-label="${c}"></button>`).join("")}</div>`);
    const tabs = [["gaya", "Gaya"], ["isi", "Isi"], ["posisi", "Posisi"], ["gerak", "Gerak"], ["widget", "Widget"]];

    let body = "";
    if (islTab === "gaya") {
      body = `<h2>Bentuk</h2><div class="card group">
        ${row("Gaya", "Kaca: latar agak bening dengan garis tipis.", seg("style", [["solid", "Solid"], ["glass", "Kaca"]]))}
        ${rng("size", "Ukuran keseluruhan", 70, 140, "%")}
        ${rng("pill_w", "Lebar pil", 120, 260, " dp")}
        ${rng("pill_h", "Tinggi pil", 28, 56, " dp")}
        ${rng("pill_r", "Lengkung pil", 4, 28, " dp")}
        ${rng("card_w", "Lebar kartu", 260, 400, " dp")}
        ${rng("card_r", "Lengkung kartu", 8, 40, " dp")}
        ${rng("opacity", "Opasitas", 40, 100, "%", "Makin kecil makin bening.")}
        ${rng("text_size", "Ukuran teks", 80, 130, "%")}
      </div>
      <h2>Warna dan efek</h2><div class="card group">
        ${sw("accent", "Warna aksen", false, "Progres dan baris lirik.")}
        ${sw("text", "Warna teks", false)}
        ${rng("border_w", "Tebal border", 0, 4, " dp", "0 = tanpa border.")}
        ${C.border_w > 0 ? sw("border", "Warna border", false) : ""}
        ${yn("glow", "Glow", "Cahaya di sekitar island.")}
        ${C.glow ? sw("glow_color", "Warna glow", false) + rng("glow_int", "Kuat glow", 0, 100, "%") : ""}
        ${C.style === "glass" ? yn("shine", "Kilau kaca", "Kilap tipis di bagian atas.") : ""}
        ${yn("cover_blur", "Blur sampul", "Sampul buram jadi latar kartu.")}
      </div>`;
    } else if (islTab === "isi") {
      body = `<h2>Pil (bentuk kecil)</h2><div class="card group">
        ${row("Isi pil", "Lirik jatuh ke judul kalau belum ada.", seg("pill_content", [["title", "Judul"], ["artist", "Artis"], ["both", "Judul + artis"], ["lyric", "Lirik"]]))}
      </div>
      <h2>Kartu (bentuk besar)</h2><div class="card group">
        ${yn("show_artist", "Nama artis")}
        ${yn("show_progress", "Progres lagu")}
        ${yn("show_buttons", "Tombol putar")}
        ${yn("show_lyrics", "Baris lirik", "Lirik dicari otomatis saat app jalan.")}
      </div>
      <h2>Sampul</h2><div class="card group">
        ${row("Bentuk", "", seg("cover_shape", [["rounded", "Sudut bulat"], ["circle", "Lingkaran"], ["square", "Kotak"]]))}
        ${row("Ukuran", "", seg("cover_size", [["s", "Kecil"], ["m", "Sedang"], ["l", "Besar"]]))}
        ${yn("spin", "Sampul berputar", "Berputar saat lagu jalan. Paling bagus dengan lingkaran.")}
      </div>
      <h2>Equalizer</h2><div class="card group">
        ${row("Gaya", "", seg("eq_style", [["bars", "Batang"], ["dots", "Titik"], ["wave", "Gelombang"], ["off", "Mati"]]))}
        ${C.eq_style !== "off" ? sw("eq_color", "Warna", true) : ""}
      </div>`;
    } else if (islTab === "posisi") {
      body = `<h2>Posisi</h2><div class="card group">
        ${row("Mode", "Tempel kamera: pil sejajar lubang kamera depan.", seg("pos_mode", [["top", "Tengah atas"], ["camera", "Tempel kamera"], ["manual", "Atur sendiri"]]))}
        ${C.pos_mode === "camera" ? rng("cam_gap", "Jarak celah kamera", 0, 80, " dp", "Celah di tengah pil supaya tidak menutupi kamera.") : ""}
        ${C.pos_mode !== "camera" ? rng("distance", "Jarak dari atas", 0, 80, " dp") : ""}
        ${C.pos_mode === "manual" ? rng("x", "Geser kiri/kanan", -200, 200, " dp") : ""}
      </div>
      ${C.pos_mode !== "camera" ? `<h2>Layar miring</h2><div class="card group">
        ${rng("land_distance", "Jarak dari atas", 0, 80, " dp")}
        ${C.pos_mode === "manual" ? rng("land_x", "Geser kiri/kanan", -400, 400, " dp") : ""}
      </div>` : ""}
      <p class="note">Kalau ponsel tidak punya lubang kamera, mode kamera sama dengan tengah atas.</p>`;
    } else if (islTab === "gerak") {
      body = `<h2>Muncul dan hilang</h2><div class="card group">
        ${row("Lama tampil", "Sebentar: hilang sendiri. Selalu: tetap ada saat memutar.", seg("__mode", [["brief", "Sebentar"], ["always", "Selalu"]]))}
        ${C.mode !== "always" ? rng("auto_close", "Tutup otomatis", 2, 15, " dtk") : ""}
      </div>
      <h2>Sentuhan</h2><div class="card group">
        ${row("Ketuk", "", seg("tap", [["expand", "Buka kartu"], ["open", "Buka app"], ["toggle", "Putar/jeda"], ["next", "Berikut"]]))}
        ${row("Tekan lama", "", seg("long_press", [["none", "Tidak ada"], ["expand", "Buka kartu"], ["open", "Buka app"], ["toggle", "Putar/jeda"], ["hide", "Tutup"]]))}
        ${yn("haptics", "Getar halus", "Getar kecil saat island disentuh.")}
      </div>
      <p class="note">Geser ke atas selalu menutup island. Kalau Ketuk bukan Buka kartu, pasang Buka kartu di Tekan lama supaya kartu besar tetap bisa dibuka.</p>`;
    } else {
      body = `<h2>Widget</h2><div class="card group">
        ${item("plus", "Tambah widget ke layar utama", "Pemutar kecil dengan tombol putar, jeda, lanjut", `data-act="widget-pin"`)}
      </div>`;
    }

    return `<h1>Dynamic Island dan widget</h1>
      <div class="card group">
        <div class="item">${icon("phone")}<span class="grow">Dynamic Island<small>Pil kecil di atas layar saat lagu berganti dan app ditutup</small></span><div class="seg" style="margin:0"><button class="${on ? "on" : ""}" data-act="isl-on" data-v="1">Nyala</button><button class="${on ? "" : "on"}" data-act="isl-on" data-v="0">Mati</button></div></div>
        ${on && !perm ? item("info", "Beri izin tampil di atas app lain", "Wajib supaya Dynamic Island muncul", `data-act="isl-perm"`) : ""}
        ${on && perm ? item("play", "Coba tampilkan", "Island muncul sebentar di atas layar", `data-act="isl-preview"`) : ""}
      </div>
      <div class="seg wide islt">${tabs.map(([v, l]) => `<button class="${islTab === v ? "on" : ""}" data-act="isl-tab" data-v="${v}">${l}</button>`).join("")}</div>
      ${body}
      <div class="card group">${item("history", "Kembalikan tampilan ke awal", "Hanya gaya, isi, posisi, dan gerak", `data-act="isl-reset"`)}</div>`;
  },

  tentang() {
    return `<h1>Tentang</h1><div class="card" style="padding:22px;max-width:640px;line-height:1.6"><b style="font-size:20px">Mixly</b><p class="muted">Pemutar musik web. Klik, langsung bunyi. Tampilan mengikuti RustMusic.</p>
      <p>Lagu penuh dari YouTube Music (di app Android) dan Audius, preview 30 detik dari iTunes. Lirik dari LRCLIB. Lagu yang disiapkan lebih dulu (preload) bunyi hampir seketika setelah diklik.</p></div>`;
  },
};


/* ---------- Dynamic Island: pengaturan ---------- */
let islTab = "gaya", islT = 0;
const ISL_SW = ["#C4E8A8", "#FFFFFF", "#8AB4FF", "#C9A7FF", "#FF9EC4", "#FF8A80", "#FFB86B", "#FFE27A"];
const ISL_CARD = new Set(["card_w", "card_r", "show_artist", "show_progress", "show_buttons", "show_lyrics"]);
function islCfg() { try { return JSON.parse(window.Android.islandCfg()); } catch { return {}; } }
function islPreview(expand) {
  clearTimeout(islT);
  islT = setTimeout(() => { try { window.Android.islandPreview(!!expand); } catch { /* abaikan */ } }, 150);
}

/* ---------- backdrop: cover art colours the page (Liner style) ---------- */
let heroCover = "";
function updateBackdrop() {
  const s = cur();
  const url = heroCover || (s && s.cover) || "";
  const b = $("#backdrop");
  if (b.dataset.url !== url) {
    b.dataset.url = url;
    if (url) b.style.setProperty("--bd", `url("${url.replace(/["\\]/g, "")}")`);
  }
  b.classList.toggle("on", !!url);
}

/* ---------- router ---------- */
const tabOf = { beranda: "beranda", cari: "cari", pustaka: "pustaka", koleksi: "pustaka", artis: "cari", album: "cari", tangga: "cari", rilis: "cari" };
let stack = [{ name: "beranda" }];
let route = stack[0];
function go(name, arg, root = false) {
  if (name === "koleksi") { K.q = ""; K.sort = "default"; }
  if (root || tabOf[name] === name) stack = [{ name, arg }];
  else stack.push({ name, arg });
  render();
}
function back() { if (stack.length > 1) { stack.pop(); render(); } }
function afterRender() {
  updateBackdrop();
  const base = tabOf[route.name] || "kamu";
  $$("#side [data-go]").forEach((b) => b.classList.toggle("on", b.dataset.go === base));
  $$(".stile").forEach((b) => b.classList.toggle("on", route.name === "koleksi" && b.dataset.arg === route.arg));
  $("#back").hidden = stack.length < 2;
  $("#view").classList.toggle("has-back", stack.length > 1);
  fab.hidden = route.name !== "pustaka";
  if (route.name === "pustaka") filterLib();
}
const fab = document.createElement("button");
fab.id = "fab"; fab.hidden = true; fab.title = "Tambah"; fab.setAttribute("aria-label", "Tambah"); fab.dataset.act = "fab"; fab.innerHTML = icon("plus");
document.body.append(fab);
function newPlFlow() { askName("Playlist baru", "", "Buat").then((name) => { if (!name) return; const p = createPlaylist(name); toast("Dibuat: “" + p.name + "”."); renderSideLib(); go("koleksi", "pl:" + p.id, true); }); }
function openFabMenu(btn) {
  closeMenu();
  const m = document.createElement("div");
  m.className = "menu";
  m.innerHTML = `<button data-m="newpl">${icon("plus")}Playlist baru</button><button data-m="imp">${icon("upload")}Impor playlist</button>`;
  document.body.append(m);
  const r = btn.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 8)) + "px";
  m.style.top = Math.max(8, r.top - m.offsetHeight - 8) + "px";
  m.addEventListener("click", (e) => { e.stopPropagation(); const b = e.target.closest("[data-m]"); if (!b) return; closeMenu(); if (b.dataset.m === "newpl") newPlFlow(); else openImp(); });
}
function filterLib() {
  const f = libQ.trim().toLowerCase();
  $$("#view [data-name]").forEach((el) => { el.hidden = !!f && !el.dataset.name.includes(f); });
}
function render() {
  route = stack[stack.length - 1];
  const v = $("#view");
  heroCover = "";
  v.innerHTML = views[route.name](route.arg);
  v.scrollTop = 0;
  v.style.animation = "none"; void v.offsetWidth; v.style.animation = ""; // replay the page fade
  afterRender();
  if (route.name === "cari" && !search.query) { const qi = $("#q"); if (qi) qi.focus(); }
}
function rerender() {
  const v = $("#view"), top = v.scrollTop, ae = document.activeElement;
  const keep = ae && ae.id && v.contains(ae) ? { id: ae.id, a: ae.selectionStart, b: ae.selectionEnd } : null;
  heroCover = "";
  v.innerHTML = views[route.name](route.arg);
  v.scrollTop = top;
  if (keep) {
    const el = document.getElementById(keep.id);
    if (el) { el.focus(); try { el.setSelectionRange(keep.a, keep.b); } catch { /* not a text field */ } }
  }
  afterRender();
}

const rememberQuery = (q) => { S.searchHist = [q, ...(S.searchHist || []).filter((x) => x !== q)].slice(0, 12); save(); };
async function doSearch(query) {
  search.query = query; search.draft = query; search.tab = "yt"; search.loading = true; search.error = ""; search.results = [];
  search.ent = { art: null, alb: null }; search.entBusy = {}; search.entErr = {};
  go("cari", null, true);
  const mine = (doSearch.n = (doSearch.n || 0) + 1);
  try {
    const r = await api.tracks(query);
    if (mine !== doSearch.n) return;
    search.results = r;
    warmTop(r);
  } catch (e) {
    if (mine !== doSearch.n) return;
    search.error = errMsg(e);
  }
  search.loading = false;
  if (route.name === "cari") rerender();
}

/* ---------- queue panel and fullscreen player ---------- */
function queueKey() { lists.set("queue", q.list); q.list.forEach((x) => songs.set(x.id, x)); return "queue"; }
function renderPanel() {
  const s = cur();
  const body = $("#panel-body");
  if (!s) { body.innerHTML = `<p class="note">Belum ada lagu diputar.</p>`; return; }
  const key = queueKey();
  const next = q.list.slice(q.i + 1);
  body.innerHTML = `<h4>Sedang diputar</h4><div class="list">${row(s, { key, i: q.i, n: 0 })}</div>` +
    `<h4>Berikutnya (${next.length})</h4>` +
    (next.length ? `<div class="list">${next.map((x, k) => row(x, { key, i: q.i + 1 + k, n: 0 })).join("")}</div>` : `<p class="note">Tidak ada lagu berikutnya.</p>`) +
    (q.list.some((x) => !x.local) ? `<div class="acts" style="padding:8px 4px"><button class="btn soft" data-act="pl-from-queue">${icon("list")}Simpan antrean sebagai playlist</button></div>` : "");
}
function openPanel(on) { $("#panel").hidden = !on; if (on) renderPanel(); }
let fullId = "";
function renderFull() {
  const s = cur();
  $("#f-title").textContent = s ? s.title : "Belum ada lagu";
  $("#f-artist").textContent = s ? s.artist : "";
  const cv = s ? art(s) : `<span class="ph" style="${phStyle("x")}"></span>`;
  $("#f-cover").innerHTML = cv;
  $("#f-thumb").innerHTML = cv;
  $("#f-src").textContent = q.list.length ? `Antrean · ${q.i + 1}/${q.list.length}` : "Antrean";
  loadBadge(s);
  if (s && lyrShown !== s.id) { lyrShown = s.id; lyrFor = ""; applyLyrics({ state: "load", lines: [], synced: false }); }
  $("#fbg").style.setProperty("--fb", s && s.cover ? `url("${s.cover.replace(/["\\]/g, "")}")` : "none");
  const key = queueKey();
  $("#f-queue").innerHTML = q.list.map((x, i) => `<button class="ql${i === q.i ? " cur" : ""}" data-act="play" data-list="${key}" data-i="${i}" data-id="${esc(x.id)}"><b>${esc(x.title)}</b><small>${esc(x.artist)}</small></button>`).join("");
  if (s && fullId !== s.id) {
    fullId = s.id;
    const c = $("#f-queue .cur");
    if (c) c.scrollIntoView({ block: "center", behavior: "smooth" });
  }
}
function openFull(on) {
  const f = $("#full");
  if (on) {
    openPanel(false); fullId = ""; lyrFor = ""; lyrShown = ""; setFullTab("cover"); renderFull(); ensureLyrics();
    f.hidden = false;
    f.classList.remove("closing");
    requestAnimationFrame(() => f.classList.add("show"));
  } else {
    f.classList.remove("show");
    f.classList.add("closing");
    clearTimeout(f._hideT);
    f._hideT = setTimeout(() => { if (!f.classList.contains("show")) { f.hidden = true; f.classList.remove("closing"); stopLyricAnim(); } }, 280);
  }
}
/* Tombol back Android: tutup lapisan paling atas dulu. true = sudah diurus. */
window.mixlyBack = function () {
  if ($$(".menu").length) { closeMenu(); return true; }
  if (!$("#dlg").hidden) { $("#dlg-cancel").click(); return true; }
  if (!$("#imp").hidden) { closeImp(); return true; }
  if (!$("#full").hidden) {
    if (fullTab !== "cover") setFullTab("cover"); else openFull(false);
    return true;
  }
  if (!$("#panel").hidden) { openPanel(false); return true; }
  if (stack.length > 1) { back(); return true; }          // halaman dalam: mundur satu
  if (route.name !== "beranda") { go("beranda", undefined, true); return true; } // tab lain: ke Beranda
  return false;                                           // Beranda: baru keluar app
};
$("#open-full").onclick = () => { if (cur()) openFull(true); };
$("#close-full").onclick = () => openFull(false);

/* ---------- lirik (multi-sumber) di layar penuh ---------- */
const lyr = { state: "load", lines: [], synced: false, idx: -1, source: "" };
const lyrCache = new Map();
let lyrFor = "", lyrShown = "", playingId = "", fullTab = "cover";
let lyrScrollRaf = 0, lyrAnimRaf = 0, lyrUserScrollUntil = 0;
let lyrProgScroll = false;
function scrollLyricTo(node, force) {
  const box = $("#f-lyrics");
  if (!box || !node) return;
  if (!force && Date.now() < lyrUserScrollUntil) return;
  const target = Math.max(0, node.offsetTop - box.clientHeight * 0.38 + node.clientHeight / 2);
  const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (force || reduce) { cancelAnimationFrame(lyrScrollRaf); lyrScrollRaf = 0; lyrProgScroll = true; box.scrollTop = target; requestAnimationFrame(() => { lyrProgScroll = false; }); return; }
  cancelAnimationFrame(lyrScrollRaf);
  const start = box.scrollTop, dist = target - start;
  const dur = Math.min(620, Math.max(340, Math.abs(dist) * 0.42));
  const t0 = performance.now();
  if (Math.abs(dist) < 2) { box.scrollTop = target; lyrScrollRaf = 0; return; }
  const ease = (x) => x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  const step = (now) => {
    const p = Math.min(1, (now - t0) / dur);
    lyrProgScroll = true;
    box.scrollTop = start + dist * ease(p);
    if (p < 1) lyrScrollRaf = requestAnimationFrame(step);
    else { lyrScrollRaf = 0; requestAnimationFrame(() => { lyrProgScroll = false; }); }
  };
  lyrScrollRaf = requestAnimationFrame(step);
}
function parseLrc(txt) {
  const out = [];
  for (const raw of txt.split(/\r?\n/)) {
    const re = /\[(\d+):(\d+(?:\.\d+)?)\]/g;
    const ts = [];
    let m, last = 0;
    while ((m = re.exec(raw))) { ts.push(+m[1] * 60 + parseFloat(m[2])); last = re.lastIndex; }
    if (!ts.length) continue;
    const text = raw.slice(last).trim();
    ts.forEach((t) => out.push({ t, text }));
  }
  return out.sort((a, b) => a.t - b.t);
}
function renderLyrics() {
  const el = $("#f-lyrics");
  if (lyr.state === "load") el.innerHTML = '<p class="lmsg">Memuat lirik...</p>';
  else if (lyr.state === "none") el.innerHTML = '<p class="lmsg">Lirik tidak ditemukan.</p>';
  else {
    const src = lyr.source ? `<p class="lsrc">Sumber: ${esc(lyr.source)}</p>` : "";
    el.innerHTML = src + lyr.lines.map((l, i) => `<p class="ly${lyr.synced ? "" : " plain"}" data-i="${i}"${lyr.synced ? ` data-t="${l.t}"` : ""} style="--d:${Math.min(i, 18)}">${l.text ? esc(l.text) : (lyr.synced ? "♪" : "")}</p>`).join("");
  }
  if (lyr.state === "ok") el.insertAdjacentHTML("beforeend", `<p class="lcopy"><button class="btn soft" data-act="lyr-copy">${icon("share")}Salin lirik</button></p>`);
  lyr.idx = -1;
  if (lyr.state === "ok" && el) el.scrollTop = 0;
  syncLyrics(true);
}
function applyLyrics(r) { Object.assign(lyr, r); renderLyrics(); }
function syncLyrics(force) {
  if ($("#full").hidden) return;
  if (!lyr.synced || lyr.state !== "ok") { $("#f-line").textContent = ""; return; }
  const t = A.currentTime + 0.18;
  let lo = 0, hi = lyr.lines.length - 1, i = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (lyr.lines[mid].t <= t) { i = mid; lo = mid + 1; } else hi = mid - 1; }
  if (i === lyr.idx && !force) return;
  lyr.idx = i;
  $("#f-line").textContent = i >= 0 ? lyr.lines[i].text : "";
  if (fullTab !== "lirik") return;
  const ps = $$("#f-lyrics .ly");
  ps.forEach((p, k) => {
    const d = i < 0 ? k : Math.abs(k - i);
    p.classList.toggle("cur", k === i);
    p.classList.toggle("near", d === 1);
    p.classList.toggle("mid", d === 2);
    p.classList.toggle("past", i >= 0 && k < i && d > 2);
    p.classList.toggle("far", i >= 0 ? d > 3 : k > 4);
  });
  const c = ps[i >= 0 ? i : 0];
  if (c) scrollLyricTo(c, !!force);
  paintLyricProgress();
}

function paintLyricProgress() {
  if (!lyr.synced || lyr.state !== "ok" || fullTab !== "lirik") return;
  const ps = $$("#f-lyrics .ly");
  const i = lyr.idx;
  if (i < 0 || !ps[i]) return;
  const curLine = lyr.lines[i];
  const next = lyr.lines[i + 1];
  const t = A.currentTime + 0.18;
  const dur = next ? Math.max(0.8, next.t - curLine.t) : Math.max(1.2, (A.duration || curLine.t + 3) - curLine.t);
  const p = Math.max(0, Math.min(1, (t - curLine.t) / dur));
  ps[i].style.setProperty("--p", (p * 100).toFixed(2) + "%");
  ps[i].style.setProperty("--glow", (0.18 + p * 0.18).toFixed(3));
}
function ensureLyrics() {
  if ($("#full").hidden) return;
  const s = cur();
  if (!s || s.local || playingId !== s.id || lyrFor === s.id) return;
  if (!isFinite(A.duration) || A.duration <= 0) return;
  lyrFor = s.id;
  const id = s.id;
  const hit = lyrCache.get(id);
  if (hit) return applyLyrics(hit);
  applyLyrics({ state: "load", lines: [], synced: false });
  api.lyrics(s, s.src ? s.dur : A.duration)
    .then((r) => {
      let res = null;
      if (r && Array.isArray(r.lines) && r.lines.length) {
        res = { state: "ok", lines: r.lines, synced: !!r.synced, source: r.source || "" };
      }
      if (!res && r && r.synced) { const lines = parseLrc(r.synced); if (lines.length) res = { state: "ok", lines, synced: true, source: r.source || "" }; }
      if (!res && r && r.plain) res = { state: "ok", synced: false, source: r.source || "", lines: r.plain.split(/\r?\n/).map((text) => ({ t: 0, text: text.trim() })).filter((l) => l.text) };
      res = res || { state: "none", lines: [], synced: false, source: "" };
      lyrCache.set(id, res);
      if (cur() && cur().id === id) applyLyrics(res);
    })
    .catch(() => { if (cur() && cur().id === id) applyLyrics({ state: "none", lines: [], synced: false, source: "" }); });
}
function stopLyricAnim() { if (lyrAnimRaf) { cancelAnimationFrame(lyrAnimRaf); lyrAnimRaf = 0; } }
function startLyricAnim() {
  stopLyricAnim();
  const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) return;
  const tick = () => {
    lyrAnimRaf = 0;
    if ($("#full").hidden || fullTab !== "lirik" || !lyr.synced || lyr.state !== "ok") return;
    paintLyricProgress();
    if (!A.paused) lyrAnimRaf = requestAnimationFrame(tick);
  };
  if (!A.paused) lyrAnimRaf = requestAnimationFrame(tick);
}
function setFullTab(t) {
  fullTab = t;
  const f = $("#full");
  f.classList.toggle("lyr", t === "lirik");
  f.classList.toggle("que", t === "antrean");
  $("#f-lyrics").hidden = t !== "lirik";
  $("#f-queue").hidden = t !== "antrean";
  $("#tab-lirik").classList.toggle("on", t === "lirik");
  $("#tab-antrean").classList.toggle("on", t === "antrean");
  if (t === "lirik") { lyr.idx = -1; syncLyrics(true); startLyricAnim(); }
  else if (t === "antrean") { stopLyricAnim(); const c = $("#f-queue .cur"); if (c) c.scrollIntoView({ block: "center", behavior: "auto" }); }
  else { stopLyricAnim(); syncLyrics(true); }
}
$("#tab-lirik").onclick = () => setFullTab(fullTab === "lirik" ? "cover" : "lirik");
$("#tab-antrean").onclick = () => setFullTab(fullTab === "antrean" ? "cover" : "antrean");
$("#f-expand").onclick = () => setFullTab("cover");
$("#f-lyrics").addEventListener("scroll", () => { if (!lyrProgScroll) lyrUserScrollUntil = Date.now() + 2200; }, { passive: true });
$("#f-lyrics").addEventListener("wheel", () => { lyrUserScrollUntil = Date.now() + 2200; }, { passive: true });
$("#f-lyrics").addEventListener("touchmove", () => { lyrUserScrollUntil = Date.now() + 2200; }, { passive: true });
$("#f-more").onclick = (e) => { e.stopPropagation(); const s = cur(); if (s) openMenu(e.currentTarget, s); };
$("#f-bt").onclick = () => toast("Pilih output audio lewat pengaturan Bluetooth ponsel.");
$("#f-share").onclick = async () => {
  const s = cur();
  if (!s) return toast("Pilih lagu dulu.");
  const url = s.local ? "" : "https://music.youtube.com/watch?v=" + s.id;
  const text = `${s.title} - ${s.artist}` + (url ? "\n" + url : "");
  try { if (navigator.share) { await navigator.share({ title: s.title, text }); return; } } catch (e) { if (e && e.name === "AbortError") return; }
  try { await navigator.clipboard.writeText(text); toast("Tautan disalin."); } catch { toast("Tidak bisa membagikan."); }
};
/* timer tidur */
let sleepTimer = null, sleepAt = 0;
function setSleep(min) {
  clearTimeout(sleepTimer); sleepTimer = null; sleepAt = 0;
  $("#f-sleep").classList.toggle("on", min > 0);
  if (!min) return toast("Timer tidur mati.");
  sleepAt = Date.now() + min * 60000;
  sleepTimer = setTimeout(() => { A.pause(); sleepTimer = null; $("#f-sleep").classList.remove("on"); toast("Timer tidur selesai."); }, min * 60000);
  toast(`Berhenti dalam ${min} menit.`);
}
$("#f-sleep").onclick = (e) => {
  e.stopPropagation();
  closeMenu();
  const m = document.createElement("div");
  m.className = "menu";
  m.innerHTML = [15, 30, 45, 60].map((n) => `<button data-s="${n}">${icon("moon")}${n} menit</button>`).join("") + (sleepTimer ? `<button data-s="0">${icon("close")}Matikan timer</button>` : "");
  document.body.append(m);
  const r = e.currentTarget.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + "px";
  m.style.top = Math.max(8, r.top - m.offsetHeight - 8) + "px";
  m.addEventListener("click", (ev) => { ev.stopPropagation(); const b = ev.target.closest("[data-s]"); if (!b) return; closeMenu(); setSleep(+b.dataset.s); });
};
/* badge codec dan bitrate */
const badgeCache = new Map();
let badgeFor = "";
function showBadge(t) { const b = $("#f-badge"); b.textContent = t || ""; b.hidden = !t; }
function loadBadge(s) {
  if (!s || s.local) { badgeFor = s ? s.id : ""; showBadge(""); return; }
  if (badgeFor === s.id) return;
  badgeFor = s.id;
  if (badgeCache.has(s.id)) return showBadge(badgeCache.get(s.id));
  showBadge("");
  fetch("/yt/info/" + s.id).then((r) => r.json()).then((j) => {
    if (j && j.label) badgeCache.set(s.id, j.label);
    if (badgeFor === s.id) showBadge(j && j.label);
  }).catch(() => {});
}
$("#f-lyrics").addEventListener("click", (e) => {
  const p = e.target.closest(".ly[data-t]");
  if (!p) return;
  A.currentTime = parseFloat(p.dataset.t);
  syncLyrics(true);
});
$("#open-queue").onclick = () => openPanel($("#panel").hidden);
$("#close-panel").onclick = () => openPanel(false);

/* ---------- impor playlist (Spotify, Apple Music, CSV, M3U) ---------- */
const IMP_MAX = 150;
let impBusy = false, impStop = false;
function impMsg(t, pct) { $("#imp-msg").textContent = t; const b = $("#imp-bar"); b.hidden = pct == null; if (pct != null) b.value = pct; }
function csvRows(text) {
  const first = text.split(/\r?\n/, 1)[0];
  const sep = [",", ";", "\t"].map((c) => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], cur = "", inq = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inq) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else inq = false; } else cur += c; }
    else if (c === '"') inq = true;
    else if (c === sep) { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cur); cur = ""; if (row.some((x) => x.trim())) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}
function parseCsv(text) {
  const rows = csvRows(text.replace(/^\uFEFF/, ""));
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase());
  let ti = head.findIndex((h) => /^(track name|track|song name|song|title|name|judul|lagu)$/.test(h));
  let ai = head.findIndex((h) => /^(artist name\(s\)|artist names?|artists?|penyanyi|artis)$/.test(h));
  const hasHead = ti >= 0;
  if (!hasHead) { ti = 0; ai = rows[0].length > 1 ? 1 : -1; }
  return (hasHead ? rows.slice(1) : rows).map((r) => {
    let title = (r[ti] || "").trim(), artist = ai >= 0 ? (r[ai] || "").trim() : "";
    if (!artist && title.includes(" - ")) { const k = title.indexOf(" - "); artist = title.slice(0, k); title = title.slice(k + 3); }
    return { title: title.trim(), artist: artist.split(";")[0].trim() };
  }).filter((x) => x.title);
}
function parseM3u(text) {
  const out = [];
  let info = "";
  for (const raw of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const l = raw.trim();
    if (!l) continue;
    if (l.startsWith("#EXTINF")) { info = l.slice(l.indexOf(",") + 1).trim(); continue; }
    if (l.startsWith("#")) continue;
    let t = info;
    info = "";
    if (!t) {
      t = l.split(/[\\/]/).pop().replace(/\.[a-z0-9]{2,4}$/i, "").replace(/_/g, " ");
      try { t = decodeURIComponent(t); } catch { /* biarkan */ }
      t = t.trim();
    }
    const k = t.indexOf(" - ");
    out.push(k > 0 ? { artist: t.slice(0, k).trim(), title: t.slice(k + 3).trim() } : { artist: "", title: t });
  }
  return out.filter((x) => x.title);
}
async function impMatch(rows) {
  const total = Math.min(rows.length, IMP_MAX), found = [];
  let next = 0, done = 0;
  const worker = async () => {
    while (!impStop) {
      const i = next++;
      if (i >= total) return;
      const r = rows[i];
      try { const t = await YT.tracks(`${r.artist} ${r.title}`.trim()); if (t && t[0]) found[i] = t[0]; } catch { /* lewati */ }
      impMsg(`Mencocokkan ${++done}/${total}…`, (done / total) * 100);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return found.filter(Boolean);
}
async function runImport(read) {
  if (impBusy) return;
  impBusy = true;
  impStop = false;
  try {
    impMsg("Membaca…", null);
    const { name, rows } = await read();
    if (!rows.length) throw new Error("Tidak ada lagu yang bisa dibaca.");
    const list = await impMatch(rows);
    if (impStop) return;
    if (!list.length) throw new Error("Tidak ada lagu yang cocok di YouTube Music.");
    const p = createPlaylist(name || "Playlist impor", list);
    closeImp();
    toast(`Dibuat: “${p.name}”. ${p.songs.length} dari ${rows.length} lagu cocok` + (rows.length > IMP_MAX ? `, hanya ${IMP_MAX} lagu pertama diimpor.` : "."));
    renderSideLib();
    go("koleksi", "pl:" + p.id, true);
  } catch (e) { impMsg("Gagal: " + errMsg(e), null); }
  finally { impBusy = false; }
}
function openImp() { if (!impBusy) { impMsg("", null); $("#imp-url").value = ""; } $("#imp").hidden = false; $("#imp-url").focus(); }
function closeImp() { if (impBusy) impStop = true; $("#imp").hidden = true; }
$("#imp-close").onclick = closeImp;
$("#imp-go").onclick = () => {
  const url = $("#imp-url").value.trim();
  if (!/^https?:\/\/(www\.)?(open\.spotify\.com|music\.apple\.com)\//i.test(url)) return impMsg("Tautan tidak dikenali. Gunakan tautan playlist atau album publik Spotify atau Apple Music.", null);
  runImport(async () => { const r = await ytGet("import", { url }); return { name: r.name, rows: r.tracks }; });
};
$("#imp-pick").onclick = () => $("#imp-file").click();
$("#imp-file").onchange = (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  runImport(async () => {
    const text = await f.text();
    const m3u = /\.m3u8?$/i.test(f.name) || /^#EXTM3U/.test(text.trimStart());
    return { name: f.name.replace(/\.[^.]+$/, ""), rows: m3u ? parseM3u(text) : parseCsv(text) };
  });
};

/* ---------- menus ---------- */
function copyText(t) {
  const fallback = () => {
    const ta = document.createElement("textarea"); ta.value = t; ta.style.cssText = "position:fixed;opacity:0"; document.body.append(ta); ta.select();
    try { document.execCommand("copy"); } catch { /* abaikan */ }
    ta.remove();
  };
  try { if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t).catch(fallback); } catch { /* lanjut */ }
  fallback(); return Promise.resolve();
}
function shareText(title, text) {
  if (navigator.share) return navigator.share({ title, text }).catch(() => {});
  return copyText(text).then(() => toast("Disalin ke papan klip."));
}
const plText = (name, arr) => name + "\n" + arr.map((x, i) => `${i + 1}. ${x.title} - ${x.artist}`).join("\n");
const csvCell = (v) => '"' + String(v ?? "").replace(/"/g, '""') + '"';
function downloadFile(name, mime, text) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name;
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800);
}
function closeMenu() { $$(".menu").forEach((m) => m.remove()); }
function openMenu(btn, s) {
  closeMenu();
  const m = document.createElement("div");
  m.className = "menu";
  const inPl = plOfRoute();
  const mainHtml = () => `<button data-m="next">${icon("play")}Putar berikutnya</button><button data-m="queue">${icon("queue")}Tambah ke antrean</button><button data-m="like">${icon("heart", isLiked(s.id))}${isLiked(s.id) ? "Batal suka" : "Suka"}</button>` +
    (s.local ? "" :
      `<button data-m="addpl">${icon("list")}Tambah ke playlist</button>` +
      (inPl ? `<button data-m="rmpl">${icon("trash")}Hapus dari playlist</button>` : "") +
      `<button data-m="dl">${icon("download")}Unduh file</button>` +
      `<button data-m="artist">${icon("users")}${s.artistId ? "Buka artis" : "Cari artis"}</button>` +
      (s.albumId ? `<button data-m="album">${icon("disc")}Buka album</button>` : ""));
  const plHtml = () => `<button data-m="mainmenu">${icon("back")}Kembali</button><button data-m="newpl">${icon("plus")}Playlist baru</button>` +
    S.playlists.map((p) => `<button data-pl="${esc(p.id)}">${icon(p.songs.some((x) => x.id === s.id) ? "check" : "list")}${esc(p.name)}</button>`).join("");
  const place = () => {
    const r = btn.getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 8)) + "px";
    m.style.top = Math.max(8, Math.min(r.bottom + 4, innerHeight - m.offsetHeight - 100)) + "px";
  };
  m.innerHTML = mainHtml();
  document.body.append(m);
  place();
  m.addEventListener("click", (e) => {
    e.stopPropagation(); // menu ditutup di sini, bukan oleh penangan klik global (isi menu bisa berganti)
    const b = e.target.closest("[data-m],[data-pl]");
    if (!b || b.disabled) return;
    const k = b.dataset.m;
    if (k === "addpl") { m.innerHTML = plHtml(); place(); return; }
    if (k === "mainmenu") { m.innerHTML = mainHtml(); place(); return; }
    closeMenu();
    if (b.dataset.pl) { const p = plById(b.dataset.pl); if (p) addToPlaylist(p, s); return; }
    if (k === "newpl") {
      askName("Playlist baru", "", "Buat").then((name) => {
        if (!name) return;
        const p = createPlaylist(name, [s]);
        toast("Dibuat: “" + p.name + "”.");
        refreshAfterLibChange();
      });
      return;
    }
    if (k === "like") toggleLike(s);
    else if (k === "artist") openArtist(s);
    else if (k === "album") go("album", { id: s.albumId, name: s.album });
    else if (k === "dl") downloadSong(s);
    else if (k === "rmpl") { if (inPl) removeFromPlaylist(inPl, s.id); }
    else {
      if (!q.list.length) { playQueue([s], 0); return; }
      q.list.splice(k === "next" ? q.i + 1 : q.list.length, 0, s);
      toast(k === "next" ? "Diputar berikutnya" : "Ditambahkan ke antrean");
      if (!$("#panel").hidden) renderPanel();
    }
  });
}

/* ---------- events ---------- */
let confirming = "";
document.addEventListener("click", (e) => {
  if (!e.target.closest(".menu") && !e.target.closest('[data-act="menu"]') && !e.target.closest("#fab")) closeMenu();
  const nav = e.target.closest("[data-go]");
  if (nav) return go(nav.dataset.go, null, true);
  const el = e.target.closest("[data-act]");
  if (!el) return;
  const d = el.dataset;
  switch (d.act) {
    case "play": { const l = lists.get(d.list); if (l) playQueue(l, +d.i); break; }
    case "like": e.stopPropagation(); toggleLike(songs.get(d.id)); break;
    case "menu": e.stopPropagation(); { const s = songs.get(d.id); if (s) openMenu(el, s); } break;
    case "go": go(d.to, d.arg, !!d.root); break;
    case "search": if (d.hist) rememberQuery(d.q); doSearch(d.q); break;
    case "tab": search.tab = d.tab; rerender(); break;
    case "libtab": libTab = d.tab; rerender(); break;
    case "playall": { const l = lists.get(d.list); if (l && l.length) { q.shuffle = false; playQueue(l, 0); } break; }
    case "shuffleall": { const l = lists.get(d.list); if (l && l.length) { q.shuffle = true; playQueue(l, Math.floor(Math.random() * l.length)); } break; }
    case "ksort": K.sort = SORTS[(SORTS.indexOf(K.sort) + 1) % SORTS.length]; toast("Urut: " + SORT_LABEL[K.sort]); rerender(); break;
    case "libmode": libMode = d.mode; rerender(); break;
    case "libmode-toggle": libMode = libMode === "grid" ? "list" : "grid"; rerender(); break;
    case "lib-sort": { const k = Object.keys(LIB_SORTS); libSort = k[(k.indexOf(libSort) + 1) % k.length]; rerender(); break; }
    case "lib-dir": libRev = !libRev; rerender(); break;
    case "lib-find": libFind = !libFind; if (!libFind) libQ = ""; rerender(); if (libFind) { const li = $("#lq"); if (li) li.focus(); } break;
    case "search-back":
      if (search.query || search.draft || search.tab !== "yt") { search.query = ""; search.draft = ""; search.results = []; search.tab = "yt"; rerender(); }
      else go("beranda", null, true);
      break;
    case "hist-del": S.searchHist = (S.searchHist || []).filter((x) => x !== d.q); save(); rerender(); break;
    case "hist-fill": { search.draft = d.q; rerender(); const qi = $("#q"); if (qi) { qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); } break; }
    case "scroll-to": { const el = document.getElementById(d.target); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); break; }
    case "queueall": {
      const l = lists.get(d.list);
      if (!l || !l.length) break;
      if (!q.list.length) { playQueue(l, 0); break; }
      q.list.push(...l);
      toast("Ditambahkan ke antrean");
      if (!$("#panel").hidden) renderPanel();
      break;
    }
    case "pick-files": $("#files").click(); break;
    case "open-artist": go("artis", { id: d.id, name: d.name }); break;
    case "open-album": go("album", { id: d.id, name: d.name }); break;
    case "page-retry": pages.delete(d.kind + ":" + d.id); rerender(); break;
    case "pl-new": newPlFlow(); break;
    case "fab": openFabMenu(el); break;
    case "pl-import": openImp(); break;
    case "upd-check": UPD = { state: "checking" }; window.Android.checkUpdate(); rerender(); break;
    case "upd-go": window.Android.startUpdate(); break;
    case "isl-on": window.Android.setIsland(d.v === "1"); rerender(); break;
    case "isl-mode": window.Android.setIslandMode(d.v); rerender(); break;
    case "isl-tab": islTab = d.v; rerender(); break;
    case "isl-opt":
      if (d.k === "__mode") window.Android.setIslandMode(d.v);
      else window.Android.setIslandOpt(d.k, d.v);
      islPreview(ISL_CARD.has(d.k)); rerender(); break;
    case "isl-preview": window.Android.islandPreview(false); break;
    case "isl-reset": window.Android.resetIsland(); islPreview(false); rerender(); toast("Tampilan island dikembalikan."); break;
    case "isl-perm": window.Android.openOverlaySettings(); break;
    case "widget-pin": toast(window.Android.widgetPin() ? "Pilih tempat widget di layar utama." : "Peluncur kamu tidak mendukung. Tahan layar utama, pilih Widget, lalu Mixly."); break;
    case "rate": S.rate = +d.v; save(); applyRate(); rerender(); break;
    case "pause-hist": S.pauseHist = d.v === "1"; save(); rerender(); break;
    case "lib-start": S.libStart = d.v; libTab = d.v; save(); rerender(); break;
    case "pl-share": case "pl-export": {
      const m = coll(K.which); if (!m.pl) break;
      if (d.act === "pl-share") shareText(m.pl.name, plText(m.pl.name, m.pl.songs));
      else { downloadFile(m.pl.name.replace(/[\\/:*?"<>|]+/g, "_") + ".csv", "text/csv", "Title,Artist\r\n" + m.pl.songs.map((x) => csvCell(x.title) + "," + csvCell(x.artist)).join("\r\n")); toast("Diekspor: " + m.pl.name + ".csv"); }
      break;
    }
    case "share-recap": {
      const t = topPlayed(5), ar = topArtists(5);
      shareText("Recap Mixly", `Recap Mixly\n${S.history.length} lagu diputar, ${streak().n} hari berturut-turut\n\nLagu teratas:\n` + t.map((x, i) => `${i + 1}. ${x.title} - ${x.artist}`).join("\n") + "\n\nArtis teratas:\n" + ar.map((x, i) => `${i + 1}. ${x.name}`).join("\n"));
      break;
    }
    case "lyr-copy": copyText(lyr.lines.map((l) => l.text).join("\n")).then(() => toast("Lirik disalin.")); break;
    case "pl-from-list":
    case "pl-from-queue": {
      const list = d.act === "pl-from-queue" ? q.list : lists.get(d.list) || [];
      askName("Simpan sebagai playlist", d.name || "Antrean", "Simpan").then((name) => {
        if (!name) return;
        const p = createPlaylist(name, list);
        toast(`Playlist “${p.name}” dibuat (${p.songs.length} lagu).`);
        refreshAfterLibChange();
      });
      break;
    }
    case "pl-rename": {
      const p = plOfRoute();
      if (p) askName("Ganti nama playlist", p.name, "Simpan").then((name) => { if (!name) return; p.name = name.slice(0, 60); save(); refreshAfterLibChange(); });
      break;
    }
    case "pl-delete": {
      const p = plOfRoute();
      if (!p) break;
      if (confirming !== "pl-delete") { confirming = "pl-delete"; toast("Klik sekali lagi untuk menghapus playlist."); setTimeout(() => (confirming = ""), 4000); break; }
      confirming = "";
      S.playlists = S.playlists.filter((x) => x.id !== p.id);
      save(); renderSideLib(); toast("Playlist dihapus.");
      go("pustaka", null, true);
      break;
    }
    case "theme": S.theme = d.v; save(); applyTheme(); rerender(); break;
    case "source":
      if (S.source !== d.v) { S.source = d.v; save(); trend.state = "idle"; toast(d.v === "ytm" ? "Sumber: YouTube Music (lagu penuh)" : d.v === "audius" ? "Sumber: Audius (lagu penuh)" : "Sumber: iTunes (preview 30 detik)"); }
      rerender();
      break;
    case "clear-stats": S.stats = []; save(); rerender(); break;
    case "preset": S.eq.gains = PRESETS[d.p].slice(); save(); applyEq(); rerender(); break;
    case "clear-history":
    case "clear-all":
      if (confirming !== d.act) { confirming = d.act; toast("Klik sekali lagi untuk menghapus."); setTimeout(() => (confirming = ""), 4000); break; }
      confirming = "";
      if (d.act === "clear-all") { S = defaults(); trend.state = "idle"; applyTheme(); applyEq(); applyVolume(); renderSideLib(); } else { S.history = []; S.plays = {}; S.days = []; }
      save(); toast("Dihapus."); rerender(); break;
  }
});
document.addEventListener("keydown", (e) => {
  const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) && document.activeElement.type !== "range" && document.activeElement.type !== "checkbox";
  if (e.key === "Escape") { closeMenu(); if (!$("#full").hidden) openFull(false); else openPanel(false); }
  if (typing) return;
  if (e.key === " " && !/^(BUTTON)$/.test(document.activeElement.tagName)) { e.preventDefault(); toggle(); }
  if (e.key === "Enter" && document.activeElement.dataset && document.activeElement.dataset.act) document.activeElement.click();
  if (e.ctrlKey && e.key === "ArrowRight") step(1);
  if (e.ctrlKey && e.key === "ArrowLeft") step(-1);
  if (e.key === "/" || (e.ctrlKey && e.key.toLowerCase() === "k")) {
    e.preventDefault();
    if (route.name !== "cari") go("cari", null, true);
    const qi = $("#q");
    if (qi) { qi.focus(); qi.select(); }
  }
});
document.addEventListener("keydown", (e) => { if (e.target.id === "q" && e.key === "Enter" && e.target.value.trim()) { rememberQuery(e.target.value.trim()); doSearch(e.target.value.trim()); } });
$("#back").onclick = back;
$("#view").addEventListener("input", (e) => {
  const t = e.target;
  if (t.id === "q") search.draft = t.value;
  if (t.id === "lq") { libQ = t.value; filterLib(); }
  if (t.id === "kq") {
    K.q = t.value;
    const all = coll(K.which).list(), arr = viewList(all);
    lists.set(K.key, arr);
    arr.forEach((x) => songs.set(x.id, x));
    $("#klist").innerHTML = rowsInner(arr, K.key);
    $("#knote").textContent = all.length && !arr.length ? "Tidak ada yang cocok." : "";
  }
  if (t.dataset.isl) { const v = $("#islv-" + t.dataset.isl); if (v) v.textContent = t.value + (t.dataset.u || ""); }
  if (t.dataset.band !== undefined) {
    const i = +t.dataset.band; S.eq.gains[i] = +t.value;
    $(`#eqv${i}`).textContent = (t.value > 0 ? "+" : "") + t.value;
    $("#eq-line").setAttribute("d", eqPath()); applyEq(); save();
  }
});
$("#view").addEventListener("change", (e) => {
  const id = e.target.id;
  if (e.target.dataset.isl) { window.Android.setIslandOpt(e.target.dataset.isl, e.target.value); islPreview(ISL_CARD.has(e.target.dataset.isl)); return; }
  const pref = { "opt-hover": "hover", "opt-next": "next", "opt-top": "top" }[id];
  if (pref) { S.prefs[pref] = e.target.checked; save(); }
  if (id === "eq-on") { S.eq.on = e.target.checked; save(); if (S.eq.on && cur() && cur().local) ensureEq(); else applyEq(); if (S.eq.on && !(cur() && cur().local)) toast("Ekualiser aktif untuk file dari Perangkat."); }
});
$("#files").addEventListener("change", (e) => {
  for (const f of e.target.files) {
    const id = `local:${f.name}:${f.size}`;
    if (deviceSongs.some((s) => s.id === id)) continue;
    deviceSongs.push({ id, title: f.name.replace(/\.[^.]+$/, ""), artist: "Perangkat", cover: "", local: true, url: URL.createObjectURL(f) });
  }
  e.target.value = "";
  deviceSongs.forEach((s) => songs.set(s.id, s));
  renderSideLib();
  if (route.name === "cari" || route.name === "koleksi" || route.name === "pustaka") rerender();
});

function applyTheme() { const r = document.documentElement; r.dataset.theme = S.theme === "black" ? "dark" : S.theme; if (S.theme === "black") r.dataset.black = "1"; else delete r.dataset.black; }

/* ---------- start ---------- */
/* ---------- update app (hanya di Android) ---------- */
var UPD = {};
window.mixlyUpdate = (json) => {
  let e; try { e = JSON.parse(json); } catch { return; }
  const was = UPD.state;
  UPD = e;
  if (e.state === "available" && was !== "available") toast("Update " + (e.name || "baru") + " tersedia. Buka Pengaturan.");
  if (route.name === "pengaturan") rerender();
};
if (window.Android && typeof window.Android.checkUpdate === "function") setTimeout(() => window.Android.checkUpdate(), 4000);

applyTheme();
applyVolume();
renderSideLib();
if (S.source === "audius") audiusHost();   // panaskan koneksi lebih awal
render();
refreshUi();

// Kembali dari layar izin Android: segarkan status izin Dynamic Island.
document.addEventListener("visibilitychange", () => { if (!document.hidden && (route.name === "pengaturan" || route.name === "pg-island")) rerender(); });
