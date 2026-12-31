# AGENTS.md - HUMAN TOYBOX（ヒューマントイボックス） (Ver.1.0)

## プロジェクト概要
実写の全身ポーズ写真を端末内AIで切り抜きして物理演算で戦わせる、ブラウザ／スマホ対応のポップな昼バラエティ風2Dパーティバカゲー（日英バイリンガル対応）。
- 本番公開先: Cloudflare Pages (`https://human-toybox.pages.dev/` / 英語版 `https://human-toybox.pages.dev/en/` / `dist` 出力)
- オンライン中継: Cloudflare Workers + SQLite Durable Objects (`wss://human-toybox-relay.geeteru-games.workers.dev/ws` / WebSocket Hibernation 無料枠)
- モバイル／PC展開基盤: Capacitor 7（Android / iOS）

## 技術スタック・主要コマンド
- ビルド・描画・物理: Vite 6 + Vanilla JS (ES Modules), PixiJS v8 (`pixi.js/unsafe-eval` CSP対応), Matter.js, Planck.js, GSAP, `lottie_light.js`
- ローカルAI（外部API課金0円）: `@mediapipe/tasks-vision`（人物セグメント＋3段ハイブリッド478点顔検出）, `@tensorflow/tfjs`（軽量MobileNetV2純バイナリNSFWブロック）, `@imgly/background-removal`（CDNフォールバック）
- 通信・解析・音声: Workers+DO WebSocket（PeerJS遅延フォールバック）, Cloudflare Web Analytics + Umami Cloud Free（Cookieレス・PII遮断）, VOICEVOX / `msedge-tts` (`scripts/prepare_voices.mjs`)
- 開発起動: `npm run dev` / 全回帰テスト: `npm run test:all` / 本番ビルド（全120テスト込み）: `npm run build`
- 本番デプロイ検証: `npm run verify:deploy`（Cloudflare Pages ビルド成功＆実URL配信ハッシュ・SWスタンプ一致を自動検証）
- 開発用AI素材透過バッチ: `npm run cutout:rembg -- <入力画像またはフォルダ> <出力先> [--trim]`（独立Python 3.11 `rembg` 環境＋透過率自動検証）

## ディレクトリ・主要ファイル構成
- `DESIGN.md` / `index.html` / `src/styles/01..05_*.css`（`src/style.css` 集約）: Google Labs形式デザイントークン＆意図仕様書、および全画面UI（タイトル、ロビー、準備、マイデッキ、キャラ作成、詳細編集スタジオ、オンライン待機室、バトル）
- `src/main.js`: 画面遷移、1人CPU戦＆4桁ルームオンライン（ホスト専権・非停止メニュー）制御、デッキドラフト編集、決着演出
- `src/physics_ohajiki.js`: GAME 01 おはじきスマッシュ（ピンボールBANK再加速・反射/壁破壊/落下2バウンド予測・ギミック）
- `src/game_bridge.js`: GAME 02 ぐらぐらバランスタワー
- `src/game_ragdoll.js`: GAME 03 ぼこすかタイマンバトル
- `src/game_wallhole.js`: GAME 04 ドキドキしょうがいパニック
- `src/game_findclone.js`: GAME 05 ぞろぞろニセモノかくれんぼ
- `src/cutout.js` / `src/nsfw_guard.js`: AI切り抜き、3段AI顔検出、髪の毛込み首上変顔合成、顔モザイク焼き込み（`censorMeta`）、端末内NSFWブロック
- `src/i18n.js` / `src/guide_data.js` / `src/guide_ctrl_diagrams.js`: 日英2言語エンジン、3段階遊び方ガイド、全15種コールアウト操作図解SVG
- `src/p2p_online.js` / `workers/room-relay/`: 4桁ルームWebSocketクライアント＆Cloudflare Workers+DO中継サーバー（入口WAF/Origin/レート制限）
- `public/_headers` / `public/sw.js` / `public/privacy.html` (`public/privacy_lang.js`): 厳格CSP・HSTS等のセキュリティヘッダー、Network-First PWA SW、日英利用規約・配信ガイドライン

