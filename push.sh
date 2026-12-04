#!/usr/bin/env bash
# Kirim Mixly ke GitHub.
#   ./push.sh            -> push ke main (jalan build APK di Actions)
#   ./push.sh v1.0.0     -> push + buat tag v1.0.0 (APK masuk Releases)
set -e
cd "$(dirname "$0")"
REPO="https://github.com/linbou865-alt/Mixly-app.git"
TAG="$1"

[ -d .git ] || git init
git branch -M main
git remote get-url origin >/dev/null 2>&1 || git remote add origin "$REPO"
git add -A
git commit -m "${TAG:-update}" || echo "Tidak ada perubahan baru."
git push -u origin main
if [ -n "$TAG" ]; then
  git tag "$TAG"
  git push origin "$TAG"
fi
echo "Selesai. Lihat build di https://github.com/linbou865-alt/Mixly-app/actions"
