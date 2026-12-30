# HUMAN TOYBOX — Cloudflare Workers + Durable Objects 4桁ルーム中継サーバー

Workers Free プラン（0円・課金なし）の SQLite-backed Durable Objects ＋ WebSocket Hibernation API を使用し、携帯回線・NAT越え・企業Wi-Fiでも確実に接続できる 4桁ルームオンライン対戦中継サーバーです。

## 無料枠での運用目安（課金ゼロ）
- **リクエスト上限**: 100,000 回 / 日（上限到達時は課金されず UTC 0:00 リセットまで自動停止）
- **計算時間上限**: 13,000 GB-秒 / 日（WebSocket Hibernation AutoResponse により待機中の消費 0）
- **1試合あたり通信量**: おはじき/タワー/かくれんぼ 約30〜80通、タイマン/しょうがいパニック 約100〜600通

## デプロイ手順（フェーズ2・本番公開時）
1. Cloudflare アカウントへログイン（`human-toybox.pages.dev` と同じ無料アカウント）：
   ```bash
   npx wrangler login
   ```
2. 中継 Worker をデプロイ：
   ```bash
   cd workers/room-relay
   npx wrangler deploy
   ```
3. 発行された URL（例：`https://human-toybox-relay.<subdomain>.workers.dev`）を確認し、WebSocket URL（`wss://human-toybox-relay.<subdomain>.workers.dev/ws`）をフロントエンドの環境変数 `VITE_RELAY_WS_URL`（または `src/p2p_online.js` のデフォルトURL）へ設定して `npm run build` ＆ 本番プッシュします。
