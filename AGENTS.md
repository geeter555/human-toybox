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
- 本番デプロイ検証: `npm run verify:deploy`（Cloudflare Pages ビルド成功＆実URL配信バンドル一致を自動検証）
- バックアップ作成: `npm run backup`（Gitセーブポイント作成＋プロジェクト外 `../HUMAN_TOYBOX_backups/backup_YYYYMMDD_HHMM.zip` 出力）

## ディレクトリ・主要ファイル構成
- `index.html` / `src/style.css`: 全画面構成（タイトル、ロビー、準備、図鑑、切り抜き、オンライン、バトル）
- `src/main.js`: 画面遷移、ゲーム起動、ルール設定、決着オーバーレイ制御
- `src/physics_ohajiki.js`: GAME 01 おはじきスマッシュ（カオスモード・ギミック含む）
- `src/game_bridge.js`: GAME 02 ぐらぐらタワーバトル
- `src/game_ragdoll.js`: GAME 03 ぼこすかタイマンバトル
- `src/game_wallhole.js`: GAME 04 ドキドキしょうがいパニック
- `src/game_findclone.js`: GAME 05 増殖！ニセモノキャラさがし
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
9. **開始演出の完全直列化＆コイントス標準化**：全ゲーム共通で、`READY / GO（FIGHT）` →（完全消滅＋余白）→ `先攻コイントス演出`（対戦・ターン制ゲーム）→（完全消滅＋余白）→ `〇〇の番！` ターンカットイン → 操作解禁、の順番で**1つずつ完全に終わってから次へ遷移**させ、絶対に演出同士を重ねないこと。実装時はタイムライン実機検証で非重複を必ず確かめること。
10. **本番プッシュ一気通貫＆デプロイ完了検証ゲート**：ユーザーから直接の実装・改修依頼を受けた場合は、自動回帰テスト・ビルド・実画面QAの通過後にローカル `main` コミット＋`git push origin main` を実行し、**必ず続けて `npm run verify:deploy` を実行して「Cloudflare Pages `conclusion=success`」かつ「本番URL（`https://human-toybox.pages.dev/`）の配信JS/CSSハッシュ＆SW版数一致」が確認できてから**初めてユーザーへ「本番反映済み」と報告すること（ただし夜間自動タスクなど未マージ・未プッシュ指定があるタスクや、ルール7の削除確認が必要なケースは除外）。
11. **PWAキャッシュ滞留防止＆本番配信検証ルール**：`public/assets/` 配下の既存画像・音声・JSON等の非ハッシュ静的アセットを差し替える際は、スマホPWAで旧キャッシュが残り続けないよう以下を厳守すること。
   - `public/sw.js` の非ハッシュ静的アセットは必ず **Network-First（`cache: 'no-cache'`）** を維持し、旧 `Stale-While-Revalidate` に戻さないこと。
   - `public/sw.js` の `__HTB_SW_BUILD_STAMP__` と `vite.config.js` のビルド時自動採番プラグイン（`human-toybox-sw-stamp`）を維持し、毎回の本番ビルドで旧キャッシュを自動破棄させること。
   - 既存アセットを差し替えて本番プッシュした際は、`npm run verify:deploy` に加え、差し替え対象アセットの実URL（`https://human-toybox.pages.dev/...`）の `Content-Length` も確認し、旧ファイル配信のまま「反映済み」と誤報告しないこと。
12. **Canvas 2D `strokeText` 文字トゲ（Miter Spike）永久防止ルール**：全ゲームのメイン `ctx` および `overlayCtx` では、毎フレームの `render()` 冒頭で必ず `ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.miterLimit = 2;` を設定すること。`lineJoin` が既定の `'miter'` のままだと、`Luckiest Guy` / `Lilita One` 等のポップフォントで太い縁取りを描いた際に `W` や `2` の鋭角から黒いトゲが飛び出す。`scripts/test_assets_and_docs.mjs` の自動回帰テストで全5ゲームのガード維持を常時検証すること。
13. **デプロイ失敗時の即時自律復旧ルール**：`npm run verify:deploy` が Cloudflare Pages または併走CI（`.github/workflows/ci.yml`）の失敗（`failure` / `cancelled` / `timed_out`）や配信ハッシュ不一致を検知した場合は、「反映済み」と報告せず直ちに復旧フローへ移行すること。具体的には、① GitHub Actions ログまたは `npm run test:all` の連続実行で原因（Flakyテスト・Linux環境差分・アセット欠損等）を特定、② 根本原因を修正して再テスト＆再ビルド、③ 修正コミットを `origin/main` へ再プッシュ、④ 再度 `npm run verify:deploy` の `[PASS]` を確認したうえでユーザーへ原因と復旧結果を報告すること。
14. **視覚的改修のビジュアル提示＆高解像度目視QA必須ルール（【個別指示】）**：技・エフェクト・UI・ステージ・キャラ等の視覚的改修を行う際は、必ずビジュアルイメージ（動くものはGIFも）を生成し、自身で `read_file`（`MediaResolution: "high"`）による目視検証を行ったうえでユーザーへ展開すること。レイアウト案や見た目方針の相談時も同様に図解イメージを添えること。
15. **永続ナレッジ台帳（`docs/KNOWLEDGE_BASE.md`）必読＆継続アップデート義務**：日々の通常作業・夜間定時作業のいずれも、開始前に必ず `docs/KNOWLEDGE_BASE.md` を参照し、過去の学び・再発防止パターン（CSS Grid `min-width: 0`、タワーカメラの着地済み頂上基準、Canvas 2D回転符号、タップ/ドラッグ7重分離、顔だけ変顔合成、グリーンバック透過等）を活かすこと。同じ調査・同じデバッグ・同じ修正を繰り返さず、新たに得た知見・解決済み事項・次の課題は必ず `docs/KNOWLEDGE_BASE.md` へ追記して作業品質を継続進化させること。
16. **推測禁止・1次根拠＆2手3手先思考ルール**：仕様や挙動を推測で進めず、必ず実コード・数式・DOM実測・実機キャプチャで裏付けてから実装すること。変更時は波及先（関連ルール・角度刻み・コンボ上限・テスト期待値・操作方法図解ガイド・PC/スマホ双方の操作性）を2手3手先まで洗い出して一括整合させること。
17. **人間工学操作性＆操作図解ガイド同期ルール**：新操作やボタン変更を行う際は、スマホ片手操作（親指可動域・利き手切替）とPC（マウス／キーボード両手・片手）の自然さを検証し、変更があれば `index.html` の「各ゲームの操作方法（スマホ・マウス・キーボード図解）」も必ず同時更新すること。

## 今後の展望（検討中・忘備録）
- 全ゲーム・全ルールの実装が完全に完了したタイミングで「遊び方ガイド」を最新仕様へ総仕上げする
- 売り切りアプリ販売を見据えた商用リッチUI・背景・ギミック素材の統一刷新
- おはじきスマッシュ追加要素③「ステージテーマ選択（土俵・おもちゃ箱・氷上・吊り橋）」※素材リッチ化後に実装予定
- 本格オンライン対戦（リアルタイムサーバー：Cloudflare Workers+DO または Supabase Realtime 選定予定／相手照準リアルタイム表示＋ホスト権威ストリーム同期）＆ 100人斬り耐久の複数人勝ち抜き乱入ルーム化（案1シングル専用→案2複数人乱入へ段階拡張）
- ランキング機能・レートバトル（Eloレート＋ランダムマッチング＋不適切画像／切断対策）の仕様策定・実装