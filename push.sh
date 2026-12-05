#!/usr/bin/env bash
# Kirim Mixly ke GitHub.
#   ./push.sh           -> push ke main (jalan build APK di Actions)
#   ./push.sh v1.0.0    -> push + buat tag v1.0.0 (APK masuk Releases)
# Folder ini dianggap sumber utama. Kalau GitHub punya commit lain, riwayatnya digabung otomatis
# dan isi folder ini yang dipakai (tanpa konflik, tanpa rebase).
cd "$(dirname "$0")" || exit 1
REPO="${REPO:-https://github.com/linbou865-alt/Mixly-app.git}"
TAG="$1"; MSG="update"; [ -n "$TAG" ] && MSG="$TAG"

[ -d .git ] || git init -q
git rebase --abort >/dev/null 2>&1      # bersihkan rebase/merge yang nyangkut
git merge --abort  >/dev/null 2>&1
git checkout -q -B main                 # pastikan di branch main (bukan detached HEAD)
git remote get-url origin >/dev/null 2>&1 || git remote add origin "$REPO"

if [ -n "$TAG" ] && git ls-remote --tags origin "refs/tags/$TAG" 2>/dev/null | grep -q .; then
  echo "Tag $TAG sudah ada di GitHub. Pakai nomor baru, misalnya naikkan satu."; exit 1
fi

git add -A
git commit -q -m "$MSG" || echo "(tidak ada perubahan baru, lanjut kirim)"

if ! git push -u origin main; then
  echo; echo "GitHub punya commit lain. Menyatukan otomatis, isi folder ini yang dipakai..."
  git fetch origin main || { echo "Gagal mengambil dari GitHub."; exit 1; }
  git merge -s ours --allow-unrelated-histories --no-edit -m "sync $MSG" origin/main || { echo "Gagal menyatukan."; exit 1; }
  git push -u origin main || { echo "Push masih gagal. Baca pesan di atas."; exit 1; }
fi

if [ -n "$TAG" ]; then
  git tag -f "$TAG" && git push origin "$TAG" || { echo "Push tag gagal."; exit 1; }
fi
echo; echo "Selesai. Lihat build di https://github.com/linbou865-alt/Mixly-app/actions"
