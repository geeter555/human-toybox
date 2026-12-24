@echo off
chcp 65001 > nul
title 人間バトル v3.8 スマホアプリ変換準備
if exist "C:\Program Files\nodejs" set "PATH=C:\Program Files\nodejs;%PATH%"
if not exist "node_modules\lottie-web" call npm.cmd install
call npm.cmd run build
if not exist "android" call npx.cmd cap add android
if not exist "ios" call npx.cmd cap add ios
call npx.cmd cap sync
echo [完了！] Android / iOS アプリ変換プロジェクトを更新しました。
pause