## 編集時のルール・注意事項
1. `DESIGN.md` に定義された明るくポップな昼バラエティ風2Dビジュアル（`#1c103b` コミック太フチ・立体キーキャップ質感・SaaS風ミニマル平板化禁止）と、一般ユーザーに自然な中立表現（「友達と遊ぶ」基準・表UIでの過度な配信者媚び表現回避）を維持すること。
2. バトル画面（`#battle-stage-box`）の比率と、PC・スマホ（極狭 `360px`/`320px`・横 `844x390` 含む、JA/EN双方）で見切れ・2行崩れのないレスポンシブ設計を崩さないこと。
3. 顔モザイクのピクセル焼き込み保護（素顔データ非残留・変顔合成時の `censorMeta` 再適用）・初回シルエット保護デフォルトON・端末内AI NSFW全入口ブロック・VTuber透過PNG保護を壊さないこと。
4. オンライン対戦（ホスト専権制御・アクション同期ペイロード・試合中メニュー非停止）の互換性を維持すること。
5. ユーザーへの回答・説明・進捗報告・コメントは日本語で行い、戦略・仕様相談は「①確定事実／②実証・実務根拠／③検証が必要な仮説」の3層に切り分けて正直に提示すること。
6. 複数ファイルにまたがる変更やスクリプト実行を行う前は、事前にGitで変更状態を確認して復元ポイントを確保すること。
7. 既存の画像アセット、設定ファイル、ソースファイルを削除・上書きする場合は、勝手に削除コマンド（`rm` / `del` 等）を実行せず、対象ファイル一覧を示してユーザーの確認を取ること。
8. **要素の重なり・干渉厳禁**：UI改修やHUD・ステージ・案内図作成時は、要素同士が絶対に被らないよう座標と余白を数値で確認し、実画面キャプチャで干渉ゼロを検証すること。
9. **開始演出の完全直列化＆コイントス標準化**：`READY / GO（FIGHT）` →（完全消滅＋余白）→ `先攻コイントス演出` →（完全消滅＋余白）→ `〇〇の番！` → 操作解禁、の順で1つずつ完了させてから遷移させ、絶対に重ねないこと。
10. **本番プッシュ一気通貫＆デプロイ完了検証ゲート**：直接の実装依頼では、全回帰テスト・ビルド・実画面QA通過後に `main` コミット＋`git push origin main` を行い、続けて必ず `npm run verify:deploy` で Cloudflare Pages `success` ＆ 本番URL配信ハッシュ・SW版数一致を確認してから「本番反映済み」と報告すること（夜間タスク等の未プッシュ指定時・ルール7承認待ち時は除外）。
11. **PWAキャッシュ滞留防止＆本番配信検証ルール**：`public/sw.js` の非ハッシュ静的アセットは必ず **Network-First（`cache: 'no-cache'`）** とビルド時自動採番（`human-toybox-sw-stamp`）を維持し、既存静的アセット差し替え時は本番URLの `Content-Length` 一致も確認すること。
12. **Canvas 2D `strokeText` 文字トゲ永久防止ルール**：全5ゲームの `ctx` / `overlayCtx` 毎フレーム冒頭で必ず `ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.miterLimit = 2;` を設定すること。
13. **デプロイ失敗時の即時自律復旧ルール**：`npm run verify:deploy` や併走CIが失敗・不一致を検知した際は「反映済み」と報告せず、直ちに原因特定→修正→再テスト＆再プッシュ→`verify:deploy` `[PASS]` 確認まで自律復旧すること。
14. **視覚的改修のビジュアル提示＆高解像度目視QA必須ルール（【個別指示】）**：技・エフェクト・UI・ステージ・キャラ改修や画面操作図解の提示時は必ず画像（動きはGIF）を生成し、自身で `read_file`（`MediaResolution: "high"`）目視検証を行ってから提示すること。
15. **永続ナレッジ台帳（`docs/KNOWLEDGE_BASE.md`）必読＆差分上書きマージ・スリム維持義務**：
   - 通常作業・夜間定時作業ともに開始前に必ず `docs/KNOWLEDGE_BASE.md` を参照し、重複調査や既提案の再掲を避けること（細かい過去経緯が必要な時のみ `docs/HISTORY_ARCHIVE.md` を参照）。
   - 作業完了時は指示がなくても新知見・確定仕様・ユーザー判断軸を自発的に反映すること。その際、**末尾への単純長文追記は厳禁**とし、**必ず既存記述との差分を確認して古い数値・完了済み予定・旧仕様を最新状態へ上書きマージ（統合）** し、古い詳細ログは `docs/HISTORY_ARCHIVE.md` へ移送して `KNOWLEDGE_BASE.md` を常時 **42KB以下（1回読込サイズ）** に保つこと。
