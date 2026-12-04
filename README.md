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

- **Dynamic Island** (`Island.kt`): pil kecil di atas layar saat lagu berganti dan app tidak terlihat. Ketuk untuk membesar (sampul, progres, tombol), geser ke atas untuk menutup. Perlu izin "tampil di atas app lain" (Pengaturan > Dynamic Island).
- **Widget** (`MixlyWidget.kt`): pemutar kecil di layar utama. Tambah lewat Pengaturan > "Tambah widget" atau tahan layar utama > Widget > Mixly.
- Data lagu dikirim dari `web/android-bridge.js` lewat `Android.stateFull(...)`.
