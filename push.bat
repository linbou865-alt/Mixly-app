@echo off
setlocal
rem Kirim Mixly ke GitHub.
rem   push.bat           -> push ke main (jalan build APK di Actions)
rem   push.bat v1.0.0    -> push + buat tag v1.0.0 (APK masuk Releases)
rem Folder ini dianggap sumber utama. Kalau GitHub punya commit lain, riwayatnya digabung
rem otomatis dan isi folder ini yang dipakai (tanpa konflik, tanpa rebase).
cd /d "%~dp0"
if "%REPO%"=="" set REPO=https://github.com/linbou865-alt/Mixly-app.git
set TAG=%1
set MSG=update
if not "%TAG%"=="" set MSG=%TAG%

if not exist .git git init
git rebase --abort >nul 2>&1
git merge --abort >nul 2>&1
git checkout -B main >nul 2>&1
git remote get-url origin >nul 2>&1 || git remote add origin %REPO%

if "%TAG%"=="" goto skiptagcheck
git ls-remote --tags origin refs/tags/%TAG% > "%TEMP%\mixly_tag.txt" 2>nul
for %%F in ("%TEMP%\mixly_tag.txt") do if %%~zF GTR 0 goto tagada
:skiptagcheck

git add -A
git commit -m "%MSG%"
git push -u origin main
if not errorlevel 1 goto tag
echo.
echo GitHub punya commit lain. Menyatukan otomatis, isi folder ini yang dipakai...
git fetch origin main
if errorlevel 1 goto gagal
git merge -s ours --allow-unrelated-histories --no-edit -m "sync %MSG%" origin/main
if errorlevel 1 goto gagal
git push -u origin main
if errorlevel 1 goto gagal

:tag
if "%TAG%"=="" goto selesai
git tag -f %TAG%
git push origin %TAG%
if errorlevel 1 goto gagal
:selesai
echo.
echo Selesai. Lihat build di https://github.com/linbou865-alt/Mixly-app/actions
goto :eof

:tagada
echo.
echo Tag %TAG% sudah ada di GitHub. Pakai nomor baru, misalnya naikkan satu.
exit /b 1

:gagal
echo.
echo Push gagal. Baca pesan di atas.
exit /b 1