16. **推測禁止・1次根拠＆2手3手先思考ルール**：仕様や挙動を推測で進めず、必ず実コード・数式・DOM実測・本番ヘッダー実測で裏付けてから実装し、波及先（英語i18n・ガイド図解・CSP・回帰テスト期待値）を一括整合させること。
17. **人間工学操作性＆操作図解ガイド同期ルール**：スマホ片手操作とPC（マウス／キーボード公平条件）の自然さを検証し、操作変更時は `src/guide_data.js` および `src/guide_ctrl_diagrams.js`（3デバイスSVG図解）も同時更新すること。
18. **全層セキュリティ・プライバシー＆裏アカウント非露出ルール**：`public/_headers` の厳格CSP（`script-src` への `'unsafe-inline'` / `'unsafe-eval'` 追加禁止・HTML内インライン実行JS禁止）・HSTS・`X-Frame-Options: DENY`・カメラ権限保護、Worker入口の `Origin` ホワイトリスト／機密パス遮断／レート制限、本番 `?relay=` 外部誘導遮断を維持し、フロント配信資産や公開設定にシークレットや裏アカウントID（`geeter555` 等）を一切露出させないこと。
19. **長大チャットの自律引き継ぎ＆自動アーカイブ連携ルール**：1チャットの履歴が長くなったと判断した時点（コンテキスト要約 `<CONTEXT_SUMMARY>` 発生後や約15往復超の区切りで次のタスクへ入る際）は、①まず新知見・進捗を `docs/KNOWLEDGE_BASE.md`（および `docs/ROADMAP.md`）へ差分マージ保存し、②ユーザーに **「次のチャットに移して対応します」** と一言伝えたうえで、③ `ConversationService/CreateConversation`（同一 `projectId`・引き継ぎ要約＋最新依頼を付与）で新規チャットを自動作成してリンクを提示し、④旧チャットには `tags: ["handed-off"]`（またはタイトル先頭 `[引継済]`）を付けて毎朝3:00の `scripts/cleanup_old_nightly_chats.mjs` で自動アーカイブさせること（ピン・スター付き会話は永久保護）。

## 今後の展望（次期開発ロードマップ・未着手バックログ）
- **現在進行中（Step 2）**: Web無料公開・SNS（`@geeteru_games`）＆15秒ショート動画拡散・Cookieレス解析ファネル分析・早期収益化導線準備。
- **大型アップデート第1弾＆有料完全版展開（Step 3 確定構想）**:
  - **新ゲームの追加**: 第1弾目玉候補 **「顔面福笑い」**（登録キャラ／変顔から MediaPipe FaceLandmarker で目・眉・鼻・口を自動切り抜き、顔出しNG時はイラスト変換対応＋目隠し／揺れ・妨害配置＋AI一致度採点＆SNSシェアカード）、および多人数バカゲー方向の横スクロール新種目検討。
  - **カオスモード追加**: クリア困難なルール／予測不能なカオス展開になる高難度お祭りモード。
  - **各ゲーム 追加ステージ／追加ルール**: おはじきスマッシュのステージテーマ選択（土俵・おもちゃ箱・氷上・吊り橋）ほか。
  - **商用リッチ化＆オンライン拡張**: 売り切りアプリ／Steam有料完全版を見据えた背景・ギミック素材の統一刷新、複数人勝ち抜き乱入ルーム化・ランキング／Eloレートバトル検討、Capacitor 7 モバイル＆Steam展開。
