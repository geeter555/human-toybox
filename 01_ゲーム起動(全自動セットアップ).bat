@echo off
chcp 65001 > nul
setlocal EnableDelayedExpansion
title 人間バトル v3.8 全自動セットアップ＆起動

echo ==============================================================
echo   人間バトル v3.8 (高画質AI切り抜き・新画面構成・高速実況版)
echo ==============================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [自動準備 1/3] Node.js を自動インストールしています...
    winget install --id OpenJS.NodeJS.LTS -e --accept-package-agreements --accept-source-agreements
    if exist "C:\Program Files\nodejs" (
        set "PATH=C:\Program Files\nodejs;%PATH%"
    )
)

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [!] Node.js導入直後のため、一度閉じて再度ダブルクリックしてください。
    start https://nodejs.org/ja/download
    pause
    exit /b
)

if not exist "node_modules\lottie-web" (
    echo [自動準備 2/3] 高精度人物切り抜きAI・実況ボイス生成ツールを取得中（初回のみ約1〜2分）...
    call npm.cmd install
    if %errorlevel% neq 0 (
        echo [!] 取得に失敗しました。ネット接続を確認して再度実行してください。
        pause
        exit /b
    )
)

echo.
echo [自動準備 3/3] リアル実況ボイス音源を準備してゲームを起動します！
echo （遊んでいる間はこの黒い画面は最小化しておいてください）
echo.
call npm.cmd run dev
pause
