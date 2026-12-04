@echo off
rem Kirim Mixly ke GitHub.
rem   push.bat           -> push ke main (jalan build APK di Actions)
rem   push.bat v1.0.0    -> push + buat tag v1.0.0 (APK masuk Releases)
cd /d "%~dp0"
set REPO=https://github.com/linbou865-alt/Mixly-app.git
set TAG=%1
set MSG=update
if not "%TAG%"=="" set MSG=%TAG%

if not exist .git git init
git branch -M main
git remote get-url origin >nul 2>&1 || git remote add origin %REPO%
git add -A
git commit -m "%MSG%"
git push -u origin main
if errorlevel 1 goto gagal
if not "%TAG%"=="" (
  git tag %TAG%
  git push origin %TAG%
)
echo.
echo Selesai. Lihat build di https://github.com/linbou865-alt/Mixly-app/actions
goto :eof
:gagal
echo.
echo Push gagal. Baca pesan di atas.
