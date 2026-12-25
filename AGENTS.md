# AGENTS.md - HUMAN TOYBOX（ヒューマントイボックス） (v3.8)

## プロジェクト概要
実写の全身ポーズ写真をAI切り抜きして物理演算で戦わせる、ブラウザ／スマホ対応のポップな2Dパーティバカゲー。
本番公開先: Cloudflare Pages (`https://human-toybox.pages.dev/` / `dist` フォルダ出力) / モバイル変換: Capacitor 7

## 技術スタック・主要コマンド
- ビルド基盤: Vite 6 + Vanilla JS (ES Modules)
- 物理・演出: Matter.js, GSAP, lottie-web
- AI切り抜き・顔検出: `@mediapipe/tasks-vision`, `@imgly/background-removal`
- 通信・音声: PeerJS (4桁ルームP2P), `msedge-tts` (`scripts/prepare_voices.mjs`)
- 開発起動: `npm run dev`（`fix_env.mjs` と `prepare_voices.mjs` 実行後にポート5173で起動）
- 本番ビルド: `npm run build`（`dist/` に出力）
- バックアップ作成: `npm run backup`（Gitセーブポイント作成＋プロジェクト外 `../HUMAN_TOYBOX_backups/backup_YYYYMMDD_HHMM.zip` 出力）

## ディレクトリ・主要ファイル構成
- `index.html` / `src/style.css`: 全画面構成（タイトル、ロビー、準備、図鑑、切り抜き、オンライン、バトル）
- `src/main.js`: 画面遷移、ゲーム起動、ルール設定、決着オーバーレイ制御
- `src/physics_ohajiki.js`: GAME 01 おはじきスマッシュ（カオスモード・ギミック含む）
- `src/game_bridge.js`: GAME 02 実写人間タワーバトル
- `src/game_ragdoll.js`: GAME 03 真顔ハリセン大乱闘
- `src/game_wallhole.js`: GAME 04 カベ穴シルエット抜け
- `src/game_findclone.js`: GAME 05 増殖！ニセモノ人間さがし
- `src/cutout.js`: AI切り抜き、クロマキー、顔モザイク焼き込み、VTuber透過PNG保護、白フチ生成
- `src/victory_lottie.js` & `public/assets/lottie/`: 勝利リザルト3連Lottie（`Confetti.json`, `Crown.json`, `trophy.json`）
- `public/assets/cards/`: ロビー・準備画面用の各ゲームカード画像（640x360）

## 編集時のルール・注意事項
1. 明るくポップな昼バラエティ風2Dビジュアルを維持すること。
2. バトル画面（`#battle-stage-box`）の正方形比率と、PC・スマホ双方で見切れないレスポンシブ設計を崩さないこと。
3. 顔モザイクのピクセル焼き込み保護・配信セーフモード・VTuber透過PNGの輪郭保護ロジックを壊さないこと。
4. P2Pオンライン対戦（ホスト/ゲスト間のアクション同期ペイロード）の互換性を維持すること。
5. ユーザーへの回答・説明・進捗報告・コメントは日本語で行う。
6. 複数ファイルにまたがる変更や画像加工・スクリプト実行を行う前は、事前にGitで変更状態を確認・コミットして復元ポイントを作ること。
7. 既存の画像アセット、設定ファイル、ソースファイルを削除・上書きする場合は、勝手に削除コマンド（rm / del 等）を実行せず、対象ファイル一覧を示してユーザーの確認を取ること。
8. **要素の重なり・干渉厳禁**：UI改修やHUD・ステージ調整の際は、HUD・バッジ・星・文字・リング・壁・ボタン等の要素同士が絶対に被らないよう座標と余白を数値で確認し、実画面スクリーンショットで干渉ゼロを検証すること（意図的に重ねる場合は必ずユーザーから指示がある時のみ）。

## 今後の展望（検討中・忘備録）
- 全ゲーム・全ルールの実装が完全に完了したタイミングで「遊び方ガイド」を最新仕様へ総仕上げする
- 売り切りアプリ販売を見据えた商用リッチUI・背景・ギミック素材の統一刷新
- おはじきスマッシュ追加要素③「ステージテーマ選択（土俵・おもちゃ箱・氷上・吊り橋）」※素材リッチ化後に実装予定
- 本格オンライン対戦（リアルタイムサーバー：Cloudflare Workers+DO または Supabase Realtime 選定予定／相手照準リアルタイム表示＋ホスト権威ストリーム同期）＆ 100人斬り耐久の複数人勝ち抜き乱入ルーム化（案1シングル専用→案2複数人乱入へ段階拡張）
- ランキング機能・レートバトル（Eloレート＋ランダムマッチング＋不適切画像／切断対策）の仕様策定・実装