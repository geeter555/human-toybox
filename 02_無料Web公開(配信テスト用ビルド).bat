@echo off
chcp 65001 > nul
title 人間バトル v3.8 無料Web公開ビルド
if exist "C:\Program Files\nodejs" set "PATH=C:\Program Files\nodejs;%PATH%"
if not exist "node_modules\lottie-web" call npm.cmd install
call npm.cmd run build
echo.
echo [完了！] 「dist」フォルダが最新（v3.8）に更新されました！
echo Netlify 管理画面の右上「Drop new files」に、この「dist」フォルダをドラッグ＆ドロップすると https://human-battle-party.netlify.app が最新版に更新されます！
pause
