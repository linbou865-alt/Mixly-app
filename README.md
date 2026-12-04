# Mixly Android

Pemutar musik Mixly jadi APK. Build lewat GitHub Actions.

## Isi

| Folder | Bahasa | Tugas |
|---|---|---|
| `app/` | Kotlin | WebView, notifikasi musik, cache gambar, klien YouTube Music (`YouTubeMusic.kt`) |
| `rust/` | Rust | Kunci cache (FNV-1a) dan bersihkan cache lama, lewat JNI |
| `tools/` | Python | Salin `web/` ke assets dan pasang jembatan |
| `web/` | HTML/CSS/JS | UI Mixly + `android-bridge.js` |
| `.github/workflows/` | YAML | Build APK |

## Cara build

Repo: https://github.com/linbou865-alt/Mixly-app

1. Buka terminal di folder ini, lalu jalankan `push.bat` (Windows) atau `./push.sh` (Linux/Mac).
   Skrip itu `git init`, pasang remote, commit, dan push ke `main`.
2. Buka tab **Actions**, tunggu "Build APK" hijau (sekitar 8 sampai 12 menit).
3. Buka run itu, unduh artifact **Mixly-apk**, pasang `Mixly.apk`.

## Rilis (APK masuk Releases)

Jalankan `push.bat v1.0.0` (atau `./push.sh v1.0.0`). Skrip membuat tag `v1.0.0` dan mem-push-nya.
Workflow build APK lalu menaruh `Mixly.apk` di halaman **Releases**. Pakai tag baru tiap rilis (v1.0.1, v1.1.0, ...).

Cara manual: `git tag v1.0.0 && git push origin v1.0.0`.

Pertama kali push, GitHub minta login lewat browser atau token. Ikuti saja jendelanya.

## Update otomatis (repo privat)

Repo privat, jadi app tidak bisa baca GitHub Releases. Update lewat server sendiri di Wispbyte:
**https://mixly.wisp.uno**

Alur: push ke GitHub, Actions build APK, lalu kirim APK ke server (`POST /publish`). App cek `https://mixly.wisp.uno/update.json` (4 detik setelah dibuka, atau **Pengaturan > Cek update**). Kalau `versionCode` server lebih besar, app unduh `Mixly.apk`, cek sha256, lalu buka installer.

### Pasang server di Wispbyte

1. Buat server Node.js di https://wispbyte.com. Upload isi `mixly-server.zip` (`server.js`, `package.json`).
2. Set env `MIXLY_TOKEN` ke string acak panjang (rahasia). Start command: `node server.js`. Port dibaca dari `SERVER_PORT` atau `PORT`.
3. Arahkan domain `mixly.wisp.uno` ke server itu. Tes: buka `https://mixly.wisp.uno/health`.
4. Di GitHub repo: Settings > Secrets and variables > Actions > New secret, nama `MIXLY_TOKEN`, isi sama dengan di server.
5. Push ke `main` atau tag `v*`. Step "Kirim APK ke server update" mengirim APK. `versionCode` = nomor run Actions, jadi selalu naik.

Upload manual (tanpa Actions):
`curl --fail-with-body -X POST -H "Authorization: Bearer TOKEN" --data-binary @Mixly.apk "https://mixly.wisp.uno/publish?versionCode=20&versionName=1.0.20&notes=Perbaikan"`

Catatan:
- Server tolak `versionCode` yang tidak lebih besar dari yang sekarang.
- APK baru harus ditandatangani key yang sama (`mixly-debug.keystore` atau secret keystore), kalau tidak Android menolak menimpa.
- Tombol update di app dan notifikasi membuka `https://mixly.wisp.uno/?auto=1` di browser, APK langsung terunduh. Pasang manual dari file unduhan.
- Data server ada di folder `data/` (disk Wispbyte). Jangan hapus kecuali mau reset.

## Tanda tangan (opsional)

Tanpa secret, APK ditandatangani debug key. Bisa dipasang, tapi tidak cocok untuk Play Store.
Untuk key sendiri, isi secret repo: `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`.

## Ubah UI

Edit file di `web/`. Jangan edit `app/src/main/assets/web/` (dibuat otomatis).
Tes lokal: `python3 tools/sync_web.py` lalu buka di Android Studio.

## Catatan

- Android 8.0 ke atas (minSdk 26).
- Musik jalan saat layar mati lewat service foreground. Izinkan notifikasi saat diminta.
- `server.js` dan `package.json` dari zip tidak dipakai di app.

## Sumber musik: YouTube Music

Di app Android, sumber utama sekarang YouTube Music, sama seperti APK lama.

- `YouTubeMusic.kt` bicara ke API internal `/youtubei/v1`. Cari dan browse pakai client WEB_REMIX. Ambil audio pakai IOS_PRODUCER, lalu ANDROID_VR dan IOS kalau gagal.
- Halaman web memanggil `fetch("/yt/...")`. `MainActivity` mencegat permintaan itu, jadi tidak kena CORS. Audio juga lewat `/yt/stream/<videoId>` (proxy dengan dukungan Range).
- Lirik tetap dari LRCLIB.
- Ini cara tidak resmi dan melanggar syarat layanan YouTube. Kalau suatu hari putus, biasanya versi client di `YouTubeMusic.kt` perlu diperbarui.
- Di browser biasa (tanpa app), sumber tetap Audius atau iTunes.

## Dynamic Island dan widget

- **Dynamic Island** (`Island.kt`): pil kecil di atas layar saat lagu berganti dan app tidak terlihat. Perlu izin "tampil di atas app lain".
- Semua diatur di **Pengaturan > Dynamic Island dan widget** (5 tab). Setiap perubahan langsung dicoba di layar.
  - **Gaya**: solid/kaca, ukuran, lebar, tinggi, lengkung, opasitas, ukuran teks, warna aksen/teks/border, glow, kilau kaca, blur sampul.
  - **Isi**: isi pil (judul, artis, judul+artis, lirik), artis/progres/tombol/lirik di kartu, bentuk dan ukuran sampul, sampul berputar, equalizer (batang, titik, gelombang).
  - **Posisi**: tengah atas, tempel kamera (dengan celah), atau atur sendiri (jarak, geser, layar miring).
  - **Gerak**: lama tampil, tutup otomatis, aksi ketuk, aksi tekan lama, getar. Geser ke atas selalu menutup.
  - **Widget**: pasang widget layar utama.
- Pengaturan disimpan di SharedPreferences `mixly_prefs` (kunci `isl_*`). Jembatan JS: `islandCfg`, `setIslandOpt`, `resetIsland`, `islandPreview`, `islandLyric`.
- Lirik island diambil `android-bridge.js` dari LRCLIB (cache sama dengan layar penuh).
- **Widget** (`MixlyWidget.kt`): pemutar kecil di layar utama dengan tombol putar, jeda, lanjut.

## Push update (Firebase)

App terima notifikasi saat server publish APK baru. Tanpa ini app tetap cek tiap ~6 jam.

1. Firebase Console: buat project, tambah app Android `dev.mixly.app`.
2. Salin `app/firebase.properties.example` jadi `app/firebase.properties`, isi `project_id`, `app_id`, `api_key`, `sender_id` (Project settings > Your apps). Commit file itu (repo privat, bukan rahasia berat).
3. Service account untuk server: lihat `README.md` di `mixly-server.zip`.

